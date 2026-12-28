import { checkLocalRateLimit, jsonResponse } from '../../../lib/seo-suite/cfHelpers.js';
import { buildJobPostingJsonLd, isJobExpired } from '../../../lib/job-board/core.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

/**
 * GET /api/jobs/:id
 * Returns active job detail + company + similar jobs + JobPosting JSON-LD.
 * Draft/deleted -> 404. Expired -> 410 Gone (never emits JobPosting schema).
 */
export async function onRequestGet(context) {
  const { params, env } = context;
  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  const id = String(params?.id || '').trim();
  if (!id) return jsonResponse({ ok: false, error: 'Job ID required.' }, 400);

  const job = await db
    .prepare(
      `SELECT
         j.id, j.title, j.slug, j.company_id, j.category_id, j.job_type_id, j.experience_level_id,
         j.country_id, j.province_id, j.city_id, j.address, j.postal_code, j.is_remote, j.is_hybrid,
         j.description_html, j.responsibilities_html, j.requirements_html, j.benefits_html,
         j.skills, j.education_requirements, j.experience_requirements,
         j.salary_min, j.salary_max, j.salary_currency, j.salary_period, j.is_salary_visible,
         j.vacancies, j.application_method, j.apply_url, j.apply_email,
         j.date_posted, j.valid_through, j.status, j.is_featured, j.is_urgent,
         j.views_count, j.apply_clicks, j.seo_title, j.seo_description, j.canonical_url, j.updated_at,
         c.name AS company_name, c.slug AS company_slug, c.logo_url AS company_logo, c.website AS company_website,
         c.description AS company_description, c.industry AS company_industry,
         co.name AS country_name, co.slug AS country_slug, co.iso2 AS country_iso2,
         pr.name AS province_name, pr.slug AS province_slug,
         ci.name AS city_name, ci.slug AS city_slug,
         cat.name AS category_name, cat.slug AS category_slug,
         jt.name AS job_type_name, jt.slug AS job_type_slug,
         el.name AS experience_level_name, el.slug AS experience_level_slug
       FROM jobs j
       JOIN companies c ON c.id = j.company_id
       JOIN countries co ON co.id = j.country_id
       LEFT JOIN provinces pr ON pr.id = j.province_id
       JOIN cities ci ON ci.id = j.city_id
       JOIN job_categories cat ON cat.id = j.category_id
       JOIN job_types jt ON jt.id = j.job_type_id
       JOIN experience_levels el ON el.id = j.experience_level_id
       WHERE j.id = ?`
    )
    .bind(id)
    .first();

  if (!job || job.status === 'draft' || job.status === 'pending_review' || job.status === 'deleted') {
    return jsonResponse({ ok: false, error: 'Job not found.' }, 404);
  }

  if (isJobExpired(job)) {
    return jsonResponse(
      { ok: false, expired: true, error: 'This job listing has expired and is no longer accepting applications.' },
      410
    );
  }

  // Increment view count asynchronously
  await db.prepare(`UPDATE jobs SET views_count = views_count + 1 WHERE id = ?`).bind(id).run().catch(() => {});

  const similarRes = await db
    .prepare(
      `SELECT j.id, j.title, j.slug, co.slug AS country_slug, ci.slug AS city_slug, ci.name AS city_name, c.name AS company_name
       FROM jobs j
       JOIN companies c ON c.id = j.company_id
       JOIN countries co ON co.id = j.country_id
       JOIN cities ci ON ci.id = j.city_id
       WHERE j.status = 'published' AND j.category_id = ? AND j.id != ?
       ORDER BY j.date_posted DESC
       LIMIT 5`
    )
    .bind(job.category_id, id)
    .all();

  const company = {
    id: job.company_id,
    name: job.company_name,
    slug: job.company_slug,
    logo_url: job.company_logo,
    website: job.company_website,
    description: job.company_description,
    industry: job.company_industry,
  };

  return jsonResponse({
    ok: true,
    job,
    company,
    similarJobs: similarRes.results || [],
    schema: buildJobPostingJsonLd(job, company),
  });
}

/**
 * POST /api/jobs/:id
 * Actions: apply_click | apply | report (rate-limited).
 */
export async function onRequestPost(context) {
  const { request, params, env } = context;
  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkLocalRateLimit(`job-act:${ip}`, 20, 60_000).allowed) {
    return jsonResponse({ ok: false, error: 'Too many requests. Please try again in a minute.' }, 429);
  }

  const id = String(params?.id || '').trim();
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400);
  }

  const job = await db.prepare(`SELECT id, status, valid_through, application_method, first_application_at FROM jobs WHERE id = ?`).bind(id).first();
  if (!job || job.status !== 'published' || isJobExpired(job)) {
    return jsonResponse({ ok: false, error: 'Job is unavailable or expired.' }, 410);
  }

  if (body?.action === 'apply_click') {
    await db
      .prepare(
        `UPDATE jobs
         SET apply_clicks = apply_clicks + 1,
             first_application_at = COALESCE(first_application_at, datetime('now'))
         WHERE id = ?`
      )
      .bind(id)
      .run();
    await db
      .prepare(`INSERT INTO job_analytics_events (id, event_type, job_id) VALUES (?, ?, ?)`)
      .bind(crypto.randomUUID(), job.application_method === 'external' ? 'external_apply' : 'apply_click', id)
      .run()
      .catch(() => {});
    return jsonResponse({ ok: true, tracked: true });
  }

  if (body?.action === 'apply') {
    const name = String(body?.applicant_name || '').trim();
    const email = String(body?.applicant_email || '').trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ ok: false, error: 'Valid name and email are required.' }, 400);
    }
    await db
      .prepare(
        `INSERT INTO job_applications (id, job_id, applicant_name, applicant_email, resume_url, cover_note)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(crypto.randomUUID(), id, name.slice(0, 120), email.slice(0, 160), String(body?.resume_url || '').slice(0, 500), String(body?.cover_note || '').slice(0, 2000))
      .run();
    await db
      .prepare(
        `UPDATE jobs SET apply_clicks = apply_clicks + 1, first_application_at = COALESCE(first_application_at, datetime('now')) WHERE id = ?`
      )
      .bind(id)
      .run();
    return jsonResponse({ ok: true, applied: true }, 201);
  }

  if (body?.action === 'report') {
    const reason = String(body?.reason || '').trim().slice(0, 120);
    if (!reason) return jsonResponse({ ok: false, error: 'Report reason is required.' }, 400);
    await db
      .prepare(`INSERT INTO job_reports (id, job_id, reason, details, ip_address) VALUES (?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), id, reason, String(body?.details || '').slice(0, 1000), ip)
      .run();
    return jsonResponse({ ok: true, reported: true }, 201);
  }

  return jsonResponse({ ok: false, error: 'Unsupported action.' }, 400);
}

