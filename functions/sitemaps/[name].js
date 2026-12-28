import { SITE_ORIGIN, buildJobCanonicalUrl } from '../../lib/job-board/core.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

function xmlEscape(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildUrlSetXml(entries) {
  const body = entries
    .map(
      (e) =>
        `  <url><loc>${xmlEscape(e.loc)}</loc>${e.lastmod ? `<lastmod>${xmlEscape(e.lastmod)}</lastmod>` : ''}</url>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`;
}

/**
 * GET /sitemaps/{name}
 * Supports:
 * - jobs-1.xml, jobs-2.xml, ... (active non-expired jobs only, max 50,000 URLs/file)
 * - companies.xml (companies with >= 1 active job)
 * - categories.xml (categories with >= 1 active job)
 * - locations.xml (cities with >= 1 active job; zero thin empty locations)
 */
export async function onRequestGet(context) {
  const { params, env } = context;
  const name = String(params?.name || '').toLowerCase();
  const db = getDb(env);

  if (!db) {
    return new Response(buildUrlSetXml([]), {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  }

  const jobsPageMatch = name.match(/^jobs-(\d+)\.xml$/);
  if (jobsPageMatch) {
    const pageNum = Math.max(1, Number(jobsPageMatch[1]));
    const limit = 50000;
    const offset = (pageNum - 1) * limit;
    const res = await db
      .prepare(
        `SELECT j.id, j.slug, j.canonical_url, j.updated_at, co.slug AS country_slug, ci.slug AS city_slug
         FROM jobs j
         JOIN countries co ON co.id = j.country_id
         JOIN cities ci ON ci.id = j.city_id
         WHERE j.status = 'published'
           AND (j.valid_through IS NULL OR datetime(j.valid_through) >= datetime('now'))
         ORDER BY j.updated_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(limit, offset)
      .all();

    const entries = (res.results || []).map((j) => ({
      loc: j.canonical_url || buildJobCanonicalUrl(j),
      lastmod: (j.updated_at || '').slice(0, 10),
    }));
    return new Response(buildUrlSetXml(entries), {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  }

  if (name === 'companies.xml') {
    const res = await db
      .prepare(
        `SELECT DISTINCT c.slug, c.updated_at
         FROM companies c
         JOIN jobs j ON j.company_id = c.id
         WHERE j.status = 'published' AND (j.valid_through IS NULL OR datetime(j.valid_through) >= datetime('now'))`
      )
      .all();
    const entries = (res.results || []).map((c) => ({
      loc: `${SITE_ORIGIN}/companies/${c.slug}`,
      lastmod: (c.updated_at || '').slice(0, 10),
    }));
    return new Response(buildUrlSetXml(entries), {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  }

  if (name === 'categories.xml') {
    const res = await db
      .prepare(
        `SELECT DISTINCT cat.slug, MAX(j.updated_at) AS lastmod
         FROM job_categories cat
         JOIN jobs j ON j.category_id = cat.id
         WHERE j.status = 'published' AND (j.valid_through IS NULL OR datetime(j.valid_through) >= datetime('now'))
         GROUP BY cat.slug`
      )
      .all();
    const entries = (res.results || []).map((c) => ({
      loc: `${SITE_ORIGIN}/jobs/category/${c.slug}`,
      lastmod: (c.lastmod || '').slice(0, 10),
    }));
    return new Response(buildUrlSetXml(entries), {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  }

  if (name === 'locations.xml') {
    const res = await db
      .prepare(
        `SELECT DISTINCT co.slug AS country_slug, ci.slug AS city_slug, MAX(j.updated_at) AS lastmod
         FROM jobs j
         JOIN countries co ON co.id = j.country_id
         JOIN cities ci ON ci.id = j.city_id
         WHERE j.status = 'published' AND (j.valid_through IS NULL OR datetime(j.valid_through) >= datetime('now'))
         GROUP BY co.slug, ci.slug`
      )
      .all();
    const entries = (res.results || []).map((loc) => ({
      loc: `${SITE_ORIGIN}/jobs/${loc.country_slug}/${loc.city_slug}`,
      lastmod: (loc.lastmod || '').slice(0, 10),
    }));
    return new Response(buildUrlSetXml(entries), {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  }

  return new Response('Sitemap not found', { status: 404 });
}

