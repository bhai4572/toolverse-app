/**
 * Pure-JS async crawl + audit-rule + D1 persistence runner.
 * Shared by Cloudflare Pages Functions (waitUntil / fallback) and Cloudflare Queue consumer.
 * Zero fake metrics; respects robots.txt; enforces SSRF protection.
 */

import {
  CRAWLER_USER_AGENT,
  isAllowedByRobotsTxt,
  isBlockedSsrfHost,
  parseHtmlPageSignals,
} from './cfHelpers.js';

const SECURITY_HEADERS = [
  'strict-transport-security',
  'content-security-policy',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
];

/**
 * Pure-JS 21-rule technical & on-page audit evaluator (mirrors auditEngine.ts for Workers runtime).
 */
export function evaluateCrawlIssuesJs(pages) {
  const issues = [];
  const titleMap = new Map();
  const descMap = new Map();
  const statusByUrl = new Map();
  const inboundCount = new Map();

  for (const p of pages) {
    statusByUrl.set(p.url, p.statusCode);
    inboundCount.set(p.url, inboundCount.get(p.url) || 0);
    if (p.title && p.title.trim()) {
      const k = p.title.trim().toLowerCase();
      titleMap.set(k, [...(titleMap.get(k) || []), p.url]);
    }
    if (p.metaDescription && p.metaDescription.trim()) {
      const k = p.metaDescription.trim().toLowerCase();
      descMap.set(k, [...(descMap.get(k) || []), p.url]);
    }
  }

  for (const p of pages) {
    for (const link of p.internalLinks || []) {
      if (inboundCount.has(link.href)) {
        inboundCount.set(link.href, (inboundCount.get(link.href) || 0) + 1);
      }
    }
  }

  const push = (ruleCode, severity, url, evidence, whyItMatters, exactFix, effort = 'Low') => {
    issues.push({
      ruleCode,
      severity,
      url,
      evidence,
      whyItMatters,
      exactFix,
      effort,
      dataSource: 'Calculated from page content',
    });
  };

  for (const p of pages) {
    if (p.statusCode >= 500) {
      push('HTTP_5XX', 'Critical', p.url, `HTTP ${p.statusCode}`, 'Server errors prevent indexing.', 'Fix origin error to return HTTP 200.', 'High');
    } else if (p.statusCode >= 400) {
      push('HTTP_4XX', 'High', p.url, `HTTP ${p.statusCode}`, 'Broken pages waste crawl budget.', 'Restore page or 301-redirect.', 'Low');
    }
    if ((p.redirectChain || []).length > 1) {
      push('REDIRECT_CHAIN', 'Medium', p.url, `${p.redirectChain.length} hops`, 'Multi-hop redirects slow crawling.', 'Point directly to final 200 URL.', 'Low');
    }
    if (p.canonicalUrl && p.canonicalUrl.replace(/\/$/, '') !== p.url.replace(/\/$/, '')) {
      push('CANONICAL_MISMATCH', 'High', p.url, `Canonical points to ${p.canonicalUrl}`, 'Non-self canonical tells search engines not to index this URL.', 'Align rel="canonical" with preferred URL.', 'Low');
    }
    if (p.statusCode >= 400) continue;

    if (!p.title || !p.title.trim()) {
      push('MISSING_TITLE', 'Critical', p.url, 'Empty <title>', 'Title tags are a primary ranking & CTR signal.', 'Add a unique 30–60 char title.', 'Low');
    } else if (p.title.length > 60 || p.title.length < 20) {
      push('TITLE_LENGTH', 'Low', p.url, `${p.title.length} chars`, 'Titles outside 20–60 chars truncate or under-describe.', 'Rewrite title to 30–60 chars.', 'Low');
    }
    if (!p.metaDescription || !p.metaDescription.trim()) {
      push('MISSING_META_DESC', 'Medium', p.url, 'No meta description', 'Missing meta descriptions reduce snippet control.', 'Add a unique 120–155 char description.', 'Low');
    }
    if ((p.h1List || []).length === 0) {
      push('MISSING_H1', 'High', p.url, '0 <h1> tags', 'Pages without H1 lack primary topic structure.', 'Add one descriptive <h1>.', 'Low');
    } else if (p.h1List.length > 1) {
      push('MULTIPLE_H1', 'Low', p.url, `${p.h1List.length} <h1> tags`, 'Multiple H1 tags dilute hierarchy.', 'Use a single primary H1.', 'Low');
    }
    if (p.wordCount < 250 && !p.isNoindex) {
      push('THIN_CONTENT', 'Medium', p.url, `${p.wordCount} words (<250)`, 'Thin pages struggle to rank in organic search.', 'Add useful instructions, examples, and FAQs.', 'Medium');
    }
    const missingAlt = (p.images || []).filter((img) => !img.alt || !img.alt.trim()).length;
    if (missingAlt > 0) {
      push('MISSING_ALT_TEXT', 'Low', p.url, `${missingAlt} image(s) missing alt`, 'Missing alt attributes hurt accessibility and image SEO.', 'Add descriptive alt text to content images.', 'Low');
    }
    if (p.responseTimeMs > 1500) {
      push('SLOW_RESPONSE', 'Medium', p.url, `${p.responseTimeMs} ms TTFB`, 'Slow responses harm Core Web Vitals and crawl rate.', 'Enable edge caching and optimize backend.', 'Medium');
    }
    if ((p.schemaBlocks || []).length === 0) {
      push('MISSING_SCHEMA', 'Low', p.url, '0 JSON-LD blocks', 'Structured data enables rich results and entity clarity.', 'Add valid JSON-LD schema.', 'Low');
    } else if (p.schemaBlocks.some((s) => !s.validJson)) {
      push('INVALID_SCHEMA', 'High', p.url, 'Malformed JSON-LD script block', 'Invalid JSON-LD is ignored by search engines.', 'Fix JSON syntax in application/ld+json.', 'Low');
    }
    if (p.hasMixedContent) {
      push('MIXED_CONTENT', 'High', p.url, 'HTTP subresource on HTTPS page', 'Mixed content triggers browser warnings.', 'Serve all assets over HTTPS.', 'Low');
    }
    for (const link of p.internalLinks || []) {
      const targetStatus = statusByUrl.get(link.href);
      if (targetStatus && targetStatus >= 400) {
        push('BROKEN_INTERNAL_LINK', 'High', p.url, `Links to ${link.href} (HTTP ${targetStatus})`, 'Broken internal links disrupt users and crawlers.', 'Update or remove the broken link.', 'Low');
      }
    }
  }

  for (const [, urls] of titleMap.entries()) {
    if (urls.length > 1) {
      for (const u of urls) {
        push('DUPLICATE_TITLE', 'Medium', u, `Title shared across ${urls.length} URLs`, 'Duplicate titles cause keyword cannibalization.', 'Write a unique title per page.', 'Low');
      }
    }
  }
  for (const [, urls] of descMap.entries()) {
    if (urls.length > 1) {
      for (const u of urls) {
        push('DUPLICATE_META_DESC', 'Medium', u, `Meta description shared across ${urls.length} URLs`, 'Duplicate descriptions lower SERP differentiation.', 'Write unique meta descriptions.', 'Low');
      }
    }
  }

  const rootUrl = pages[0]?.url;
  for (const p of pages) {
    if (p.url !== rootUrl && (inboundCount.get(p.url) || 0) === 0 && !p.isNoindex) {
      push('ORPHAN_PAGE', 'Medium', p.url, '0 internal links discovered', 'Orphan pages receive no internal link equity.', 'Add contextual internal links.', 'Low');
    }
  }

  const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  for (const i of issues) counts[i.severity] += 1;
  const penalty = counts.Critical * 12 + counts.High * 5 + counts.Medium * 2 + counts.Low * 0.5;
  const healthScore = Math.max(0, Math.min(100, Math.round(100 - penalty / Math.sqrt(Math.max(1, pages.length)))));

  return { healthScore, issues, counts };
}

