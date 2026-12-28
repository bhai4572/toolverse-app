/**
 * Search Engine Indexing Automation for ToolVerse Job Board:
 * - IndexNow (Bing, Yandex, Seznam, Naver) — NEVER used for Google.
 * - Google Indexing API v3 — for JobPosting URL_UPDATED / URL_DELETED notifications.
 * XML sitemaps remain the complete discovery fallback.
 */

import { SITE_ORIGIN } from './core.js';

export async function notifyIndexNow(urls, env, fetcher = fetch) {
  const key = env?.INDEXNOW_KEY;
  if (!key || !Array.isArray(urls) || urls.length === 0) {
    return { ok: false, skipped: true, reason: 'INDEXNOW_KEY not configured' };
  }
  const host = new URL(SITE_ORIGIN).host;
  try {
    const res = await fetcher('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${SITE_ORIGIN}/${key}.txt`,
        urlList: urls.slice(0, 100),
      }),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function notifyGoogleIndexingApi(url, type = 'URL_UPDATED', env, fetcher = fetch) {
  const token = env?.GOOGLE_INDEXING_ACCESS_TOKEN;
  if (!token || !url) {
    return { ok: false, skipped: true, reason: 'GOOGLE_INDEXING_ACCESS_TOKEN not configured' };
  }
  try {
    const res = await fetcher('https://indexing.googleapis.com/v3/urlNotifications:publish', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url, type }),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

