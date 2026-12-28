import { checkLocalRateLimit, jsonResponse, validatePublicUrl } from '../../../lib/seo-suite/cfHelpers.js';
import { executeCrawlJob } from '../../../lib/seo-suite/crawlRunner.js';

/**
 * GET /api/seo-suite/crawl?id=<crawlId> | ?projectId=<projectId>
 * Returns live queued/running/completed crawl status, progress, crawled URLs, and issues from D1.
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env?.SEO_SUITE_DB) {
    return jsonResponse({ ok: false, error: 'Cloudflare D1 database (SEO_SUITE_DB) is not bound.' }, 503);
  }

  const url = new URL(request.url);
  const crawlId = url.searchParams.get('id');
  const projectId = url.searchParams.get('projectId');

  try {
    let crawl;
    if (crawlId) {
      crawl = await env.SEO_SUITE_DB.prepare(`SELECT * FROM crawls WHERE id = ?`).bind(crawlId).first();
    } else if (projectId) {
      crawl = await env.SEO_SUITE_DB.prepare(
        `SELECT * FROM crawls WHERE project_id = ? ORDER BY created_at DESC LIMIT 1`
      )
        .bind(projectId)
        .first();
    } else {
      return jsonResponse({ ok: false, error: 'Provide id or projectId query parameter.' }, 400);
    }

    if (!crawl) {
      return jsonResponse({ ok: false, error: 'Crawl not found.' }, 404);
    }

    const [urlsRes, issuesRes, jobRow] = await Promise.all([
      env.SEO_SUITE_DB.prepare(`SELECT * FROM crawl_urls WHERE crawl_id = ? ORDER BY created_at ASC LIMIT 500`)
        .bind(crawl.id)
        .all(),
      env.SEO_SUITE_DB.prepare(`SELECT * FROM crawl_issues WHERE crawl_id = ? ORDER BY created_at ASC LIMIT 1000`)
        .bind(crawl.id)
        .all(),
      env.SEO_SUITE_DB.prepare(`SELECT status, progress_pct, error_message FROM job_queue WHERE id = ?`)
        .bind(crawl.id)
        .first(),
    ]);

    return jsonResponse({
      ok: true,
      storage: 'd1',
      dataSource: 'Public crawl data',
      crawl,
      progressPct: jobRow?.progress_pct ?? (crawl.status === 'completed' ? 100 : 0),
      pages: (urlsRes.results || []).map((r) => ({
        url: r.url,
        statusCode: r.status_code,
        responseTimeMs: r.response_time_ms,
        pageSizeBytes: r.page_size_bytes,
        wordCount: r.word_count,
        contentType: r.content_type || '',
        title: r.title || '',
        metaDescription: r.meta_description || '',
        h1List: r.h1_text ? [r.h1_text] : [],
        headings: [],
        canonicalUrl: r.canonical_url || null,
        isNoindex: Boolean(r.is_noindex),
        isNofollow: Boolean(r.is_nofollow),
        hasHreflang: Boolean(r.has_hreflang),
        internalLinks: [],
        externalLinks: [],
        images: [],
        schemaBlocks: [],
        redirectChain: r.redirect_chain_json ? JSON.parse(r.redirect_chain_json) : [],
        hasMixedContent: false,
        hasInsecureForm: false,
        missingSecurityHeaders: [],
      })),
      issues: (issuesRes.results || []).map((i) => ({
        ruleCode: i.rule_code,
        severity: i.severity,
        url: i.url,
        evidence: i.evidence,
        whyItMatters: i.why_it_matters,
        exactFix: i.exact_fix,
        effort: i.effort,
        dataSource: 'Calculated from page content',
      })),
    });
  } catch {
    return jsonResponse({ ok: false, error: 'Failed to load crawl progress from D1.' }, 500);
  }
}

/**
 * POST /api/seo-suite/crawl
 * Enqueues a non-blocking 1–500 page crawl via Cloudflare Queue (SEO_CRAWL_QUEUE) or waitUntil,
 * persisting crawl state, URLs, and issues to Cloudflare D1 (SEO_SUITE_DB).
 */
