import { isJobExpired, renderJobDetailEdgeHtml } from '../../../../lib/job-board/core.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

/**
 * GET /jobs/{country}/{city}/{slug}-{id}
 * Dynamic Edge SSR for active job pages:
 * - Active published job -> HTTP 200 with full HTML, unique meta, canonical, OG/Twitter, BreadcrumbList & JobPosting JSON-LD
 * - Expired job -> HTTP 410 Gone (zero JobPosting schema)
 * - Draft / deleted / unknown -> HTTP 404
 */
export async function onRequestGet(context) {
  const { params, env } = context;
  const db = getDb(env);
  if (!db) {
    return new Response('Job board database is not configured.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const slugId = String(params?.slugId || '').trim();
  // Extract ID from trailing segment after last '-' (UUIDs have 4 hyphens -> match full UUID or trailing id)
  const uuidMatch = slugId.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  const jobId = uuidMatch ? uuidMatch[1] : slugId.split('-').pop();

  const job = await db
    .prepare(
      `SELECT
         j.*, c.name AS company_name, c.slug AS company_slug, c.logo_url AS company_logo,
         c.website AS company_website, c.description AS company_description,
         co.name AS country_name, co.slug AS country_slug, co.iso2 AS country_iso2,
         pr.name AS province_name, pr.slug AS province_slug,
         ci.name AS city_name, ci.slug AS city_slug,
         jt.name AS job_type_name, jt.slug AS job_type_slug
       FROM jobs j
       JOIN companies c ON c.id = j.company_id
       JOIN countries co ON co.id = j.country_id
       LEFT JOIN provinces pr ON pr.id = j.province_id
       JOIN cities ci ON ci.id = j.city_id
       JOIN job_types jt ON jt.id = j.job_type_id
       WHERE j.id = ? OR j.id = ? OR j.slug = ?
       LIMIT 1`
    )
    .bind(jobId, slugId, slugId)
    .first();

  if (!job || job.status === 'draft' || job.status === 'pending_review' || job.status === 'deleted') {
    return new Response(
      '<!doctype html><html><head><title>Job Not Found | ToolVerse Jobs</title><meta name="robots" content="noindex" /></head><body><h1>404 — Job Not Found</h1><p><a href="/jobs">Browse active jobs</a></p></body></html>',
      { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  }

  if (isJobExpired(job)) {
    return new Response(
      `<!doctype html><html><head><title>Job Expired | ToolVerse Jobs</title><meta name="robots" content="noindex" /></head><body><h1>410 — This Job Listing Has Expired</h1><p>${job.title} is no longer accepting applications. <a href="/jobs">Explore active jobs on ToolVerse</a>.</p></body></html>`,
      { status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }
    );
  }

  const similarRes = await db
    .prepare(
      `SELECT j.id, j.title, j.slug, co.slug AS country_slug, ci.slug AS city_slug, ci.name AS city_name
       FROM jobs j
       JOIN countries co ON co.id = j.country_id
       JOIN cities ci ON ci.id = j.city_id
       WHERE j.status = 'published' AND j.category_id = ? AND j.id != ?
       ORDER BY j.date_posted DESC
       LIMIT 5`
    )
    .bind(job.category_id, job.id)
    .all();

  const company = {
    name: job.company_name,
    slug: job.company_slug,
    logo_url: job.company_logo,
    website: job.company_website,
    description: job.company_description,
  };

  const html = renderJobDetailEdgeHtml(job, company, similarRes.results || []);
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
    },
  });
}

