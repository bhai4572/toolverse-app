import { jsonResponse } from '../../../lib/seo-suite/cfHelpers.js';

const DEFAULT_USER_ID = 'default-free-user';

async function deriveAesKey(masterSecret) {
  const bytes = new TextEncoder().encode(masterSecret);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptToken(plaintext, masterSecret) {
  const key = await deriveAesKey(masterSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext))
  );
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  let bin = '';
  for (let i = 0; i < combined.length; i++) bin += String.fromCharCode(combined[i]);
  return btoa(bin);
}

async function decryptToken(b64, masterSecret) {
  const key = await deriveAesKey(masterSecret);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const iv = bytes.slice(0, 12);
  const cipher = bytes.slice(12);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  return new TextDecoder().decode(plain);
}

function isConfigured(env) {
  return Boolean(
    env?.GOOGLE_OAUTH_CLIENT_ID &&
      env?.GOOGLE_OAUTH_CLIENT_SECRET &&
      env?.GSC_TOKEN_SECRET &&
      env?.SEO_SUITE_DB
  );
}

async function getValidAccessToken(conn, env, fetcher = fetch) {
  const accessToken = await decryptToken(conn.encrypted_access_token, env.GSC_TOKEN_SECRET);
  const expiresAt = conn.token_expires_at ? Date.parse(conn.token_expires_at) : 0;
  if (expiresAt > Date.now() + 60_000) {
    return accessToken;
  }
  const refreshToken = await decryptToken(conn.encrypted_refresh_token, env.GSC_TOKEN_SECRET);
  if (!refreshToken) return accessToken;

  const res = await fetcher('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
  });
  if (!res.ok) return accessToken;

  const refreshed = await res.json();
  if (!refreshed?.access_token) return accessToken;

  const encNewAccess = await encryptToken(refreshed.access_token, env.GSC_TOKEN_SECRET);
  const newExpires = new Date(Date.now() + (Number(refreshed.expires_in) || 3600) * 1000).toISOString();
  await env.SEO_SUITE_DB.prepare(
    `UPDATE gsc_connections SET encrypted_access_token = ?, token_expires_at = ?, last_synced_at = datetime('now') WHERE id = ?`
  )
    .bind(encNewAccess, newExpires, conn.id)
    .run();

  return refreshed.access_token;
}