export async function onRequestPost(context) {
  const { request, env, waitUntil } = context;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rl = checkLocalRateLimit(ip, 10, 60_000);
  if (!rl.allowed) {
    return jsonResponse({ error: 'Rate limit exceeded. Please wait a minute before starting another crawl.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const check = validatePublicUrl(body?.url);
  if (!check.ok) {
    return jsonResponse({ error: check.error }, 400);
  }

  const pageLimit = Math.max(1, Math.min(Number(body?.pageLimit) || 50, 500));
  const fetcher = typeof body?._testFetch === 'function' ? body._testFetch : fetch;

  // When D1 is bound: create queued job & return HTTP 202 non-blocking immediately!
  if (env?.SEO_SUITE_DB) {
    const crawlId = crypto.randomUUID();
    let projectId = body?.projectId || null;

    if (!projectId) {
      const existing = await env.SEO_SUITE_DB.prepare(
        `SELECT id FROM projects WHERE status = 'active' ORDER BY created_at DESC LIMIT 1`
      ).first();
      if (existing?.id) {
        projectId = existing.id;
      } else {
        // Ensure default user & project exist so FK constraint succeeds
        await env.SEO_SUITE_DB.prepare(
          `INSERT OR IGNORE INTO users (id, email, display_name, plan) VALUES ('default-free-user', 'free-workspace@toolverse.baby', 'ToolVerse User', 'free')`
        ).run();
        projectId = crypto.randomUUID();
        await env.SEO_SUITE_DB.prepare(
          `INSERT INTO projects (id, user_id, name, primary_domain, status) VALUES (?, 'default-free-user', ?, ?, 'active')`
        )
          .bind(projectId, check.parsed.hostname, check.url)
          .run();
      }
    }

    await env.SEO_SUITE_DB.prepare(
      `INSERT INTO crawls (id, project_id, domain, status, page_limit, pages_crawled, issues_found)
       VALUES (?, ?, ?, 'queued', ?, 0, 0)`
    )
      .bind(crawlId, projectId, check.parsed.hostname, pageLimit)
      .run();

    await env.SEO_SUITE_DB.prepare(
      `INSERT INTO job_queue (id, project_id, job_type, status, progress_pct, payload_json)
       VALUES (?, ?, 'site_crawl', 'queued', 0, ?)`
    )
      .bind(crawlId, projectId, JSON.stringify({ startUrl: check.url, pageLimit }))
      .run();

    const jobPayload = { crawlId, projectId, startUrl: check.url, pageLimit };

    if (env?.SEO_CRAWL_QUEUE && typeof env.SEO_CRAWL_QUEUE.send === 'function') {
      await env.SEO_CRAWL_QUEUE.send(jobPayload);
      return jsonResponse(
        {
          ok: true,
          queued: true,
          executionMode: 'cloudflare-queue',
          dataSource: 'Public crawl data',
          crawlId,
          projectId,
          status: 'queued',
          pageLimit,
        },
        202
      );
    }

    if (typeof waitUntil === 'function') {
      waitUntil(executeCrawlJob({ ...jobPayload, env, fetcher }));
      return jsonResponse(
        {
          ok: true,
          queued: true,
          executionMode: 'waitUntil',
          dataSource: 'Public crawl data',
          crawlId,
          projectId,
          status: 'queued',
          pageLimit,
        },
        202
      );
    }

    // Fallback in non-Worker test environments without waitUntil/Queue
    const result = await executeCrawlJob({ ...jobPayload, env, fetcher });
    return jsonResponse({ ...result, dataSource: 'Public crawl data', queued: false }, 200);
  }

  // Fallback when D1 is not yet bound (e.g., local unit test or unconfigured Preview)
  const syncLimit = Math.min(pageLimit, 25);
  const result = await executeCrawlJob({
    crawlId: null,
    projectId: null,
    startUrl: check.url,
    pageLimit: syncLimit,
    env,
    fetcher,
  });

  return jsonResponse({
    ...result,
    dataSource: 'Public crawl data',
    startUrl: check.url,
    domain: check.parsed.hostname,
    blockedByRobotsCount: result.blockedByRobots.length,
    freeTierPageCap: 500,
    edgeBatchLimit: syncLimit,
  });
}
