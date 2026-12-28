/**
 * Serve prerendered HTML shells from ASSETS first (Cloudflare Pages).
 * Prefer /path/index.html written by scripts/prerender.mjs; SPA fallback on known
 * app roots; real 404.html for unknown paths (avoid homepage soft-404).
 */
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const rawPath = url.pathname;

  // 0. Canonicalize www to apex domain and enforce HTTPS
  if (url.hostname.startsWith('www.')) {
    const apexHost = url.hostname.replace(/^www\./, '');
    return new Response(null, {
      status: 301,
      headers: {
        'Location': `https://${apexHost}${url.pathname}${url.search}`,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  }

  const proto = context.request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '');
  if (proto === 'http') {
    return new Response(null, {
      status: 301,
      headers: {
        'Location': `https://${url.hostname}${url.pathname}${url.search}`,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  }

  // 1. Strict 301 Permanent Redirect for trailing slashes (except root)
  // Fixes Google Search Console "Alternate page with proper canonical tag"
  if (rawPath.length > 1 && rawPath.endsWith('/')) {
    const clean = rawPath.replace(/\/+$/, '') || '/';
    return new Response(null, {
      status: 301,
      headers: {
        'Location': `${clean}${url.search}`,
        'Cache-Control': 'public, max-age=86400, must-revalidate',
      },
    });
  }

  // 2. Strict 301 Permanent Redirect for duplicate aliases
  // Fixes GSC "Page with redirect" & "Alternate page with proper canonical tag"
  const REDIRECT_MAP = {
    '/seo-dashboard': '/workspace',
    '/site-map': '/sitemap',
    '/seo-suite': '/seo',
    '/resume-builder': '/cv-maker',
    '/free-cv-maker': '/cv-maker',
    '/tools/cv-maker': '/cv-maker',
    '/tools/resume-builder': '/cv-maker',
    '/tools/free-cv-maker': '/cv-maker',
    '/tools/email-finder': '/tools/b2b-email-finder',
    '/tools/email-scraper': '/tools/b2b-email-finder',
    // Short trust-page aliases (users and reviewers type these)
    '/about': '/legal/about',
    '/about-us': '/legal/about',
    '/privacy': '/legal/privacy-policy',
    '/privacy-policy': '/legal/privacy-policy',
    '/contact': '/legal/contact',
    '/contact-us': '/legal/contact',
    '/terms': '/legal/terms-of-use',
    '/terms-of-use': '/legal/terms-of-use',
    '/terms-of-service': '/legal/terms-of-use',
    '/disclaimer': '/legal/disclaimer',
    '/cookie-policy': '/legal/cookie-policy',
  };

  if (REDIRECT_MAP[rawPath]) {
    return new Response(null, {
      status: 301,
      headers: {
        'Location': `${REDIRECT_MAP[rawPath]}${url.search}`,
        'Cache-Control': 'public, max-age=86400, must-revalidate',
      },
    });
  }

  if (rawPath.startsWith('/seo-dashboard/')) {
    const target = rawPath.replace(/^\/seo-dashboard/, '/workspace');
    return new Response(null, {
      status: 301,
      headers: {
        'Location': `${target}${url.search}`,
        'Cache-Control': 'public, max-age=86400, must-revalidate',
      },
    });
  }

  if (rawPath.startsWith('/site-map/')) {
    const target = rawPath.replace(/^\/site-map/, '/sitemap');
    return new Response(null, {
      status: 301,
      headers: {
        'Location': `${target}${url.search}`,
        'Cache-Control': 'public, max-age=86400, must-revalidate',
      },
    });
  }

  if (rawPath.startsWith('/seo-suite/')) {
    const target = rawPath.replace(/^\/seo-suite/, '/seo');
    return new Response(null, {
      status: 301,
      headers: {
        'Location': `${target}${url.search}`,
        'Cache-Control': 'public, max-age=86400, must-revalidate',
      },
    });
  }

  let pathname = rawPath;

  // SEO / text assets must stay static (also excluded in public/_routes.json).
  // Never HTML-fallback these even if _routes include accidentally matches.
  // API Pages Functions must also pass through (no HTML shell / SPA fallback).
  if (
    pathname === '/sitemap.xml' ||
    pathname === '/sitemap-tools.xml' ||
    pathname === '/sitemap-content.xml' ||
    pathname === '/sitemap-pages.xml' ||
    pathname.startsWith('/sitemaps/') ||
    pathname === '/jobs/feed.xml' ||
    pathname === '/robots.txt' ||
    pathname === '/llms.txt' ||
    pathname === '/ads.txt' ||
    pathname === '/404.html' ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/s/') ||
    /^\/jobs\/[^/]+\/[^/]+\/[^/]+$/.test(pathname)
  ) {
    return context.next();
  }

  // Real static assets (js/css/img/xml) — do not HTML-fallback
  if (/\.[a-zA-Z0-9]{1,8}$/.test(pathname) && !pathname.endsWith('.html')) {
    if (pathname.startsWith('/assets/')) {
      const res = await context.next();
      const headers = new Headers(res.headers);
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(res.body, { status: res.status, headers });
    }
    return context.next();
  }

  const candidates =
    pathname === '/' || pathname === ''
      ? ['/index.html']
      : [`${pathname}/index.html`, `${pathname}.html`];

  for (const assetPath of candidates) {
    try {
      const res = await context.env.ASSETS.fetch(new URL(assetPath, url.origin));
      if (res.ok) {
        const headers = new Headers(res.headers);
        headers.set('content-type', 'text/html; charset=utf-8');
        headers.set('x-toolverse-shell', assetPath);
        headers.set('cache-control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
        return new Response(res.body, { status: 200, headers });
      }
    } catch {
      // try next candidate
    }
  }

  // Known SPA app roots: hydrate via index.html (client shows NotFound / tool-missing UI).
  // Unknown first segments: real HTTP 404 (no homepage soft-404).
  if (isKnownSpaPath(pathname)) {
    try {
      const spa = await context.env.ASSETS.fetch(new URL('/index.html', url.origin));
      if (spa.ok) {
        const headers = new Headers(spa.headers);
        headers.set('content-type', 'text/html; charset=utf-8');
        headers.set('cache-control', 'public, max-age=0, must-revalidate');
        return new Response(spa.body, { status: 200, headers });
      }
    } catch {
      // fall through
    }
  }

  try {
    const notFound = await context.env.ASSETS.fetch(new URL('/404.html', url.origin));
    if (notFound.ok) {
      const headers = new Headers(notFound.headers);
      headers.set('content-type', 'text/html; charset=utf-8');
      headers.set('x-toolverse-shell', '/404.html');
      headers.set('cache-control', 'public, max-age=0, must-revalidate');
      return new Response(notFound.body, { status: 404, headers });
    }
  } catch {
    // fall through
  }

  const response = await context.next();
  if (response.status !== 404) return response;

  return new Response('Not Found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

/**
 * Determine whether a path that missed static ASSETS should fall back to SPA /index.html (HTTP 200)
 * or return HTTP 404 (/404.html).
 *
 * Strictly prerendered registries (tools, category, blog, legal, jobs, how-to, alternatives,
 * compare, collections, questions) have every valid child slug written to dist/<route>/index.html
 * at build time. If ASSETS missed on a child slug under those prefixes, the slug does not exist
 * and MUST return HTTP 404 to prevent Google Search Console Soft-404 errors.
 */
function isKnownSpaPath(pathname) {
  const parts = pathname.replace(/\/$/, '').split('/').filter(Boolean);
  if (parts.length === 0) return true;
  const root = parts[0];

  const strictlyPrerenderedChildPrefixes = new Set([
    'tools',
    'category',
    'blog',
    'legal',
    'how-to',
    'alternatives',
    'compare',
    'collections',
    'questions',
  ]);

  if (strictlyPrerenderedChildPrefixes.has(root) && parts.length >= 2) {
    return false;
  }

  const known = new Set([
    'tools',
    'category',
    'blog',
    'legal',
    'jobs',
    'companies',
    'locations',
    'how-to',
    'products',
    'leaderboard',
    'alternatives',
    'compare',
    'questions',
    'collections',
    'submit',
    'badges',
    'claim',
    'business',
    'business-qr',
    'b',
    'travel',
    'startups',
    'submit-startup',
    'guest-posts',
    'publishers',
    'become-a-publisher',
    'seo',
    'seo-tools',
    'workspace',
    'cv-maker',
    'phones',
    'payment-methods',
    'pricing',
    'study',
    'immigration',
    'cars',
    'us',
    'uk',
    'ca',
    'au',
    'passport-photos',
    'news',
    'sitemap',
    'dashboard',
    'admin',
    'scratch',
    '404',
  ]);
  return known.has(root);
}
