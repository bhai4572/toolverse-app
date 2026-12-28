import { checkLocalRateLimit, jsonResponse, validatePublicUrl } from '../../../lib/seo-suite/cfHelpers.js';

/**
 * POST /api/seo-suite/backlinks
 * Honest partial backlink discovery via Common Crawl CDX Public Index.
 * Never claims completeness or fabricates Domain Rating / total backlinks.
 */
export async function onRequestPost(context) {
  const { request } = context;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkLocalRateLimit(ip, 10, 60_000).allowed) {
    return jsonResponse({ error: 'Rate limit exceeded. Please wait a minute.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawInput = String(body?.domain || body?.url || '').trim();
  const normalized = rawInput.startsWith('http://') || rawInput.startsWith('https://') ? rawInput : `https://${rawInput}`;
  const check = validatePublicUrl(normalized);
  if (!check.ok) {
    return jsonResponse({ error: check.error }, 400);
  }

  const domain = check.parsed.hostname.replace(/^www\./, '');
  const cdxUrl = `https://index.commoncrawl.org/CC-MAIN-2024-51-index?url=*.${encodeURIComponent(domain)}/*&output=json&limit=40`;

  try {
    const res = await fetch(cdxUrl, {
      headers: { 'User-Agent': 'ToolVerse-SEO-Suite/1.0 (+https://toolverse.baby/seo)' },
    });

    if (!res.ok) {
      return jsonResponse({
        ok: true,
        domain,
        dataSource: 'Unavailable',
        coverage: 'partial',
        disclaimer: 'This is a partial public-web index, not a commercial backlink index.',
        domainAuthority: null,
        domainAuthorityLabel: 'Unavailable',
        discoveredCount: 0,
        records: [],
        note: `Common Crawl index returned HTTP ${res.status}. Try again shortly.`,
      });
    }

    const text = await res.text();
    const lines = text.split('\n').filter((l) => l.trim().startsWith('{'));
    const records = [];
    for (const line of lines.slice(0, 40)) {
      try {
        const row = JSON.parse(line);
        records.push({
          url: row.url || '',
          status: row.status || '',
          mime: row.mime || '',
          timestamp: row.timestamp || '',
          source: 'Common Crawl (CC-MAIN-2024-51)',
        });
      } catch {
        // skip malformed ndjson line
      }
    }

    return jsonResponse({
      ok: true,
      domain,
      dataSource: 'Public crawl data',
      coverage: 'partial',
      disclaimer: 'This is a partial public-web index, not a commercial backlink index.',
      domainAuthority: null,
      domainAuthorityLabel: 'Unavailable',
      discoveredCount: records.length,
      records,
    });
  } catch {
    return jsonResponse({
      ok: true,
      domain,
      dataSource: 'Unavailable',
      coverage: 'partial',
      disclaimer: 'This is a partial public-web index, not a commercial backlink index.',
      domainAuthority: null,
      domainAuthorityLabel: 'Unavailable',
      discoveredCount: 0,
      records: [],
      note: 'Common Crawl public index could not be reached.',
    });
  }
}

