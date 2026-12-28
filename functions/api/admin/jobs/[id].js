import { jsonResponse } from '../../../../lib/seo-suite/cfHelpers.js';
import {
  buildJobCanonicalUrl,
  hasStaffPermission,
  sanitizeJobHtml,
  slugify,
  validateJobPayload,
} from '../../../../lib/job-board/core.js';
import { notifyGoogleIndexingApi, notifyIndexNow } from '../../../../lib/job-board/indexing.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

function authenticateStaff(request, env) {
  const cfEmail = request.headers.get('Cf-Access-Authenticated-User-Email');
  if (cfEmail) return { ok: true, userId: cfEmail, email: cfEmail, role: (request.headers.get('X-Staff-Role') || 'admin').toLowerCase() };
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (env?.JOB_ADMIN_TOKEN && token && token === env.JOB_ADMIN_TOKEN) {
    const email = request.headers.get('X-Staff-Email') || 'staff@toolverse.baby';
    return { ok: true, userId: email, email, role: (request.headers.get('X-Staff-Role') || 'admin').toLowerCase() };
  }
  return { ok: false };
}

/**
 * GET /api/admin/jobs/:id — Fetch a single job (any status) for editing or previewing.
 */
export async function onRequestGet(context) {
  const { request, params, env } = context;
  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
  if (!hasStaffPermission(staff.role, 'view')) return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  const id = String(params?.id || '').trim();
  const job = await db
    .prepare(
      `SELECT j.*, c.name AS company_name, c.slug AS company_slug, c.logo_url AS company_logo, c.website AS company_website,
              co.name AS country_name, co.slug AS country_slug, co.iso2 AS country_iso2,
              pr.name AS province_name, pr.slug AS province_slug,
              ci.name AS city_name, ci.slug AS city_slug,
              jt.name AS job_type_name, jt.slug AS job_type_slug
       FROM jobs j
       LEFT JOIN companies c ON c.id = j.company_id
       LEFT JOIN countries co ON co.id = j.country_id
       LEFT JOIN provinces pr ON pr.id = j.province_id
       LEFT JOIN cities ci ON ci.id = j.city_id
       LEFT JOIN job_types jt ON jt.id = j.job_type_id
       WHERE j.id = ?`
    )
    .bind(id)
    .first();

  if (!job) return jsonResponse({ ok: false, error: 'Job not found.' }, 404);
  return jsonResponse({ ok: true, job });
}

/**
 * PUT /api/admin/jobs/:id — Update an existing job (admin or editor only).
 */
export async function onRequestPut(context) {
  const { request, params, env } = context;
  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
  if (!hasStaffPermission(staff.role, 'update')) return jsonResponse({ ok: false, error: 'Viewer role cannot edit jobs.' }, 403);

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  const id = String(params?.id || '').trim();
  const existingJob = await db.prepare(`SELECT * FROM jobs WHERE id = ?`).bind(id).first();
  if (!existingJob) return jsonResponse({ ok: false, error: 'Job not found.' }, 404);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400);
  }

  const allJobs = (await db.prepare(`SELECT id, title, company_id, city_id, description_html, status, date_posted FROM jobs WHERE status != 'deleted'`).all()).results || [];
  const check = validateJobPayload(body, allJobs, { isNew: false, ignoreId: id });
  if (!check.ok) return jsonResponse({ ok: false, errors: check.errors, warnings: check.warnings }, 400);

  const nextStatus = body?.status || existingJob.status;
  if (nextStatus === 'published' && !hasStaffPermission(staff.role, 'publish')) {
    return jsonResponse({ ok: false, error: 'Not permitted to publish jobs.' }, 403);
  }

  const nextSlug = body?.slug ? slugify(body.slug) : existingJob.slug;
  const canonical = buildJobCanonicalUrl({
    id,
    slug: nextSlug,
    country_slug: body.country_slug || body.country_id,
    city_slug: body.city_slug || body.city_id,
  });

  await db
    .prepare(
      `UPDATE jobs SET
        title = ?, slug = ?, company_id = ?, category_id = ?, job_type_id = ?, experience_level_id = ?,
        country_id = ?, province_id = ?, city_id = ?, address = ?, postal_code = ?,
        is_remote = ?, is_hybrid = ?, description_html = ?, responsibilities_html = ?,
        requirements_html = ?, benefits_html = ?, skills = ?, education_requirements = ?,
        experience_requirements = ?, salary_min = ?, salary_max = ?, salary_currency = ?,
        salary_period = ?, is_salary_visible = ?, vacancies = ?, application_method = ?,
        apply_url = ?, apply_email = ?, contact_email = ?, valid_through = ?, status = ?,
        is_featured = ?, is_urgent = ?, seo_title = ?, seo_description = ?, canonical_url = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(
      body.title.trim(),
      nextSlug,
      body.company_id,
      body.category_id || existingJob.category_id,
      body.job_type_id || existingJob.job_type_id,
      body.experience_level_id || existingJob.experience_level_id,
      body.country_id,
      body.province_id || null,
      body.city_id,
      body.address || null,
      body.postal_code || null,
      body.is_remote ? 1 : 0,
      body.is_hybrid ? 1 : 0,
      sanitizeJobHtml(body.description_html),
      sanitizeJobHtml(body.responsibilities_html || ''),
      sanitizeJobHtml(body.requirements_html || ''),
      sanitizeJobHtml(body.benefits_html || ''),
      body.skills || '',
      body.education_requirements || null,
      body.experience_requirements || null,
      body.salary_min ?? null,
      body.salary_max ?? null,
      body.salary_currency || null,
      body.salary_period || null,
      body.is_salary_visible ? 1 : 0,
      Number(body.vacancies) || 1,
      body.application_method,
      body.apply_url || null,
      body.apply_email || null,
      body.contact_email || null,
      body.valid_through || null,
      nextStatus,
      body.is_featured ? 1 : 0,
      body.is_urgent ? 1 : 0,
      body.seo_title || null,
      body.seo_description || null,
      canonical,
      id
    )
    .run();

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  await db
    .prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, 'update', 'job', ?, ?, ?)`)
    .bind(crypto.randomUUID(), staff.userId, id, JSON.stringify({ title: body.title, status: nextStatus }), ip)
    .run()
    .catch(() => {});

  let indexing = null;
  if (nextStatus === 'published') {
    const [idxNow, gIdx] = await Promise.allSettled([
      notifyIndexNow([canonical], env),
      notifyGoogleIndexingApi(canonical, 'URL_UPDATED', env),
    ]);
    indexing = { indexNow: idxNow.status === 'fulfilled' ? idxNow.value : null, google: gIdx.status === 'fulfilled' ? gIdx.value : null };
  }

  return jsonResponse({
    ok: true,
    id,
    slug: nextSlug,
    status: nextStatus,
    canonical_url: canonical,
    sitemapStatus: nextStatus === 'published' ? 'Included in /sitemaps/jobs-1.xml' : 'Excluded (not published)',
    indexingStatus: indexing,
    warnings: check.warnings,
  });
}

