/**
 * Deterministic SEO Suite Engines (Zero Fake Metrics):
 * - 21-rule Technical & Site Audit Engine
 * - Internal Link Graph & Orphan Page Optimizer
 * - Weighted On-Page SEO Checker
 * - Honest Keyword Expansion & Intent Clustering (no fake volume/KD/CPC)
 * - Free-Tier Quota Enforcement
 */

import {
  FREE_TIER_LIMITS,
  type AuditIssueRecord,
  type CrawledPageRecord,
  type HonestKeywordIdea,
  type InternalLinkGraphReport,
  type OnPageCheckResult,
  type QuotaCheckResult,
} from './types';

/**
 * Runs all 21 real technical & on-page audit rules across crawled pages.
 */
export function runSiteAuditRules(pages: CrawledPageRecord[]): {
  healthScore: number;
  issues: AuditIssueRecord[];
  countsBySeverity: Record<'Critical' | 'High' | 'Medium' | 'Low', number>;
} {
  const issues: AuditIssueRecord[] = [];
  const titleMap = new Map<string, string[]>();
  const descMap = new Map<string, string[]>();
  const hashMap = new Map<string, string[]>();
  const statusByUrl = new Map<string, number>();
  const inboundCount = new Map<string, number>();

  for (const p of pages) {
    statusByUrl.set(p.url, p.statusCode);
    inboundCount.set(p.url, inboundCount.get(p.url) || 0);
    if (p.title.trim()) {
      const k = p.title.trim().toLowerCase();
      titleMap.set(k, [...(titleMap.get(k) || []), p.url]);
    }
    if (p.metaDescription.trim()) {
      const k = p.metaDescription.trim().toLowerCase();
      descMap.set(k, [...(descMap.get(k) || []), p.url]);
    }
    if (p.contentHash) {
      hashMap.set(p.contentHash, [...(hashMap.get(p.contentHash) || []), p.url]);
    }
  }

  for (const p of pages) {
    for (const link of p.internalLinks) {
      if (inboundCount.has(link.href)) {
        inboundCount.set(link.href, (inboundCount.get(link.href) || 0) + 1);
      }
    }
  }

  const push = (
    ruleCode: string,
    severity: AuditIssueRecord['severity'],
    url: string,
    evidence: string,
    whyItMatters: string,
    exactFix: string,
    effort: AuditIssueRecord['effort'] = 'Low'
  ) => {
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
    // 1. 4xx / 5xx status codes
    if (p.statusCode >= 500) {
      push('HTTP_5XX', 'Critical', p.url, `HTTP ${p.statusCode}`, 'Server errors prevent indexing and break user sessions.', 'Fix the origin server error so the URL returns HTTP 200.', 'High');
    } else if (p.statusCode >= 400) {
      push('HTTP_4XX', 'High', p.url, `HTTP ${p.statusCode}`, 'Broken pages waste crawl budget and hurt UX.', 'Restore the page or 301-redirect internal links to the canonical replacement.', 'Low');
    }

    // 2. Redirect chain
    if (p.redirectChain.length > 1) {
      push('REDIRECT_CHAIN', 'Medium', p.url, `${p.redirectChain.length} hops`, 'Multi-hop redirects add latency and dilute crawl efficiency.', 'Point the source URL directly to the final 200 destination in a single 301 hop.', 'Low');
    }

    // 3. Noindex page in sitemap
    if (p.isNoindex && p.inSitemap) {
      push('NOINDEX_IN_SITEMAP', 'Critical', p.url, 'meta robots=noindex + present in sitemap.xml', 'Conflicting signals waste crawl budget and trigger GSC warnings.', 'Remove noindex URLs from sitemap.xml or remove noindex if the page should rank.', 'Low');
    }

    // 4. Canonical mismatch
    if (p.canonicalUrl && p.canonicalUrl.replace(/\/$/, '') !== p.url.replace(/\/$/, '')) {
      push('CANONICAL_MISMATCH', 'High', p.url, `Canonical points to ${p.canonicalUrl}`, 'Non-self canonicals tell Google not to index this URL.', 'Set rel="canonical" to the exact preferred URL or redirect duplicates.', 'Low');
    }

    if (p.statusCode >= 400) continue;

    // 5. Missing title / length
    if (!p.title.trim()) {
      push('MISSING_TITLE', 'Critical', p.url, 'Empty <title>', 'Title tags are a primary ranking and SERP CTR signal.', 'Add a unique descriptive <title> between 30 and 60 characters.', 'Low');
    } else if (p.title.length > 60 || p.title.length < 20) {
      push('TITLE_LENGTH', 'Low', p.url, `${p.title.length} chars ("${p.title.slice(0, 65)}")`, 'Overly long titles truncate in SERPs; very short titles under-describe intent.', 'Rewrite the title to 30–60 characters with the primary keyword first.', 'Low');
    }

    // 6. Missing meta description
    if (!p.metaDescription.trim()) {
      push('MISSING_META_DESC', 'Medium', p.url, 'No meta description', 'Missing descriptions let Google pull arbitrary snippets, lowering CTR.', 'Write a unique 120–155 character summary matching user intent.', 'Low');
    }

    // 7. Missing / multiple H1
    if (p.h1List.length === 0) {
      push('MISSING_H1', 'High', p.url, '0 <h1> tags', 'Pages without an H1 lack a clear primary topic heading.', 'Add one descriptive <h1> matching the page topic.', 'Low');
    } else if (p.h1List.length > 1) {
      push('MULTIPLE_H1', 'Low', p.url, `${p.h1List.length} <h1> tags`, 'Multiple H1s weaken heading hierarchy clarity.', 'Keep a single primary <h1> and demote secondary headings to <h2>.', 'Low');
    }

    // 8. Thin content (< 250 words)
    if (!p.isNoindex && p.wordCount < 250) {
      push('THIN_CONTENT', 'Medium', p.url, `${p.wordCount} words`, 'Thin pages struggle to rank or qualify for AI Overviews.', 'Add clear instructions, worked examples, limitations, and FAQs (>= 250 words).', 'Medium');
    }

    // 9. Broken internal links
    for (const link of p.internalLinks) {
      const targetStatus = statusByUrl.get(link.href);
      if (targetStatus && targetStatus >= 400) {
        push('BROKEN_INTERNAL_LINK', 'High', p.url, `Links to ${link.href} (HTTP ${targetStatus})`, 'Broken internal links create dead ends for users and crawlers.', `Update or remove the link pointing to ${link.href}.`, 'Low');
      }
    }

    // 10. Missing alt text & large images
    const missingAlt = p.images.filter((img) => !img.alt.trim()).length;
    if (missingAlt > 0) {
      push('MISSING_ALT', 'Low', p.url, `${missingAlt}/${p.images.length} images missing alt`, 'Missing alt attributes hurt accessibility and Google Images SEO.', 'Add concise descriptive alt text to informative images.', 'Low');
    }
    const largeImgs = p.images.filter((img) => (img.sizeBytes || 0) > 250 * 1024);
    if (largeImgs.length > 0) {
      push('LARGE_IMAGE', 'Medium', p.url, `${largeImgs.length} image(s) > 250 KB`, 'Heavy images degrade LCP and mobile load speed.', 'Compress and convert images to WebP/AVIF below 150 KB.', 'Medium');
    }

    // 11. Slow response
    if (p.responseTimeMs > 800) {
      push('SLOW_RESPONSE', 'Medium', p.url, `TTFB ${p.responseTimeMs} ms`, 'High TTFB directly hurts LCP and crawl rate.', 'Enable CDN edge HTML caching (s-maxage + stale-while-revalidate).', 'Medium');
    }

    // 12. Missing / invalid schema
    if (p.schemaBlocks.length === 0) {
      push('MISSING_SCHEMA', 'Low', p.url, '0 JSON-LD blocks', 'Structured data clarifies entity type and rich-result eligibility.', 'Add valid JSON-LD (SoftwareApplication, Article, or BreadcrumbList).', 'Low');
    } else if (p.schemaBlocks.some((s) => !s.validJson)) {
      push('INVALID_SCHEMA', 'High', p.url, 'Malformed JSON-LD script block', 'Invalid JSON-LD is ignored by search engines.', 'Fix JSON syntax errors and validate in Rich Results Test.', 'Low');
    }

    // 13. Mixed content & insecure forms
    if (p.hasMixedContent) {
      push('MIXED_CONTENT', 'High', p.url, 'HTTP subresource on HTTPS page', 'Mixed content triggers browser warnings and breaks assets.', 'Upgrade all asset URLs to HTTPS.', 'Low');
    }
    if (p.hasInsecureForm) {
      push('INSECURE_FORM', 'High', p.url, 'Form submits over plain HTTP', 'Insecure forms expose user input in transit.', 'Change form action URL to HTTPS.', 'Low');
    }

    // 14. Missing hreflang (informational)
    if (!p.hasHreflang && /\/(us|uk|ca|au|pakistan|india)\b/i.test(p.url)) {
      push('MISSING_HREFLANG', 'Low', p.url, 'Regional URL without hreflang', 'Regional variants benefit from explicit hreflang annotations.', 'Add rel="alternate" hreflang tags for regional equivalents.', 'Low');
    }
  }

  // 15. Duplicate titles, duplicate meta descriptions, duplicate content
  for (const [title, urls] of titleMap.entries()) {
    if (urls.length > 1) {
      for (const u of urls) {
        push('DUPLICATE_TITLE', 'High', u, `Shared by ${urls.length} URLs: "${title.slice(0, 60)}"`, 'Duplicate titles cause keyword cannibalization.', 'Write a distinct title targeting a unique primary intent for each URL.', 'Low');
      }
    }
  }

  for (const [, urls] of descMap.entries()) {
    if (urls.length > 1) {
      for (const u of urls) {
        push('DUPLICATE_META_DESC', 'Medium', u, `Meta description shared across ${urls.length} URLs`, 'Duplicate descriptions reduce SERP differentiation and CTR.', 'Write a unique meta description per indexable URL.', 'Low');
      }
    }
  }

  for (const [, urls] of hashMap.entries()) {
    if (urls.length > 1) {
      for (const u of urls) {
        push('DUPLICATE_CONTENT', 'High', u, `Identical body hash across ${urls.length} URLs`, 'Near-duplicate pages dilute ranking signals.', 'Consolidate with 301 redirects or canonical tags.', 'Medium');
      }
    }
  }

  // 16. Orphan pages (excluding homepage/first crawled URL)
  const rootUrl = pages[0]?.url;
  for (const p of pages) {
    if (p.url !== rootUrl && (inboundCount.get(p.url) || 0) === 0 && !p.isNoindex) {
      push('ORPHAN_PAGE', 'Medium', p.url, '0 internal links discovered during crawl', 'Orphan pages receive no internal PageRank and are rarely crawled.', 'Add contextual internal links from related category or guide pages.', 'Low');
    }
  }

  const countsBySeverity = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  for (const iss of issues) countsBySeverity[iss.severity] += 1;

  const penalty =
    countsBySeverity.Critical * 12 +
    countsBySeverity.High * 5 +
    countsBySeverity.Medium * 2 +
    countsBySeverity.Low * 0.5;
  const pageFactor = Math.max(1, pages.length);
  const healthScore = Math.max(0, Math.min(100, Math.round(100 - penalty / Math.sqrt(pageFactor))));

  return { healthScore, issues, countsBySeverity };
}

