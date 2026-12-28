import { jsonResponse, validatePublicUrl } from '../../../lib/seo-suite/cfHelpers.js';

const DEFAULT_USER_ID = 'default-free-user';
const DEFAULT_USER_EMAIL = 'free-workspace@toolverse.baby';

function getUserId(request) {
  return request.headers.get('X-ToolVerse-User') || DEFAULT_USER_ID;
}

async function ensureUserRow(db, userId) {
  await db
    .prepare(
      `INSERT OR IGNORE INTO users (id, email, display_name, plan) VALUES (?, ?, ?, 'free')`
    )
    .bind(userId, userId === DEFAULT_USER_ID ? DEFAULT_USER_EMAIL : `${userId}@toolverse.baby`, 'ToolVerse User')
    .run();
}

/**
 * GET /api/seo-suite/projects
 * Loads persisted SEO Suite projects from Cloudflare D1 (SEO_SUITE_DB).
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env?.SEO_SUITE_DB) {
    return jsonResponse(
      {
        ok: false,
        error: 'Cloudflare D1 database (SEO_SUITE_DB) is not bound to this deployment.',
        projects: [],
      },
      503
    );
  }

  const userId = getUserId(request);
  try {
    const res = await env.SEO_SUITE_DB.prepare(
      `SELECT id, user_id, name, primary_domain, status, created_at, updated_at
       FROM projects
       WHERE user_id = ? AND status = 'active'
       ORDER BY created_at DESC
       LIMIT 20`
    )
      .bind(userId)
      .all();

    return jsonResponse({
      ok: true,
      storage: 'd1',
      projects: res.results || [],
    });
  } catch {
    return jsonResponse({ ok: false, error: 'Failed to read projects from D1.' }, 500);
  }
}

/**
 * POST /api/seo-suite/projects
 * Persists a project to Cloudflare D1 (enforcing Free Tier: 1 active project per user unless replacing).
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env?.SEO_SUITE_DB) {
    return jsonResponse(
      { ok: false, error: 'Cloudflare D1 database (SEO_SUITE_DB) is not bound to this deployment.' },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  const name = String(body?.name || '').trim().slice(0, 120);
  const rawUrl = String(body?.url || body?.primaryDomain || '').trim();
  const normalizedUrl = rawUrl.startsWith('http://') || rawUrl.startsWith('https://') ? rawUrl : `https://${rawUrl}`;
  const check = validatePublicUrl(normalizedUrl);
  if (!name) return jsonResponse({ ok: false, error: 'Project name is required.' }, 400);
  if (!check.ok) return jsonResponse({ ok: false, error: check.error }, 400);

  const userId = getUserId(request);
  const primaryDomain = check.url;

  try {
    await ensureUserRow(env.SEO_SUITE_DB, userId);

    const existing = await env.SEO_SUITE_DB.prepare(
      `SELECT id, name, primary_domain FROM projects WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC`
    )
      .bind(userId)
      .all();

    const rows = existing.results || [];
    if (rows.length >= 1 && !body?.replaceExisting) {
      // Update existing single free-tier project cleanly if same user submits updated project
      const current = rows[0];
      await env.SEO_SUITE_DB.prepare(
        `UPDATE projects SET name = ?, primary_domain = ?, updated_at = datetime('now') WHERE id = ?`
      )
        .bind(name, primaryDomain, current.id)
        .run();

      return jsonResponse({
        ok: true,
        storage: 'd1',
        updated: true,
        project: { id: current.id, user_id: userId, name, primary_domain: primaryDomain, status: 'active' },
      });
    }

    const projectId = crypto.randomUUID();
    const domainRowId = crypto.randomUUID();

    await env.SEO_SUITE_DB.prepare(
      `INSERT INTO projects (id, user_id, name, primary_domain, status) VALUES (?, ?, ?, ?, 'active')`
    )
      .bind(projectId, userId, name, primaryDomain)
      .run();

    await env.SEO_SUITE_DB.prepare(
      `INSERT INTO project_domains (id, project_id, domain, role, verified) VALUES (?, ?, ?, 'primary', 0)`
    )
      .bind(domainRowId, projectId, check.parsed.hostname)
      .run();

    return jsonResponse(
      {
        ok: true,
        storage: 'd1',
        created: true,
        project: { id: projectId, user_id: userId, name, primary_domain: primaryDomain, status: 'active' },
      },
      201
    );
  } catch {
    return jsonResponse({ ok: false, error: 'Failed to save project in D1.' }, 500);
  }
}

/**
 * DELETE /api/seo-suite/projects?id=<projectId>
 */
export async function onRequestDelete(context) {
  const { request, env } = context;
  if (!env?.SEO_SUITE_DB) {
    return jsonResponse({ ok: false, error: 'Cloudflare D1 database (SEO_SUITE_DB) is not bound.' }, 503);
  }

  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  if (!id) return jsonResponse({ ok: false, error: 'Missing project id.' }, 400);

  const userId = getUserId(request);
  try {
    await env.SEO_SUITE_DB.prepare(`DELETE FROM projects WHERE id = ? AND user_id = ?`).bind(id, userId).run();
    return jsonResponse({ ok: true, deleted: id });
  } catch {
    return jsonResponse({ ok: false, error: 'Failed to delete project.' }, 500);
  }
}

