import { checkLocalRateLimit, jsonResponse } from '../../../lib/seo-suite/cfHelpers.js';
import {
  buildJobCanonicalUrl,
  buildUniqueJobSlug,
  hasStaffPermission,
  parseAndValidateJobCsv,
  sanitizeJobHtml,
  slugify,
  validateJobPayload,
  validateLogoUpload,
} from '../../../lib/job-board/core.js';
import { notifyGoogleIndexingApi, notifyIndexNow } from '../../../lib/job-board/indexing.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

/**
 * Authenticates staff via Cloudflare Access JWT email header or Bearer JOB_ADMIN_TOKEN.
 */
function authenticateStaff(request, env) {
  const cfEmail = request.headers.get('Cf-Access-Authenticated-User-Email');
  if (cfEmail) {
    const role = (request.headers.get('X-Staff-Role') || 'admin').toLowerCase();
    return { ok: true, userId: cfEmail, email: cfEmail, role };
  }
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (env?.JOB_ADMIN_TOKEN && token && token === env.JOB_ADMIN_TOKEN) {
    const role = (request.headers.get('X-Staff-Role') || 'admin').toLowerCase();
    const email = request.headers.get('X-Staff-Email') || 'staff@toolverse.baby';
    return { ok: true, userId: email, email, role };
  }
  return { ok: false };
}

async function logAudit(db, { userId, action, entityType, entityId, details, ip }) {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(crypto.randomUUID(), userId, action, entityType, entityId, JSON.stringify(details || {}), ip || 'unknown')
    .run()
    .catch(() => {});
}