/**
 * Module 10: Internal Link Graph Optimizer
 */
export function buildInternalLinkGraph(pages: CrawledPageRecord[]): InternalLinkGraphReport {
  const known = new Set(pages.map((p) => p.url));
  const inbound = new Map<string, number>();
  const anchorCounts = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const p of pages) {
    inbound.set(p.url, 0);
    adjacency.set(
      p.url,
      p.internalLinks.map((l) => l.href).filter((h) => known.has(h))
    );
  }

  for (const p of pages) {
    for (const l of p.internalLinks) {
      if (known.has(l.href)) {
        inbound.set(l.href, (inbound.get(l.href) || 0) + 1);
      }
      const a = l.anchor.trim().toLowerCase();
      if (a.length >= 2) anchorCounts.set(a, (anchorCounts.get(a) || 0) + 1);
    }
  }

  // BFS click depth from homepage / first page
  const clickDepth: Record<string, number> = {};
  if (pages.length > 0) {
    const start = pages[0].url;
    clickDepth[start] = 0;
    const queue = [start];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const depth = clickDepth[curr];
      for (const next of adjacency.get(curr) || []) {
        if (clickDepth[next] === undefined) {
          clickDepth[next] = depth + 1;
          queue.push(next);
        }
      }
    }
  }

  const rootUrl = pages[0]?.url;
  const orphanPages = pages
    .filter((p) => p.url !== rootUrl && (inbound.get(p.url) || 0) === 0)
    .map((p) => p.url);

  const lowInboundPages = pages
    .filter((p) => p.url !== rootUrl && (inbound.get(p.url) || 0) <= 2)
    .map((p) => ({ url: p.url, inboundCount: inbound.get(p.url) || 0 }))
    .sort((a, b) => a.inboundCount - b.inboundCount);

  const overusedAnchors = [...anchorCounts.entries()]
    .filter(([, count]) => count >= 5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([anchor, count]) => ({ anchor, count }));

  // Contextual link suggestions by title token overlap
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4)
    );
  const tokensByUrl = new Map(pages.map((p) => [p.url, tokenize(`${p.title} ${p.h1List.join(' ')}`)]));
  const suggestions: InternalLinkGraphReport['suggestions'] = [];

  for (const target of lowInboundPages.slice(0, 10)) {
    const tTokens = tokensByUrl.get(target.url) || new Set();
    for (const src of pages) {
      if (src.url === target.url) continue;
      if ((adjacency.get(src.url) || []).includes(target.url)) continue;
      const sTokens = tokensByUrl.get(src.url) || new Set();
      const shared = [...tTokens].filter((t) => sTokens.has(t));
      if (shared.length >= 2) {
        suggestions.push({
          sourceUrl: src.url,
          targetUrl: target.url,
          sharedKeywords: shared.slice(0, 5),
          reason: `Target has only ${target.inboundCount} inbound link(s) and shares topic terms.`,
        });
        break;
      }
    }
  }

  return {
    dataSource: 'Calculated from page content',
    totalPages: pages.length,
    orphanPages,
    lowInboundPages,
    clickDepth,
    overusedAnchors,
    suggestions,
  };
}

