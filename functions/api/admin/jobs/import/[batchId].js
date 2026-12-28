import { jsonResponse } from '../../../../../lib/seo-suite/cfHelpers.js';
import { hasStaffPermission } from '../../../../../lib/job-board/core.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

function authenticateStaff(request, env) {
  const cfEmail = request.headers.get('Cf-Access-Authenticated-User-Email');
  if (cfEmail) return { ok: true, userId: cfEmail, role: (request.headers.get('X-Staff-Role') || 'admin').toLowerCase() };
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (env?.JOB_ADMIN_TOKEN && token && token === env.JOB_ADMIN_TOKEN) {
    return { ok: true, userId: 'staff@toolverse.baby', role: (request.headers.get('X-Staff-Role') || 'admin').toLowerCase() };
  }
  return { ok: false };
}

/**
 * GET /api/admin/jobs/import/:batchId — Returns CSV import batch status & row-level error report.
 */
export async function onRequestGet(context) {
  const { request, params, env } = context;
  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
  if (!hasStaffPermission(staff.role, 'view')) return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  const batchId = String(params?.batchId || '').trim();
  const batch = await db.prepare(`SELECT * FROM job_import_batches WHERE id = ?`).bind(batchId).first();
  if (!batch) return jsonResponse({ ok: false, error: 'Import batch not found.' }, 404);

  return jsonResponse({
    ok: true,
    batch: {
      ...batch,
      errors: batch.error_report ? JSON.parse(batch.error_report) : [],
    },
  });
}

