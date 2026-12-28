/**
 * Production Cloudflare Pages Function: `/api/http-status`
 *
 * Performs a real server-side HTTP redirect trace (up to 10 hops) and returns
 * actual status codes, redirect locations, and per-hop response times.
 * Enforces SSRF protection (http/https only, blocks localhost and private IPs).
 */

const MAX_HOPS = 10;
const HOP_TIMEOUT_MS = 8000;

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

function isBlockedHost(hostname) {
  const host = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }
  const m172 = host.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function validatePublicHttpUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'URL is required.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL is too long (max 2048 characters).' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Include http:// or https://.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are supported.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed.' };
  }
  if (isBlockedHost(parsed.hostname)) {
    return { ok: false, error: 'Private, internal, and localhost URLs are not permitted.' };
  }
  return { ok: true, url: parsed.toString() };
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method.toUpperCase() !== 'POST') {
    return json({ error: 'Method not allowed. Use POST.' }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Malformed JSON body.' }, 400);
  }

  const check = validatePublicHttpUrl(body?.url);
  if (!check.ok) {
    return json({ error: check.error }, 400);
  }

  const hops = [];
  let currentUrl = check.url;
  const totalStart = Date.now();
  const fetcher = context.fetcher || fetch;

  try {
    for (let i = 0; i < MAX_HOPS; i++) {
      const hopStart = Date.now();
      const res = await fetcher(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': 'ToolVerse-HTTP-Checker/1.0' },
        signal: AbortSignal.timeout(HOP_TIMEOUT_MS),
      });
      const durationMs = Date.now() - hopStart;
      const location = res.headers.get('location');

      hops.push({
        hop: i + 1,
        url: currentUrl,
        status: res.status,
        statusText: res.statusText || '',
        location: location || null,
        durationMs,
      });

      if (res.status >= 300 && res.status < 400 && location) {
        const nextUrl = new URL(location, currentUrl).toString();
        const nextCheck = validatePublicHttpUrl(nextUrl);
        if (!nextCheck.ok) {
          return json({
            dataSource: 'Live API data',
            hops,
            finalStatus: res.status,
            finalUrl: currentUrl,
            totalDurationMs: Date.now() - totalStart,
            warning: `Stopped redirect trace: ${nextCheck.error}`,
          });
        }
        currentUrl = nextCheck.url;
      } else {
        break;
      }
    }

    const last = hops[hops.length - 1];
    return json({
      dataSource: 'Live API data',
      hops,
      redirectCount: Math.max(0, hops.length - 1),
      finalStatus: last?.status ?? null,
      finalUrl: last?.url ?? currentUrl,
      totalDurationMs: Date.now() - totalStart,
    });
  } catch {
    return json(
      {
        error: 'Unable to reach target URL (request blocked, timed out, or DNS failure). No simulated result was generated.',
        dataSource: 'Unavailable',
      },
      502
    );
  }
}