/**
 * Module 6: Weighted On-Page SEO Checker (Calculated from page content only)
 */
export function analyzeOnPageSeo(input: {
  html: string;
  targetKeyword?: string;
}): OnPageCheckResult {
  const html = input.html || '';
  const kw = (input.targetKeyword || '').trim().toLowerCase();

  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
  const metaDesc =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1]?.trim() || '';
  const h1Matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) =>
    m[1].replace(/<[^>]+>/g, '').trim()
  );
  const canonical = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i)?.[1] || '';
  const robots = html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)["']/i)?.[1] || '';
  const hasOpenGraph = /<meta[^>]+property=["']og:/i.test(html);
  const hasTwitterCard = /<meta[^>]+name=["']twitter:/i.test(html);
  const schemaCount = (html.match(/<script[^>]+type=["']application\/ld\+json["']/gi) || []).length;

  const imgs = html.match(/<img\b[^>]*>/gi) || [];
  const imgsWithAlt = imgs.filter((t) => /alt=["'][^"']+["']/i.test(t)).length;
  const imageAltCoveragePct = imgs.length === 0 ? 100 : Math.round((imgsWithAlt / imgs.length) * 100);

  const anchors = [...html.matchAll(/<a\b[^>]+href=["']([^"']+)["']/gi)].map((m) => m[1]);
  const externalLinks = anchors.filter((h) => /^https?:\/\//i.test(h)).length;
  const internalLinks = anchors.length - externalLinks;

  const plainText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = plainText ? plainText.split(/\s+/) : [];
  const wordCount = words.length;
  const sentences = Math.max(1, (plainText.match(/[.!?]+/g) || []).length);
  const avgWordsPerSentence = wordCount / sentences;
  const readabilityGrade = Number(Math.max(1, Math.min(18, 0.39 * avgWordsPerSentence + 4.5)).toFixed(1));

  let keywordDensityPct: number | null = null;
  if (kw && wordCount > 0) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hits = (plainText.toLowerCase().match(new RegExp(`\\b${escaped}\\b`, 'g')) || []).length;
    keywordDensityPct = Number(((hits / wordCount) * 100).toFixed(2));
  }

  const isIndexable = !/noindex/i.test(robots);

  const checklist = [
    {
      id: 'title-len',
      label: 'Title length (30–60 chars)',
      passed: title.length >= 30 && title.length <= 60,
      evidence: `${title.length} chars`,
      suggestion: 'Keep title between 30 and 60 characters with the primary keyword near the start.',
    },
    {
      id: 'meta-len',
      label: 'Meta description length (120–155 chars)',
      passed: metaDesc.length >= 120 && metaDesc.length <= 155,
      evidence: `${metaDesc.length} chars`,
      suggestion: 'Write a concise 120–155 character summary explaining what the user gets.',
    },
    {
      id: 'h1-unique',
      label: 'Single H1 heading',
      passed: h1Matches.length === 1,
      evidence: `${h1Matches.length} H1 tag(s)`,
      suggestion: 'Include exactly one H1 tag describing the main page topic.',
    },
    {
      id: 'word-count',
      label: 'Substantial copy (>= 250 words)',
      passed: wordCount >= 250,
      evidence: `${wordCount} words`,
      suggestion: 'Expand with actionable instructions, examples, limitations, and FAQs.',
    },
    {
      id: 'canonical',
      label: 'Canonical tag present',
      passed: Boolean(canonical),
      evidence: canonical || 'Missing',
      suggestion: 'Declare a self-referencing <link rel="canonical" href="...">.',
    },
    {
      id: 'indexable',
      label: 'Indexable (no noindex directive)',
      passed: isIndexable,
      evidence: robots || 'index, follow (default)',
      suggestion: 'Remove noindex if this page is intended to rank organically.',
    },
    {
      id: 'img-alt',
      label: 'Image alt text coverage (>= 90%)',
      passed: imageAltCoveragePct >= 90,
      evidence: `${imageAltCoveragePct}% (${imgsWithAlt}/${imgs.length})`,
      suggestion: 'Add descriptive alt attributes to all informative images.',
    },
    {
      id: 'schema',
      label: 'Structured data (JSON-LD) present',
      passed: schemaCount > 0,
      evidence: `${schemaCount} JSON-LD block(s)`,
      suggestion: 'Add valid JSON-LD matching the visible page content.',
    },
    {
      id: 'social',
      label: 'Open Graph & Twitter Cards',
      passed: hasOpenGraph && hasTwitterCard,
      evidence: `OG=${hasOpenGraph ? 'Yes' : 'No'}, Twitter=${hasTwitterCard ? 'Yes' : 'No'}`,
      suggestion: 'Add og:title, og:description, og:image, and twitter:card tags.',
    },
  ];

  const passedCount = checklist.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checklist.length) * 100);

  const beforeAfterExamples: OnPageCheckResult['beforeAfterExamples'] = [];
  if (title.length < 30 || title.length > 60) {
    beforeAfterExamples.push({
      element: 'Title Tag',
      before: title || '(Missing title)',
      after: kw
        ? `${kw.charAt(0).toUpperCase() + kw.slice(1)} — Free Online Tool | ToolVerse`
        : 'Concise Primary Keyword — Clear Benefit | Brand',
    });
  }
  if (metaDesc.length < 120 || metaDesc.length > 155) {
    beforeAfterExamples.push({
      element: 'Meta Description',
      before: metaDesc || '(Missing meta description)',
      after: kw
        ? `Use our free ${kw} directly in your browser. Fast, private, no sign-up required, with clear steps and instant results.`
        : 'Clear 135-character summary stating what the page solves, who it is for, and why it is trustworthy.',
    });
  }

  return {
    dataSource: 'Calculated from page content',
    score,
    checklist,
    beforeAfterExamples,
    metrics: {
      titleLength: title.length,
      metaDescriptionLength: metaDesc.length,
      h1Count: h1Matches.length,
      wordCount,
      keywordDensityPct,
      internalLinks,
      externalLinks,
      imageAltCoveragePct,
      schemaCount,
      readabilityGrade,
      hasCanonical: Boolean(canonical),
      isIndexable,
      hasOpenGraph,
      hasTwitterCard,
    },
  };
}

/**
 * Module 3: Honest Keyword Expansion & Clustering (Zero Fake Volume / KD / CPC)
 */
export function expandAndClusterKeywords(input: {
  seed: string;
  gscQueries?: string[];
  pageText?: string;
}): HonestKeywordIdea[] {
  const ideas: HonestKeywordIdea[] = [];
  const seen = new Set<string>();

  const classifyIntent = (kw: string): HonestKeywordIdea['intent'] => {
    const l = kw.toLowerCase();
    if (/^(how|what|why|when|guide|tutorial|examples?)\b/.test(l)) return 'Informational';
    if (/\b(best|top|vs|compare|alternative|review|pricing)\b/.test(l)) return 'Commercial';
    if (/\b(free|online|download|converter|generator|calculator|checker|tool)\b/.test(l)) return 'Transactional';
    if (/\b(login|portal|dashboard|official)\b/.test(l)) return 'Navigational';
    return 'Informational';
  };

  const add = (kw: string, cluster: string, source: HonestKeywordIdea['source']) => {
    const clean = kw.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!clean || clean.length < 3 || seen.has(clean)) return;
    seen.add(clean);
    ideas.push({
      keyword: clean,
      intent: classifyIntent(clean),
      cluster,
      source,
      searchVolume: null,
      difficulty: null,
      cpc: null,
    });
  };

  for (const q of input.gscQueries || []) {
    add(q, 'GSC Queries', 'Google Search Console data');
  }

  const seed = (input.seed || '').trim();
  if (seed) {
    add(seed, 'Core Seed', 'User-provided data');
    const modifiers = [
      `free ${seed} online`,
      `how to use ${seed}`,
      `best ${seed}`,
      `${seed} without upload`,
      `${seed} alternative`,
      `${seed} guide`,
      `what is ${seed}`,
    ];
    for (const m of modifiers) add(m, 'Modifier Expansion', 'Calculated from page content');
  }

  if (input.pageText) {
    const words = input.pageText
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const bigrams = new Map<string, number>();
    for (let i = 0; i < words.length - 1; i++) {
      const bg = `${words[i]} ${words[i + 1]}`;
      bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
    }
    for (const [bg] of [...bigrams.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      add(bg, 'Extracted From Page', 'Calculated from page content');
    }
  }

  return ideas;
}

/**
 * Free-Tier Quota Enforcement (Never silently fails)
 */
export function checkFreeTierQuota(
  bucket: 'projects' | 'crawl_pages' | 'weekly_crawls' | 'keywords' | 'competitors' | 'ai_prompts',
  currentUsed: number,
  requestedDelta: number = 1
): QuotaCheckResult {
  const limitMap: Record<typeof bucket, number> = {
    projects: FREE_TIER_LIMITS.maxProjectsPerUser,
    crawl_pages: FREE_TIER_LIMITS.maxCrawledPagesPerAudit,
    weekly_crawls: FREE_TIER_LIMITS.maxFullCrawlsPerWeek,
    keywords: FREE_TIER_LIMITS.maxTrackedKeywords,
    competitors: FREE_TIER_LIMITS.maxCompetitorDomains,
    ai_prompts: FREE_TIER_LIMITS.maxAiVisibilityPrompts,
  };
  const limit = limitMap[bucket];
  const remaining = Math.max(0, limit - currentUsed);
  const allowed = currentUsed + requestedDelta <= limit;

  return {
    allowed,
    limit,
    used: currentUsed,
    remaining,
    message: allowed
      ? undefined
      : `Free tier limit reached for ${bucket} (${currentUsed}/${limit} used).`,
  };
}

