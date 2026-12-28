import { jsonResponse } from '../../../lib/seo-suite/cfHelpers.js';

/**
 * GET /api/seo-suite/gsc
 * Checks whether Google Search Console OAuth environment secrets are configured.
 * Tokens are NEVER exposed to the frontend; OAuth exchange requires server-side
 * GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GSC_TOKEN_SECRET.
 */
export async function onRequestGet(context) {
  const { env } = context;
  const configured = Boolean(
    env?.GOOGLE_OAUTH_CLIENT_ID &&
      env?.GOOGLE_OAUTH_CLIENT_SECRET &&
      env?.GSC_TOKEN_SECRET &&
      env?.SEO_SUITE_DB
  );

  if (!configured) {
    return jsonResponse(
      {
        ok: false,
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

  const redirectUri = `${new URL(context.request.url).origin}/api/seo-suite/gsc?action=callback`;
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
    dataSource: 'Google Search Console data',
    authUrl,
  });
}