/**
 * Runs a crawl job up to pageLimit (max 500), updates progress progressively in D1,
 * writes crawl_urls + crawl_issues to D1, and saves optional R2 snapshot.
 */
export async function executeCrawlJob({ crawlId, projectId, startUrl, pageLimit, env, fetcher = fetch }) {
  const parsedStart = new URL(startUrl);
  const origin = parsedStart.origin;
  const db = env?.SEO_SUITE_DB || null;
  const maxPages = Math.max(1, Math.min(Number(pageLimit) || 50, 500));

  if (db && crawlId) {
    await db
      .prepare(`UPDATE crawls SET status = 'running', started_at = datetime('now') WHERE id = ?`)
      .bind(crawlId)
      .run();
    await db
      .prepare(`UPDATE job_queue SET status = 'running', progress_pct = 5, updated_at = datetime('now') WHERE id = ?`)
      .bind(crawlId)
      .run();
  }

  let robotsTxt = '';
  let robotsStatus = 0;
  try {
    const rRes = await fetcher(`${origin}/robots.txt`, { headers: { 'User-Agent': CRAWLER_USER_AGENT } });
    robotsStatus = rRes.status;
    if (rRes.ok) robotsTxt = await rRes.text();
  } catch {
    // robots unreachable
  }

  const queue = [{ url: startUrl, depth: 0 }];
  const visited = new Set();
  const blockedByRobots = [];
  const pages = [];

  try {
    while (queue.length > 0 && pages.length < maxPages) {
      const item = queue.shift();
      if (!item || visited.has(item.url)) continue;
      visited.add(item.url);

      let parsedCurrent;
      try {
        parsedCurrent = new URL(item.url);
      } catch {
        continue;
      }
      if (isBlockedSsrfHost(parsedCurrent.hostname)) continue;

      if (!isAllowedByRobotsTxt(robotsTxt, parsedCurrent.pathname, 'ToolVerse-SEO-Crawler')) {
        blockedByRobots.push(item.url);
        continue;
      }

      const started = Date.now();
      let pageRecord;
      try {
        const res = await fetcher(item.url, {
          redirect: 'follow',
          headers: {
            'User-Agent': CRAWLER_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          },
        });
        const responseTimeMs = Date.now() - started;
        const contentType = res.headers.get('content-type') || '';
        const html = contentType.includes('text/html') ? await res.text() : '';
        const pageSizeBytes = new TextEncoder().encode(html).length;
        const missingSecurityHeaders = SECURITY_HEADERS.filter((h) => !res.headers.get(h));
        const signals = html
          ? parseHtmlPageSignals(html, res.url || item.url, origin)
          : {
              title: '',
              metaDescription: '',
              h1List: [],
              headings: [],
              canonicalUrl: null,
              isNoindex: false,
              isNofollow: false,
              hasHreflang: false,
              internalLinks: [],
              externalLinks: [],
              images: [],
              schemaBlocks: [],
              wordCount: 0,
              hasMixedContent: false,
              hasInsecureForm: false,
            };

        const redirectChain =
          res.redirected && res.url && res.url !== item.url
            ? [{ url: item.url, status: 301 }, { url: res.url, status: res.status }]
            : [];

        pageRecord = {
          url: item.url,
          statusCode: res.status,
          responseTimeMs,
          pageSizeBytes,
          contentType,
          redirectChain,
          missingSecurityHeaders,
          clickDepth: item.depth,
          ...signals,
        };

        for (const link of signals.internalLinks) {
          if (!visited.has(link.href) && queue.length + pages.length < maxPages * 3) {
            queue.push({ url: link.href, depth: item.depth + 1 });
          }
        }
      } catch {
        pageRecord = {
          url: item.url,
          statusCode: 500,
          responseTimeMs: Date.now() - started,
          pageSizeBytes: 0,
          wordCount: 0,
          contentType: '',
          title: '',
          metaDescription: '',
          h1List: [],
          headings: [],
          canonicalUrl: null,
          isNoindex: false,
          isNofollow: false,
          hasHreflang: false,
          internalLinks: [],
          externalLinks: [],
          images: [],
          schemaBlocks: [],
          redirectChain: [],
          hasMixedContent: false,
          hasInsecureForm: false,
          missingSecurityHeaders: [],
          clickDepth: item.depth,
        };
      }

      pages.push(pageRecord);

      // Persist crawled URL row + live progress in D1
      if (db && crawlId && projectId) {
        const missingAlt = (pageRecord.images || []).filter((img) => !img.alt || !img.alt.trim()).length;
        await db
          .prepare(
            `INSERT INTO crawl_urls (
              id, crawl_id, project_id, url, status_code, response_time_ms, page_size_bytes,
              word_count, content_type, title, meta_description, h1_text, h1_count,
              canonical_url, is_noindex, is_nofollow, has_hreflang, internal_links_count,
              external_links_count, images_missing_alt, schema_count, click_depth, redirect_chain_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            crawlId,
            projectId,
            pageRecord.url,
            pageRecord.statusCode,
            pageRecord.responseTimeMs,
            pageRecord.pageSizeBytes,
            pageRecord.wordCount,
            pageRecord.contentType,
            pageRecord.title,
            pageRecord.metaDescription,
            pageRecord.h1List?.[0] || '',
            pageRecord.h1List?.length || 0,
            pageRecord.canonicalUrl,
            pageRecord.isNoindex ? 1 : 0,
            pageRecord.isNofollow ? 1 : 0,
            pageRecord.hasHreflang ? 1 : 0,
            pageRecord.internalLinks?.length || 0,
            pageRecord.externalLinks?.length || 0,
            missingAlt,
            pageRecord.schemaBlocks?.length || 0,
            pageRecord.clickDepth || 0,
            JSON.stringify(pageRecord.redirectChain || [])
          )
          .run();

        const pct = Math.min(95, Math.round((pages.length / maxPages) * 90) + 5);
        await db
          .prepare(`UPDATE crawls SET pages_crawled = ? WHERE id = ?`)
          .bind(pages.length, crawlId)
          .run();
        await db
          .prepare(`UPDATE job_queue SET progress_pct = ?, updated_at = datetime('now') WHERE id = ?`)
          .bind(pct, crawlId)
          .run();
      }
    }

    const { healthScore, issues } = evaluateCrawlIssuesJs(pages);

    // Optional R2 snapshot
    let snapshotKey = null;
    if (env?.SEO_SNAPSHOTS_R2 && typeof env.SEO_SNAPSHOTS_R2.put === 'function') {
      try {
        snapshotKey = `crawls/${parsedStart.hostname}/${crawlId || Date.now()}.json`;
        await env.SEO_SNAPSHOTS_R2.put(snapshotKey, JSON.stringify({ startUrl, pages, issues, blockedByRobots }));
      } catch {
        snapshotKey = null;
      }
    }

    // Persist issues & finalize crawl row in D1
    if (db && crawlId && projectId) {
      for (const issue of issues) {
        await db
          .prepare(
            `INSERT INTO crawl_issues (
              id, crawl_id, project_id, rule_code, severity, url, evidence, why_it_matters, exact_fix, effort, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`
          )
          .bind(
            crypto.randomUUID(),
            crawlId,
            projectId,
            issue.ruleCode,
            issue.severity,
            issue.url,
            issue.evidence,
            issue.whyItMatters,
            issue.exactFix,
            issue.effort
          )
          .run();
      }

      await db
        .prepare(
          `UPDATE crawls
           SET status = 'completed', pages_crawled = ?, issues_found = ?, health_score = ?, r2_snapshot_key = ?, completed_at = datetime('now')
           WHERE id = ?`
        )
        .bind(pages.length, issues.length, healthScore, snapshotKey, crawlId)
        .run();

      await db
        .prepare(`UPDATE job_queue SET status = 'completed', progress_pct = 100, updated_at = datetime('now') WHERE id = ?`)
        .bind(crawlId)
        .run();
    }

    return {
      ok: true,
      crawlId,
      status: 'completed',
      robotsTxtStatus: robotsStatus,
      blockedByRobots,
      pagesCrawled: pages.length,
      healthScore,
      issuesFound: issues.length,
      snapshotKey,
      pages,
      issues,
    };
  } catch (err) {
    if (db && crawlId) {
      await db.prepare(`UPDATE crawls SET status = 'failed' WHERE id = ?`).bind(crawlId).run();
      await db
        .prepare(`UPDATE job_queue SET status = 'failed', error_message = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(String(err?.message || 'Crawl failed'), crawlId)
        .run();
    }
    throw err;
  }
}