/**
 * GET /api/admin/jobs
 * Staff dashboard stats, job management list, companies, and recent audit logs.
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized staff access.' }, 401);
  if (!hasStaffPermission(staff.role, 'view')) return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  const [stats, jobsRes, companiesRes, logsRes] = await Promise.all([
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS active_jobs,
           SUM(CASE WHEN status = 'published' AND valid_through IS NOT NULL AND datetime(valid_through) <= datetime('now', '+7 days') THEN 1 ELSE 0 END) AS expiring_7d,
           SUM(CASE WHEN status = 'pending_review' THEN 1 ELSE 0 END) AS pending_review,
           SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft_jobs,
           COALESCE(SUM(apply_clicks), 0) AS total_clicks
         FROM jobs WHERE status != 'deleted'`
      )
      .first(),
    db
      .prepare(
        `SELECT j.*, c.name AS company_name, ci.name AS city_name, co.name AS country_name, co.slug AS country_slug, ci.slug AS city_slug
         FROM jobs j
         LEFT JOIN companies c ON c.id = j.company_id
         LEFT JOIN cities ci ON ci.id = j.city_id
         LEFT JOIN countries co ON co.id = j.country_id
         WHERE j.status != 'deleted'
         ORDER BY j.updated_at DESC
         LIMIT 100`
      )
      .all(),
    db.prepare(`SELECT id, name, slug, logo_url, industry, website FROM companies ORDER BY name ASC LIMIT 200`).all(),
    db.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 25`).all(),
  ]);

  return jsonResponse({
    ok: true,
    staff: { email: staff.email, role: staff.role },
    dashboard: {
      activeJobs: Number(stats?.active_jobs) || 0,
      expiringIn7Days: Number(stats?.expiring_7d) || 0,
      pendingReview: Number(stats?.pending_review) || 0,
      draftJobs: Number(stats?.draft_jobs) || 0,
      totalClicks: Number(stats?.total_clicks) || 0,
    },
    jobs: jobsRes.results || [],
    companies: companiesRes.results || [],
    recentActivity: logsRes.results || [],
  });
}

/**
 * POST /api/admin/jobs
 * Handles create, update, publish, expire, delete, bulk, create_company, import_csv, and upload_logo.
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkLocalRateLimit(`admin:${ip}`, 30, 60_000).allowed) {
    return jsonResponse({ ok: false, error: 'Rate limit exceeded.' }, 429);
  }

  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized staff access.' }, 401);

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  const action = String(body?.action || 'create');

  // 1. Company logo upload to Cloudflare R2 (verifies real magic bytes, <=2MB, rejects SVG)
  if (action === 'upload_logo') {
    if (!hasStaffPermission(staff.role, 'upload_logo')) return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);
    const b64 = String(body?.base64 || '');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

    const check = validateLogoUpload({ mimeType: body?.mimeType, bytes, filename: body?.filename });
    if (!check.ok) return jsonResponse({ ok: false, error: check.error }, 400);

    const key = `company-logos/${crypto.randomUUID()}.${check.ext}`;
    if (env?.JOB_LOGOS_R2 && typeof env.JOB_LOGOS_R2.put === 'function') {
      await env.JOB_LOGOS_R2.put(key, bytes, { httpMetadata: { contentType: body.mimeType } });
    }
    return jsonResponse({ ok: true, key, logo_url: `/cdn-logos/${key}`, logo_alt: String(body?.alt || 'Company logo').slice(0, 140) }, 201);
  }

  // 2. Create Company
  if (action === 'create_company') {
    if (!hasStaffPermission(staff.role, 'create')) return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);
    const name = String(body?.name || '').trim();
    if (!name) return jsonResponse({ ok: false, error: 'Company name is required.' }, 400);
    const id = crypto.randomUUID();
    const slug = `${slugify(name)}-${id.slice(0, 6)}`;
    await db
      .prepare(
        `INSERT INTO companies (id, name, slug, logo_url, logo_alt, website, description, industry, company_size, country_id, city_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        name,
        slug,
        body?.logo_url || null,
        body?.logo_alt || `${name} logo`,
        body?.website || null,
        body?.description || null,
        body?.industry || null,
        body?.company_size || null,
        body?.country_id || null,
        body?.city_id || null
      )
      .run();
    await logAudit(db, { userId: staff.userId, action: 'create', entityType: 'company', entityId: id, details: { name }, ip });
    return jsonResponse({ ok: true, company: { id, name, slug } }, 201);
  }

  // 3. CSV Bulk Import
  if (action === 'import_csv') {
    if (!hasStaffPermission(staff.role, 'import')) return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);
    const existing = (await db.prepare(`SELECT id, title, company_id, city_id, description_html, status, slug FROM jobs WHERE status != 'deleted'`).all()).results || [];
    const parsed = parseAndValidateJobCsv(body?.csvText || '', existing);
    let successRows = 0;

    for (const row of parsed.validRows) {
      const id = crypto.randomUUID();
      const slug = buildUniqueJobSlug(row.title, row.company_id, existing.map((e) => e.slug));
      const status = row.status === 'published' && hasStaffPermission(staff.role, 'publish') ? 'published' : 'draft';
      await db
        .prepare(
          `INSERT INTO jobs (
            id, external_id, title, slug, company_id, category_id, job_type_id, experience_level_id,
            country_id, province_id, city_id, is_remote, is_hybrid,
            description_html, responsibilities_html, requirements_html, benefits_html, skills,
            salary_min, salary_max, salary_currency, salary_period, is_salary_visible,
            application_method, apply_url, apply_email, date_posted, valid_through, status, created_by, published_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?)`
        )
        .bind(
          id, row.external_id, row.title, slug, row.company_id, row.category_id, row.job_type_id, row.experience_level_id,
          row.country_id, row.province_id, row.city_id, row.is_remote, row.is_hybrid,
          row.description_html, row.responsibilities_html, row.requirements_html, row.benefits_html, row.skills,
          row.salary_min, row.salary_max, row.salary_currency, row.salary_period, row.is_salary_visible,
          row.application_method, row.apply_url, row.apply_email, row.valid_through, status, staff.userId,
          status === 'published' ? new Date().toISOString() : null
        )
        .run();
      successRows += 1;
    }

    const batchId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO job_import_batches (id, filename, total_rows, success_rows, failed_rows, error_report, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(batchId, String(body?.filename || 'upload.csv'), parsed.totalRows, successRows, parsed.errors.length, JSON.stringify(parsed.errors), staff.userId)
      .run();

    await logAudit(db, { userId: staff.userId, action: 'import', entityType: 'batch', entityId: batchId, details: { totalRows: parsed.totalRows, successRows, failedRows: parsed.errors.length }, ip });

    return jsonResponse({ ok: true, batchId, totalRows: parsed.totalRows, successRows, failedRows: parsed.errors.length, errors: parsed.errors }, 201);
  }

  // 4. Publish / Expire / Delete single job (Admin only for publish/delete)
  if (action === 'publish' || action === 'expire' || action === 'delete') {
    if (!hasStaffPermission(staff.role, action)) {
      return jsonResponse({ ok: false, error: `Role "${staff.role}" is not permitted to ${action} jobs.` }, 403);
    }
    const id = String(body?.id || '').trim();
    if (!id) return jsonResponse({ ok: false, error: 'Job id required.' }, 400);

    const existingJob = await db
      .prepare(
        `SELECT j.*, co.slug AS country_slug, ci.slug AS city_slug
         FROM jobs j
         LEFT JOIN countries co ON co.id = j.country_id
         LEFT JOIN cities ci ON ci.id = j.city_id
         WHERE j.id = ?`
      )
      .bind(id)
      .first();
    if (!existingJob) return jsonResponse({ ok: false, error: 'Job not found.' }, 404);

    const canonical = existingJob.canonical_url || buildJobCanonicalUrl(existingJob);
    const nowIso = new Date().toISOString();

    if (action === 'publish') {
      await db
        .prepare(`UPDATE jobs SET status = 'published', date_posted = COALESCE(date_posted, ?), published_at = ?, canonical_url = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(nowIso, nowIso, canonical, id)
        .run();
      await Promise.allSettled([
        notifyIndexNow([canonical], env),
        notifyGoogleIndexingApi(canonical, 'URL_UPDATED', env),
      ]);
    } else if (action === 'expire') {
      await db
        .prepare(`UPDATE jobs SET status = 'expired', expired_at = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(nowIso, id)
        .run();
      await Promise.allSettled([
        notifyIndexNow([canonical], env),
        notifyGoogleIndexingApi(canonical, 'URL_DELETED', env),
      ]);
    } else if (action === 'delete') {
      await db.prepare(`UPDATE jobs SET status = 'deleted', updated_at = datetime('now') WHERE id = ?`).bind(id).run();
    }

    await logAudit(db, { userId: staff.userId, action, entityType: 'job', entityId: id, details: { canonical }, ip });
    return jsonResponse({ ok: true, id, action, canonical });
  }

  // 5. Create Job (default)
  if (!hasStaffPermission(staff.role, 'create')) {
    return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);
  }
  const existing = (await db.prepare(`SELECT id, title, company_id, city_id, description_html, status, slug FROM jobs WHERE status != 'deleted'`).all()).results || [];
  const validation = validateJobPayload(body, existing, { isNew: true });
  if (!validation.ok) {
    return jsonResponse({ ok: false, errors: validation.errors, warnings: validation.warnings }, 400);
  }

  const targetStatus =
    body?.status === 'published'
      ? hasStaffPermission(staff.role, 'publish')
        ? 'published'
        : 'pending_review'
      : body?.status || 'draft';

  const id = crypto.randomUUID();
  const slug = buildUniqueJobSlug(body.title, body.company_name || body.company_id, existing.map((e) => e.slug));
  const nowIso = new Date().toISOString();
  const canonical = buildJobCanonicalUrl({
    id,
    slug,
    country_slug: body.country_slug || body.country_id,
    city_slug: body.city_slug || body.city_id,
  });

  await db
    .prepare(
      `INSERT INTO jobs (
        id, title, slug, company_id, category_id, job_type_id, experience_level_id,
        country_id, province_id, city_id, address, postal_code, is_remote, is_hybrid,
        description_html, responsibilities_html, requirements_html, benefits_html,
        skills, education_requirements, experience_requirements,
        salary_min, salary_max, salary_currency, salary_period, is_salary_visible,
        vacancies, application_method, apply_url, apply_email, contact_email,
        date_posted, valid_through, status, is_featured, is_urgent,
        seo_title, seo_description, canonical_url, created_by, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      body.title.trim(),
      slug,
      body.company_id,
      body.category_id || 'cat-eng',
      body.job_type_id || 'jt-ft',
      body.experience_level_id || 'exp-mid',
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
      targetStatus === 'published' ? nowIso : null,
      body.valid_through || null,
      targetStatus,
      body.is_featured ? 1 : 0,
      body.is_urgent ? 1 : 0,
      body.seo_title || null,
      body.seo_description || null,
      canonical,
      staff.userId,
      targetStatus === 'published' ? nowIso : null
    )
    .run();

  await logAudit(db, { userId: staff.userId, action: 'create', entityType: 'job', entityId: id, details: { title: body.title, status: targetStatus }, ip });

  let indexingStatus = null;
  if (targetStatus === 'published') {
    const [idxNow, gIdx] = await Promise.allSettled([
      notifyIndexNow([canonical], env),
      notifyGoogleIndexingApi(canonical, 'URL_UPDATED', env),
    ]);
    indexingStatus = {
      indexNow: idxNow.status === 'fulfilled' ? idxNow.value : { ok: false },
      googleIndexing: gIdx.status === 'fulfilled' ? gIdx.value : { ok: false },
    };
  }

  return jsonResponse(
    {
      ok: true,
      id,
      slug,
      status: targetStatus,
      canonical_url: canonical,
      sitemapStatus: targetStatus === 'published' ? 'Live in /sitemaps/jobs-1.xml' : 'Not in sitemap (draft)',
      indexingStatus,
      warnings: validation.warnings,
    },
    201
  );
}

