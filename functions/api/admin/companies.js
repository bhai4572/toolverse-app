import { jsonResponse } from '../../../lib/seo-suite/cfHelpers.js';
import { hasStaffPermission, slugify } from '../../../lib/job-board/core.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

function authenticateStaff(request, env) {
  const cfEmail = request.headers.get('Cf-Access-Authenticated-User-Email');
  if (cfEmail) return { ok: true, userId: cfEmail, role: (request.headers.get('X-Staff-Role') || 'admin').toLowerCase() };
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (env?.JOB_ADMIN_TOKEN && token && token === env.JOB_ADMIN_TOKEN) {
    return { ok: true, userId: request.headers.get('X-Staff-Email') || 'staff@toolverse.baby', role: (request.headers.get('X-Staff-Role') || 'admin').toLowerCase() };
  }
  return { ok: false };
}

/**
 * GET /api/admin/companies — Lists companies (optional ?q= search).
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
  if (!hasStaffPermission(staff.role, 'view')) return jsonResponse({ ok: false, error: 'Forbidden.' }, 403);

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  const q = (new URL(request.url).searchParams.get('q') || '').trim();
  const res = q
    ? await db.prepare(`SELECT * FROM companies WHERE name LIKE ? ORDER BY name ASC LIMIT 100`).bind(`%${q}%`).all()
    : await db.prepare(`SELECT * FROM companies ORDER BY name ASC LIMIT 200`).all();

  return jsonResponse({ ok: true, companies: res.results || [] });
}

/**
 * POST /api/admin/companies — Creates a company (admin or editor only).
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  const staff = authenticateStaff(request, env);
  if (!staff.ok) return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
  if (!hasStaffPermission(staff.role, 'create')) return jsonResponse({ ok: false, error: 'Viewer role cannot create companies.' }, 403);

  const db = getDb(env);
  if (!db) return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400);
  }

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

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  await db
    .prepare(`INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, 'create', 'company', ?, ?, ?)`)
    .bind(crypto.randomUUID(), staff.userId, id, JSON.stringify({ name }), ip)
    .run()
    .catch(() => {});

  return jsonResponse({ ok: true, company: { id, name, slug, logo_url: body?.logo_url || null, website: body?.website || null } }, 201);
}

