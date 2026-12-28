/**
 * Pure-JS shared helpers for Cloudflare Pages Functions under functions/api/seo-suite/.
 * Zero fake metrics, zero external dependencies, strict SSRF & robots.txt enforcement.
 */

export const CRAWLER_USER_AGENT = 'ToolVerse-SEO-Crawler/1.0 (+https://toolverse.baby/seo)';

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function isBlockedSsrfHost(hostname) {
  const host = String(hostname || '').toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    host.startsWith('100.64.') ||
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

export function validatePublicUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'URL is required.' };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL exceeds 2048 characters.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Include https:// or http://.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Authenticated URLs are not permitted.' };
  }
  if (isBlockedSsrfHost(parsed.hostname)) {
    return { ok: false, error: 'Blocked by SSRF protection: private, localhost, or metadata host.' };
  }
  return { ok: true, url: parsed.toString(), parsed };
}

export function isAllowedByRobotsTxt(robotsTxt, pathname, userAgent = 'ToolVerse-SEO-Crawler') {
  if (!robotsTxt || !robotsTxt.trim()) return true;
  const lines = robotsTxt.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim());
  const uaLower = userAgent.toLowerCase();
  const specific = [];
  const wildcard = [];
  let target = null;

  for (const line of lines) {
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      const v = val.toLowerCase();
      target = v === uaLower || uaLower.includes(v) ? 'specific' : v === '*' ? 'wildcard' : 'other';
    } else if ((key === 'disallow' || key === 'allow') && (target === 'specific' || target === 'wildcard')) {
      if (val) (target === 'specific' ? specific : wildcard).push({ type: key, path: val });
    }
  }

  const rules = specific.length > 0 ? specific : wildcard;
  let bestLen = -1;
  let allowed = true;
  for (const rule of rules) {
    if (pathname.startsWith(rule.path) && rule.path.length > bestLen) {
      bestLen = rule.path.length;
      allowed = rule.type === 'allow';
    }
  }
  return allowed;
}

const isolateBuckets = new Map();
export function checkLocalRateLimit(ip, limit = 15, windowMs = 60_000) {
  const now = Date.now();
  const key = ip || 'unknown';
  const entry = isolateBuckets.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  isolateBuckets.set(key, entry);
  return { allowed: entry.count <= limit, remaining: Math.max(0, limit - entry.count) };
}

export function parseHtmlPageSignals(html, pageUrl, origin) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  const metaDescMatch =
    html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']description["']/i);
  const metaDescription = metaDescMatch ? metaDescMatch[1].trim() : '';

  const robotsMatch =
    html.match(/<meta[^>]*name=["']robots["'][^>]*content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']robots["']/i);
  const robotsVal = (robotsMatch ? robotsMatch[1] : '').toLowerCase();
  const isNoindex = robotsVal.includes('noindex');
  const isNofollow = robotsVal.includes('nofollow');

  const canonicalMatch =
    html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i) ||
    html.match(/<link[^>]*href=["']([^"']*)["'][^>]*rel=["']canonical["']/i);
  let canonicalUrl = null;
  if (canonicalMatch && canonicalMatch[1]) {
    try {
      canonicalUrl = new URL(canonicalMatch[1].trim(), pageUrl).toString();
    } catch {
      canonicalUrl = canonicalMatch[1].trim();
    }
  }

  const hasHreflang = /<link[^>]*rel=["']alternate["'][^>]*hreflang=/i.test(html);

  const headings = [];
  const h1List = [];
  const headingRe = /<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi;
  let hm;
  while ((hm = headingRe.exec(html)) !== null) {
    const tag = hm[1].toLowerCase();
    const text = hm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    headings.push({ tag, text });
    if (tag === 'h1' && text) h1List.push(text);
  }

  const internalLinks = [];
  const externalLinks = [];
  const linkRe = /<a[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm;
  while ((lm = linkRe.exec(html)) !== null) {
    const rawHref = lm[1].trim();
    if (/^(mailto:|tel:|javascript:)/i.test(rawHref)) continue;
    const anchor = lm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    try {
      const resolved = new URL(rawHref, pageUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
      if (resolved.origin === origin) {
        internalLinks.push({ href: resolved.toString().split('#')[0], anchor });
      } else {
        externalLinks.push({ href: resolved.toString(), anchor });
      }
    } catch {
      // ignore malformed href
    }
  }

  const images = [];
  const imgRe = /<img\b([^>]*)>/gi;
  let im;
  while ((im = imgRe.exec(html)) !== null) {
    const attrs = im[1];
    const srcM = attrs.match(/\bsrc=["']([^"']*)["']/i);
    const altM = attrs.match(/\balt=["']([^"']*)["']/i);
    if (srcM) images.push({ src: srcM[1], alt: altM ? altM[1].trim() : '' });
  }

  const schemaBlocks = [];
  const schemaRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let sm;
  while ((sm = schemaRe.exec(html)) !== null) {
    const raw = sm[1].trim();
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const types = list.map((o) => String(o?.['@type'] || 'Unknown'));
      schemaBlocks.push({ raw, validJson: true, types });
    } catch {
      schemaBlocks.push({ raw, validJson: false, types: [] });
    }
  }

  const textOnly = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = textOnly ? textOnly.split(/\s+/).filter(Boolean).length : 0;

  const isHttps = pageUrl.startsWith('https://');
  const hasMixedContent = isHttps && /(?:src|href)=["']http:\/\/[^"']+\.(?:js|css|png|jpg|jpeg|webp|svg|woff2?)/i.test(html);
  const hasInsecureForm = isHttps && /<form[^>]*action=["']http:\/\//i.test(html);

  return {
    title,
    metaDescription,
    h1List,
    headings,
    canonicalUrl,
    isNoindex,
    isNofollow,
    hasHreflang,
    internalLinks,
    externalLinks,
    images,
    schemaBlocks,
    wordCount,
    hasMixedContent,
    hasInsecureForm,
  };
}

