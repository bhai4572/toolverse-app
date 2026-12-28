import { jsonResponse } from '../../../lib/seo-suite/cfHelpers.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

/**
 * GET /api/admin/locations
 * Country -> Province -> City cascade + categories, job types, and experience levels.
 * Supports optional ?country_id=... and ?province_id=... filters.
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  const db = getDb(env);
  if (!db) {
    return jsonResponse({ ok: false, error: 'JOB_BOARD_DB is not bound.' }, 503);
  }

  const url = new URL(request.url);
  const countryId = (url.searchParams.get('country_id') || '').trim();
  const provinceId = (url.searchParams.get('province_id') || '').trim();

  const [countries, provinces, cities, categories, jobTypes, experienceLevels] = await Promise.all([
    db.prepare(`SELECT id, name, iso2, slug FROM countries WHERE is_active = 1 ORDER BY name`).all(),
    countryId
      ? db.prepare(`SELECT id, country_id, name, slug FROM provinces WHERE is_active = 1 AND country_id = ? ORDER BY name`).bind(countryId).all()
      : db.prepare(`SELECT id, country_id, name, slug FROM provinces WHERE is_active = 1 ORDER BY name`).all(),
    provinceId
      ? db.prepare(`SELECT id, country_id, province_id, name, slug FROM cities WHERE is_active = 1 AND province_id = ? ORDER BY name`).bind(provinceId).all()
      : countryId
      ? db.prepare(`SELECT id, country_id, province_id, name, slug FROM cities WHERE is_active = 1 AND country_id = ? ORDER BY name`).bind(countryId).all()
      : db.prepare(`SELECT id, country_id, province_id, name, slug FROM cities WHERE is_active = 1 ORDER BY name`).all(),
    db.prepare(`SELECT id, name, slug FROM job_categories WHERE is_active = 1 ORDER BY name`).all(),
    db.prepare(`SELECT id, name, slug FROM job_types WHERE is_active = 1 ORDER BY name`).all(),
    db.prepare(`SELECT id, name, slug FROM experience_levels WHERE is_active = 1 ORDER BY name`).all(),
  ]);

  return jsonResponse({
    ok: true,
    countries: countries.results || [],
    provinces: provinces.results || [],
    cities: cities.results || [],
    categories: categories.results || [],
    jobTypes: jobTypes.results || [],
    experienceLevels: experienceLevels.results || [],
  });
}

