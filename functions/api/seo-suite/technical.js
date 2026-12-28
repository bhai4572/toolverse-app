import {
  CRAWLER_USER_AGENT,
  checkLocalRateLimit,
  jsonResponse,
  validatePublicUrl,
} from '../../../lib/seo-suite/cfHelpers.js';

/**
 * POST /api/seo-suite/technical
 * Live technical SEO checks using only free public sources:
 * - robots.txt & sitemap.xml HTTP checks
 * - HTTPS & HTTP security headers
 * - DNS records via Cloudflare DNS-over-HTTPS (cloudflare-dns.com/dns-query)
 * - Core Web Vitals & lab performance via Google PageSpeed Insights API v5
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkLocalRateLimit(ip, 15, 60_000).allowed) {
    return jsonResponse({ error: 'Rate limit exceeded. Please wait a minute.' }, 429);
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

  const targetUrl = check.url;
  const origin = check.parsed.origin;
  const hostname = check.parsed.hostname;
  const strategy = body?.strategy === 'desktop' ? 'desktop' : 'mobile';

  // 1. Main URL + robots.txt + sitemap.xml + DNS in parallel
  const [mainRes, robotsRes, sitemapRes, dnsARes, dnsTxtRes] = await Promise.allSettled([
    fetch(targetUrl, { redirect: 'follow', headers: { 'User-Agent': CRAWLER_USER_AGENT } }),
    fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': CRAWLER_USER_AGENT } }),
    fetch(`${origin}/sitemap.xml`, { headers: { 'User-Agent': CRAWLER_USER_AGENT } }),
    fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { Accept: 'application/dns-json' },
    }),
    fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=TXT`, {
      headers: { Accept: 'application/dns-json' },
    }),
  ]);

  let httpStatus = null;
  let finalUrl = targetUrl;
  let headers = {};
  let hasViewportMeta = false;
  if (mainRes.status === 'fulfilled') {
    httpStatus = mainRes.value.status;
    finalUrl = mainRes.value.url || targetUrl;
    for (const h of [
      'strict-transport-security',
      'content-security-policy',
      'x-content-type-options',
      'x-frame-options',
      'referrer-policy',
      'cache-control',
      'x-robots-tag',
    ]) {
      headers[h] = mainRes.value.headers.get(h) || null;
    }
    const html = await mainRes.value.text().catch(() => '');
    hasViewportMeta = /<meta[^>]*name=["']viewport["']/i.test(html);
  }

  const robots =
    robotsRes.status === 'fulfilled'
      ? { status: robotsRes.value.status, ok: robotsRes.value.ok, dataSource: 'Public crawl data' }
      : { status: null, ok: false, dataSource: 'Unavailable' };

  const sitemap =
    sitemapRes.status === 'fulfilled'
      ? { status: sitemapRes.value.status, ok: sitemapRes.value.ok, dataSource: 'Public crawl data' }
      : { status: null, ok: false, dataSource: 'Unavailable' };

  let dnsA = [];
  if (dnsARes.status === 'fulfilled' && dnsARes.value.ok) {
    const json = await dnsARes.value.json().catch(() => null);
    dnsA = Array.isArray(json?.Answer) ? json.Answer.map((a) => a.data) : [];
  }
  let dnsTxt = [];
  if (dnsTxtRes.status === 'fulfilled' && dnsTxtRes.value.ok) {
    const json = await dnsTxtRes.value.json().catch(() => null);
    dnsTxt = Array.isArray(json?.Answer) ? json.Answer.map((a) => a.data) : [];
  }

  // 2. Google PageSpeed Insights API v5 (free public endpoint, optional PSI_API_KEY env var)
  let psi = {
    dataSource: 'Unavailable',
    performanceScore: null,
    lcpMs: null,
    inpMs: null,
    cls: null,
    note: 'Data unavailable for this metric.',
  };

  try {
    const apiKeyParam = env?.PSI_API_KEY ? `&key=${encodeURIComponent(env.PSI_API_KEY)}` : '';
    const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(targetUrl)}&strategy=${strategy}&category=performance${apiKeyParam}`;
    const psiRes = await fetch(psiUrl);
    if (psiRes.ok) {
      const data = await psiRes.json();
      const score = data?.lighthouseResult?.categories?.performance?.score;
      const audits = data?.lighthouseResult?.audits || {};
      const crux = data?.loadingExperience?.metrics || {};
      psi = {
        dataSource: 'Live API data',
        performanceScore: typeof score === 'number' ? Math.round(score * 100) : null,
        lcpMs: crux?.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? audits?.['largest-contentful-paint']?.numericValue ?? null,
        inpMs: crux?.INTERACTION_TO_NEXT_PAINT?.percentile ?? null,
        cls:
          typeof crux?.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile === 'number'
            ? crux.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100
            : audits?.['cumulative-layout-shift']?.numericValue ?? null,
        note: 'Fetched live from Google PageSpeed Insights API v5.',
      };
    } else {
      psi.note = `PageSpeed Insights returned HTTP ${psiRes.status}. Configure PSI_API_KEY for higher quota.`;
    }
  } catch {
    psi.note = 'PageSpeed Insights request failed or timed out.';
  }

  return jsonResponse({
    ok: true,
    url: targetUrl,
    finalUrl,
    https: finalUrl.startsWith('https://'),
    httpStatus,
    hasViewportMeta,
    headers,
    robots,
    sitemap,
    dns: {
      dataSource: dnsA.length > 0 || dnsTxt.length > 0 ? 'Live API data' : 'Unavailable',
      aRecords: dnsA,
      txtRecords: dnsTxt.slice(0, 10),
    },
    coreWebVitals: psi,
  });
}

