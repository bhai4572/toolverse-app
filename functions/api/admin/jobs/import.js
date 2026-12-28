import { checkLocalRateLimit, jsonResponse } from '../../../../lib/seo-suite/cfHelpers.js';
import {
  buildJobCanonicalUrl,
  buildUniqueJobSlug,
  hasStaffPermission,
  parseAndValidateJobCsv,
} from '../../../../lib/job-board/core.js';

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
 * POST /api/admin/jobs/import
 * Rate-limited staff bulk CSV validation & batched import (<=5MB, <=1,000 rows).
 * Rejects invalid rows; imports ONLY valid rows; persists error report in job_import_batches.
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkLocalRateLimit(`csv-import:${ip}`, 5, 60_000).allowed) {
    return jsonResponse({ ok: false, error: 'CSV import rate limit exceeded. Wait a minute before retrying.' }, 429);
  }

  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized staff access.' }, 401);
  if (!hasStaffPermission(staff.role, 'import')) {
    return jsonResponse({ ok: false, error: 'Viewer role is not permitted to import jobs.' }, 403);
  }

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  const csvText = String(body?.csvText || '');
  const filename = String(body?.filename || 'upload.csv').slice(0, 140);
  const existing = (await db.prepare(`SELECT id, title, company_id, city_id, description_html, status, slug, date_posted FROM jobs WHERE status != 'deleted'`).all()).results || [];
  const parsed = parseAndValidateJobCsv(csvText, existing);

  if (parsed.totalRows === 0 && parsed.errors.length > 0) {
    return jsonResponse({ ok: false, errors: parsed.errors }, 400);
  }

  let imported = 0;
  const slugs = existing.map((e) => e.slug);
  const BATCH_SIZE = 25;

  for (let i = 0; i < parsed.validRows.length; i += BATCH_SIZE) {
    const chunk = parsed.validRows.slice(i, i + BATCH_SIZE);
    for (const row of chunk) {
      const id = crypto.randomUUID();
      const slug = buildUniqueJobSlug(row.title, row.company_name || row.company_id, slugs);
      slugs.push(slug);
      const status = row.status === 'published' && hasStaffPermission(staff.role, 'publish') ? 'published' : 'draft';
      const canonical = buildJobCanonicalUrl({ id, slug, country_slug: row.country_id, city_slug: row.city_id });
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO jobs (
            id, external_id, title, slug, company_id, category_id, job_type_id, experience_level_id,
            country_id, province_id, city_id, address, postal_code, is_remote, is_hybrid,
            description_html, responsibilities_html, requirements_html, benefits_html, skills,
            education_requirements, experience_requirements,
            salary_min, salary_max, salary_currency, salary_period, is_salary_visible, vacancies,
            application_method, apply_url, apply_email, contact_email, date_posted, valid_through,
            status, canonical_url, created_by, published_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id, row.external_id, row.title, slug, row.company_id, row.category_id, row.job_type_id, row.experience_level_id,
          row.country_id, row.province_id, row.city_id, row.address, row.postal_code, row.is_remote, row.is_hybrid,
          row.description_html, row.responsibilities_html, row.requirements_html, row.benefits_html, row.skills,
          row.education_requirements, row.experience_requirements,
          row.salary_min, row.salary_max, row.salary_currency, row.salary_period, row.is_salary_visible, row.vacancies,
          row.application_method, row.apply_url, row.apply_email, row.contact_email, row.date_posted || nowIso, row.valid_through,
          status, canonical, staff.userId, status === 'published' ? nowIso : null
        )
        .run();
      imported += 1;
    }
  }

  const batchId = crypto.randomUUID();
  const failed = parsed.errors.length;
  const skipped = Math.max(0, parsed.totalRows - imported - failed);

  await db
    .prepare(
      `INSERT INTO job_import_batches (id, filename, total_rows, success_rows, failed_rows, error_report, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(batchId, filename, parsed.totalRows, imported, failed, JSON.stringify(parsed.errors), staff.userId)
    .run();

  await db
    .prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, 'import', 'batch', ?, ?, ?)`)
    .bind(crypto.randomUUID(), staff.userId, batchId, JSON.stringify({ filename, totalRows: parsed.totalRows, imported, failed }), ip)
    .run()
    .catch(() => {});

  return jsonResponse(
    {
      ok: true,
      batchId,
      filename,
      totalRows: parsed.totalRows,
      imported,
      skipped,
      failed,
      errors: parsed.errors,
    },
    201
  );
}