/**
 * GET /api/seo-suite/gsc
 * - Default: checks OAuth configuration, returns authUrl & existing connection status.
 * - ?action=callback&code=...: exchanges Google OAuth code, encrypts tokens in D1, redirects to /seo?gsc=connected.
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  if (!isConfigured(env)) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        connected: false,
        dataSource: 'Unavailable',
        error: 'Google Search Console OAuth is not configured on this deployment yet.',
        setupRequired: [
          'Bind Cloudflare D1 database as SEO_SUITE_DB and run migrations/0001_seo_suite_init.sql.',
          'Add GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GSC_TOKEN_SECRET in Cloudflare Pages Environment Variables.',
          'Meanwhile, you can upload an official Google Search Console CSV export directly in the GSC Performance tab (processed locally).',
        ],
      },
      503
    );
  }

  const reqUrl = new URL(request.url);
  const action = reqUrl.searchParams.get('action');
  const redirectUri = `${reqUrl.origin}/api/seo-suite/gsc?action=callback`;
  const fetcher = typeof context._testFetch === 'function' ? context._testFetch : fetch;

  // OAuth callback: exchange code -> encrypt tokens -> persist in D1 -> redirect without tokens
  if (action === 'callback') {
    const code = reqUrl.searchParams.get('code');
    const oauthErr = reqUrl.searchParams.get('error');
    if (oauthErr || !code) {
      return Response.redirect(`${reqUrl.origin}/seo?gsc=error`, 302);
    }

    const tokenRes = await fetcher('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_OAUTH_CLIENT_ID,
        client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenRes.ok) {
      return Response.redirect(`${reqUrl.origin}/seo?gsc=token_error`, 302);
    }

    const tokenData = await tokenRes.json();
    if (!tokenData?.access_token) {
      return Response.redirect(`${reqUrl.origin}/seo?gsc=token_error`, 302);
    }

    // Fetch first verified property URL if available
    let siteUrl = 'sc-domain:pending';
    try {
      const sitesRes = await fetcher('https://www.googleapis.com/webmasters/v3/sites', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (sitesRes.ok) {
        const sitesJson = await sitesRes.json();
        const first = Array.isArray(sitesJson?.siteEntry) ? sitesJson.siteEntry[0] : null;
        if (first?.siteUrl) siteUrl = first.siteUrl;
      }
    } catch {
      // keep fallback siteUrl
    }

    const encAccess = await encryptToken(tokenData.access_token, env.GSC_TOKEN_SECRET);
    const encRefresh = await encryptToken(tokenData.refresh_token || '', env.GSC_TOKEN_SECRET);
    const expiresAt = new Date(Date.now() + (Number(tokenData.expires_in) || 3600) * 1000).toISOString();

    await env.SEO_SUITE_DB.prepare(
      `INSERT OR IGNORE INTO users (id, email, display_name, plan) VALUES (?, 'free-workspace@toolverse.baby', 'ToolVerse User', 'free')`
    )
      .bind(DEFAULT_USER_ID)
      .run();

    let project = await env.SEO_SUITE_DB.prepare(
      `SELECT id FROM projects WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`
    )
      .bind(DEFAULT_USER_ID)
      .first();

    if (!project) {
      const pid = crypto.randomUUID();
      await env.SEO_SUITE_DB.prepare(
        `INSERT INTO projects (id, user_id, name, primary_domain, status) VALUES (?, ?, 'GSC Project', ?, 'active')`
      )
        .bind(pid, DEFAULT_USER_ID, siteUrl)
        .run();
      project = { id: pid };
    }

    await env.SEO_SUITE_DB.prepare(
      `INSERT INTO gsc_connections (
        id, project_id, user_id, site_url, encrypted_access_token, encrypted_refresh_token, token_expires_at, status, last_synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'connected', datetime('now'))`
    )
      .bind(crypto.randomUUID(), project.id, DEFAULT_USER_ID, siteUrl, encAccess, encRefresh, expiresAt)
      .run();

    return Response.redirect(`${reqUrl.origin}/seo?gsc=connected`, 302);
  }

  // Default GET: return authUrl + current D1 connection metadata (never tokens)
  const conn = await env.SEO_SUITE_DB.prepare(
    `SELECT id, project_id, site_url, status, last_synced_at FROM gsc_connections WHERE user_id = ? AND status = 'connected' ORDER BY created_at DESC LIMIT 1`
  )
    .bind(DEFAULT_USER_ID)
    .first();

  const authUrl =
    'https://accounts.google.com/o/oauth2/v2/auth?' +
    new URLSearchParams({
      client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      access_type: 'offline',
      prompt: 'consent',
    }).toString();

  return jsonResponse({
    ok: true,
    configured: true,
    connected: Boolean(conn),
    siteUrl: conn?.site_url || null,
    lastSyncedAt: conn?.last_synced_at || null,
    dataSource: 'Google Search Console data',
    authUrl,
  });
}

/**
 * POST /api/seo-suite/gsc
 * Actions:
 * - { action: 'list_properties' } -> lists verified GSC properties for the connected account
 * - { action: 'query', siteUrl?, startDate?, endDate? } -> fetches real GSC queries & pages (with optional KV cache)
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  if (!isConfigured(env)) {
    return jsonResponse(
      { ok: false, error: 'Google Search Console OAuth is not configured on this deployment.', dataSource: 'Unavailable' },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  const fetcher = typeof body?._testFetch === 'function' ? body._testFetch : fetch;
  const conn = await env.SEO_SUITE_DB.prepare(
    `SELECT * FROM gsc_connections WHERE user_id = ? AND status = 'connected' ORDER BY created_at DESC LIMIT 1`
  )
    .bind(DEFAULT_USER_ID)
    .first();

  if (!conn) {
    return jsonResponse(
      { ok: false, error: 'No Google Search Console account connected. Click Connect GSC OAuth first.', dataSource: 'Unavailable' },
      401
    );
  }

  const accessToken = await getValidAccessToken(conn, env, fetcher);

  if (body?.action === 'list_properties') {
    const sitesRes = await fetcher('https://www.googleapis.com/webmasters/v3/sites', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!sitesRes.ok) {
      return jsonResponse({ ok: false, error: `GSC properties API returned HTTP ${sitesRes.status}.` }, sitesRes.status);
    }
    const sitesData = await sitesRes.json();
    const properties = Array.isArray(sitesData?.siteEntry)
      ? sitesData.siteEntry.map((s) => ({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel }))
      : [];
    return jsonResponse({ ok: true, dataSource: 'Google Search Console data', properties });
  }

  // Default action: query Search Analytics (queries + pages)
  const siteUrl = body?.siteUrl || conn.site_url;
  const endDate = body?.endDate || new Date().toISOString().slice(0, 10);
  const startDate = body?.startDate || new Date(Date.now() - 28 * 86_400_000).toISOString().slice(0, 10);
  const cacheKey = `gsc:${siteUrl}:${startDate}:${endDate}`;

  if (env?.SEO_SUITE_KV && typeof env.SEO_SUITE_KV.get === 'function') {
    const cached = await env.SEO_SUITE_KV.get(cacheKey, 'json').catch(() => null);
    if (cached) {
      return jsonResponse({ ...cached, cached: true });
    }
  }

  const apiUrl = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const gscRes = await fetcher(apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      startDate,
      endDate,
      dimensions: ['query', 'page'],
      rowLimit: 250,
    }),
  });

  if (gscRes.status === 429 || gscRes.status === 403) {
    return jsonResponse(
      { ok: false, error: 'Google Search Console quota or permission error. Verify property ownership and retry later.' },
      gscRes.status
    );
  }
  if (!gscRes.ok) {
    return jsonResponse({ ok: false, error: `GSC Search Analytics API returned HTTP ${gscRes.status}.` }, gscRes.status);
  }

  const data = await gscRes.json();
  const rows = (Array.isArray(data?.rows) ? data.rows : []).map((r) => ({
    query: r.keys?.[0] || '',
    page: r.keys?.[1] || siteUrl,
    clicks: Number(r.clicks) || 0,
    impressions: Number(r.impressions) || 0,
    ctrPct: Number(((Number(r.ctr) || 0) * 100).toFixed(2)),
    position: Number((Number(r.position) || 0).toFixed(2)),
  }));

  const payload = {
    ok: true,
    dataSource: 'Google Search Console data',
    siteUrl,
    startDate,
    endDate,
    rowCount: rows.length,
    rows,
  };

  if (env?.SEO_SUITE_KV && typeof env.SEO_SUITE_KV.put === 'function') {
    await env.SEO_SUITE_KV.put(cacheKey, JSON.stringify(payload), { expirationTtl: 1800 }).catch(() => {});
  }

  return jsonResponse(payload);
}
