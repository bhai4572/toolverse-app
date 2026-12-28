import {
  CRAWLER_USER_AGENT,
  checkLocalRateLimit,
  isAllowedByRobotsTxt,
  jsonResponse,
  parseHtmlPageSignals,
  validatePublicUrl,
} from '../../../lib/seo-suite/cfHelpers.js';

const SECURITY_HEADERS = [
  'strict-transport-security',
  'content-security-policy',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
];

/**
 * POST /api/seo-suite/crawl
 * Privacy-first, SSRF-guarded site crawler that respects robots.txt and crawls
 * internal links up to the free-tier cap (max 500; synchronous edge batch capped
 * to prevent Cloudflare Worker CPU/subrequest timeouts).
 */
export async function onRequestPost(context) {
  const { request, env } = context;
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

  // Free tier cap is 500; synchronous Pages Function batch defaults to 10 pages (max 25 per edge call to stay within CF subrequest limits)
  const requestedLimit = Number(body?.pageLimit) || 10;
  const maxPages = Math.max(1, Math.min(requestedLimit, 25));
  const fetcher = typeof body?._testFetch === 'function' ? body._testFetch : fetch;

  const startUrl = check.url;
  const origin = check.parsed.origin;

  // 1. Fetch robots.txt and obey rules
  let robotsTxt = '';
  let robotsStatus = 0;
  try {
    const rRes = await fetcher(`${origin}/robots.txt`, {
      headers: { 'User-Agent': CRAWLER_USER_AGENT },
    });
    robotsStatus = rRes.status;
    if (rRes.ok) robotsTxt = await rRes.text();
  } catch {
    // robots.txt unreachable -> proceed cautiously
  }

  const queue = [startUrl];
  const visited = new Set();
  const blockedByRobots = [];
  const pages = [];

  while (queue.length > 0 && pages.length < maxPages) {
    const currentUrl = queue.shift();
    if (!currentUrl || visited.has(currentUrl)) continue;
    visited.add(currentUrl);

    let parsedCurrent;
    try {
      parsedCurrent = new URL(currentUrl);
    } catch {
      continue;
    }

    if (!isAllowedByRobotsTxt(robotsTxt, parsedCurrent.pathname, 'ToolVerse-SEO-Crawler')) {
      blockedByRobots.push(currentUrl);
      continue;
    }

    const started = Date.now();
    try {
      const res = await fetcher(currentUrl, {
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
        ? parseHtmlPageSignals(html, res.url || currentUrl, origin)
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
        res.redirected && res.url && res.url !== currentUrl
          ? [{ url: currentUrl, status: 301 }, { url: res.url, status: res.status }]
          : [];

      pages.push({
        url: currentUrl,
        statusCode: res.status,
        responseTimeMs,
        pageSizeBytes,
        contentType,
        redirectChain,
        missingSecurityHeaders,
        ...signals,
      });

      // Enqueue internal links
      for (const link of signals.internalLinks) {
        if (!visited.has(link.href) && queue.length + pages.length < maxPages * 2) {
          queue.push(link.href);
        }
      }
    } catch {
      pages.push({
        url: currentUrl,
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
      });
    }
  }

  // Optional R2 snapshot persistence if binding is configured
  let snapshotKey = null;
  if (env?.SEO_SNAPSHOTS_R2 && typeof env.SEO_SNAPSHOTS_R2.put === 'function') {
    try {
      snapshotKey = `crawls/${check.parsed.hostname}/${Date.now()}.json`;
      await env.SEO_SNAPSHOTS_R2.put(snapshotKey, JSON.stringify({ startUrl, pages, blockedByRobots }));
    } catch {
      snapshotKey = null;
    }
  }

  return jsonResponse({
    ok: true,
    dataSource: 'Public crawl data',
    startUrl,
    domain: check.parsed.hostname,
    robotsTxtStatus: robotsStatus,
    blockedByRobotsCount: blockedByRobots.length,
    blockedByRobots,
    pagesCrawled: pages.length,
    freeTierPageCap: 500,
    edgeBatchLimit: maxPages,
    snapshotKey,
    pages,
  });
}

