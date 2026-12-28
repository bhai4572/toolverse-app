import { jsonResponse } from '../../../lib/seo-suite/cfHelpers.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

/**
 * GET /api/jobs
 * Public job search with combined filters (keyword, country, province, city, category,
 * job type, experience level, remote, salary range, sort, pagination).
 * NEVER exposes draft, expired, or deleted jobs.
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  const db = getDb(env);
  if (!db) {
    return jsonResponse(
      {
        ok: false,
        error: 'Job board D1 database (JOB_BOARD_DB) is not bound yet.',
        jobs: [],
        total: 0,
      },
      503
    );
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
  const country = (url.searchParams.get('country') || '').trim();
  const province = (url.searchParams.get('province') || '').trim();
  const city = (url.searchParams.get('city') || '').trim();
  const category = (url.searchParams.get('category') || '').trim();
  const type = (url.searchParams.get('type') || '').trim();
  const experience = (url.searchParams.get('experience') || '').trim();
  const company = (url.searchParams.get('company') || '').trim();
  const remote = url.searchParams.get('remote');
  const salaryMin = url.searchParams.get('salaryMin');
  const salaryMax = url.searchParams.get('salaryMax');
  const sort = url.searchParams.get('sort') || 'newest';
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit')) || 20, 50));
  const offset = (page - 1) * limit;
  const includeMeta = url.searchParams.get('meta') === '1';

  const where = [`j.status = 'published'`, `(j.valid_through IS NULL OR datetime(j.valid_through) >= datetime('now'))`];
  const params = [];

  if (q) {
    const like = `%${q}%`;
    where.push(`(j.title LIKE ? OR c.name LIKE ? OR j.description_html LIKE ? OR j.skills LIKE ? OR ci.name LIKE ? OR cat.name LIKE ?)`);
    params.push(like, like, like, like, like, like);
  }
  if (country) {
    where.push(`(co.slug = ? OR co.id = ?)`);
    params.push(country, country);
  }
  if (province) {
    where.push(`(pr.slug = ? OR pr.id = ?)`);
    params.push(province, province);
  }
  if (city) {
    where.push(`(ci.slug = ? OR ci.id = ?)`);
    params.push(city, city);
  }
  if (category) {
    where.push(`(cat.slug = ? OR cat.id = ?)`);
    params.push(category, category);
  }
  if (type) {
    where.push(`(jt.slug = ? OR jt.id = ?)`);
    params.push(type, type);
  }
  if (experience) {
    where.push(`(el.slug = ? OR el.id = ?)`);
    params.push(experience, experience);
  }
  if (company) {
    where.push(`(c.slug = ? OR c.id = ?)`);
    params.push(company, company);
  }
  if (remote === '1' || remote === 'true') {
    where.push(`j.is_remote = 1`);
  }
  if (salaryMin && !Number.isNaN(Number(salaryMin))) {
    where.push(`j.is_salary_visible = 1 AND j.salary_max >= ?`);
    params.push(Number(salaryMin));
  }
  if (salaryMax && !Number.isNaN(Number(salaryMax))) {
    where.push(`j.is_salary_visible = 1 AND j.salary_min <= ?`);
    params.push(Number(salaryMax));
  }

  const orderBy =
    sort === 'deadline'
      ? `j.valid_through ASC, j.date_posted DESC`
      : sort === 'salary'
      ? `j.salary_max DESC, j.date_posted DESC`
      : `j.is_featured DESC, j.date_posted DESC, j.created_at DESC`;

  const whereSql = where.join(' AND ');

  try {
    const countRow = await db
      .prepare(
        `SELECT COUNT(*) AS total
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         JOIN countries co ON co.id = j.country_id
         LEFT JOIN provinces pr ON pr.id = j.province_id
         JOIN cities ci ON ci.id = j.city_id
         JOIN job_categories cat ON cat.id = j.category_id
         JOIN job_types jt ON jt.id = j.job_type_id
         JOIN experience_levels el ON el.id = j.experience_level_id
         WHERE ${whereSql}`
      )
      .bind(...params)
      .first();

    const rowsRes = await db
      .prepare(
        `SELECT
           j.id, j.title, j.slug, j.is_remote, j.is_hybrid, j.is_featured, j.is_urgent,
           j.salary_min, j.salary_max, j.salary_currency, j.salary_period, j.is_salary_visible,
           j.date_posted, j.valid_through, j.vacancies, j.skills, j.updated_at, j.canonical_url,
           c.id AS company_id, c.name AS company_name, c.slug AS company_slug, c.logo_url AS company_logo,
           co.slug AS country_slug, co.name AS country_name, co.iso2 AS country_iso2,
           pr.slug AS province_slug, pr.name AS province_name,
           ci.slug AS city_slug, ci.name AS city_name,
           cat.slug AS category_slug, cat.name AS category_name,
           jt.slug AS job_type_slug, jt.name AS job_type_name,
           el.slug AS experience_level_slug, el.name AS experience_level_name
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         JOIN countries co ON co.id = j.country_id
         LEFT JOIN provinces pr ON pr.id = j.province_id
         JOIN cities ci ON ci.id = j.city_id
         JOIN job_categories cat ON cat.id = j.category_id
         JOIN job_types jt ON jt.id = j.job_type_id
         JOIN experience_levels el ON el.id = j.experience_level_id
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const total = Number(countRow?.total) || 0;
    const jobs = rowsRes.results || [];

    // Log anonymous search analytics (no PII)
    if (q) {
      const evt = total === 0 ? 'zero_result_search' : 'search';
      await db
        .prepare(
          `INSERT INTO job_analytics_events (id, event_type, query_text, filters_json, results_count)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), evt, q, JSON.stringify({ country, province, city, category, type, remote }), total)
        .run()
        .catch(() => {});
    }

    let taxonomy = undefined;
    if (includeMeta) {
      const [countries, provinces, cities, categories, jobTypes, experienceLevels] = await Promise.all([
        db.prepare(`SELECT id, name, iso2, slug FROM countries WHERE is_active = 1 ORDER BY name`).all(),
        db.prepare(`SELECT id, country_id, name, slug FROM provinces WHERE is_active = 1 ORDER BY name`).all(),
        db.prepare(`SELECT id, country_id, province_id, name, slug FROM cities WHERE is_active = 1 ORDER BY name`).all(),
        db.prepare(`SELECT id, name, slug, description FROM job_categories WHERE is_active = 1 ORDER BY name`).all(),
        db.prepare(`SELECT id, name, slug FROM job_types WHERE is_active = 1 ORDER BY name`).all(),
        db.prepare(`SELECT id, name, slug FROM experience_levels WHERE is_active = 1 ORDER BY name`).all(),
      ]);
      taxonomy = {
        countries: countries.results || [],
        provinces: provinces.results || [],
        cities: cities.results || [],
        categories: categories.results || [],
        jobTypes: jobTypes.results || [],
        experienceLevels: experienceLevels.results || [],
      };
    }

    return jsonResponse({
      ok: true,
      total,
      page,
      limit,
      hasMore: offset + jobs.length < total,
      jobs,
      ...(taxonomy ? { taxonomy } : {}),
    });
  } catch {
    return jsonResponse({ ok: false, error: 'Failed to search jobs.' }, 500);
  }
}

