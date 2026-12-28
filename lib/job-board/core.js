/**
 * Core pure-JS engine for ToolVerse Production Job Board.
 * Shared across Cloudflare Pages Functions (edge SSR, APIs, sitemaps, RSS)
 * and React frontend (validation, schema preview, CSV import).
 * Zero fake data; strict XSS, MIME, SSRF, RBAC, and Rich Results compliance.
 */

export const SITE_ORIGIN = 'https://toolverse.baby';

const GENERIC_TITLES = new Set([
  'job',
  'job available',
  'hiring',
  'hiring now',
  'urgent hiring',
  'vacancy',
  'work from home',
  'staff needed',
  'opening',
]);

const EMPLOYMENT_TYPE_MAP = {
  'full-time': 'FULL_TIME',
  'part-time': 'PART_TIME',
  contract: 'CONTRACTOR',
  internship: 'INTERN',
  freelance: 'CONTRACTOR',
};

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function buildUniqueJobSlug(title, companyName, existingSlugs = []) {
  const base = slugify(`${title} ${companyName}`) || 'job-opening';
  const taken = new Set(existingSlugs.map((s) => String(s).toLowerCase()));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function buildJobCanonicalUrl(job) {
  const countrySlug = slugify(job.country_slug || job.countrySlug || 'global');
  const citySlug = slugify(job.city_slug || job.citySlug || 'remote');
  const slug = slugify(job.slug || job.title || 'job');
  const id = encodeURIComponent(String(job.id || ''));
  return `${SITE_ORIGIN}/jobs/${countrySlug}/${citySlug}/${slug}-${id}`;
}

/**
 * Strict XSS sanitizer for rich-text job descriptions, responsibilities, requirements, and benefits.
 */
export function sanitizeJobHtml(rawHtml) {
  if (!rawHtml) return '';
  let html = String(rawHtml);
  // Strip dangerous container elements entirely
  html = html.replace(/<\s*(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  html = html.replace(/<\s*(script|style|iframe|object|embed|svg|math|form|input|button|link|meta|base)\b[^>]*\/?>/gi, '');
  // Remove inline event handlers (onclick, onerror, onload, etc.)
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize javascript:, vbscript:, data: URIs in href/src
  html = html.replace(/(href|src)\s*=\s*["']\s*(?:javascript|vbscript|data):[^"']*["']/gi, '$1="#"');
  // Strip any tag not in safe allowlist
  const allowed = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'h2', 'h3', 'h4', 'a', 'blockquote']);
  html = html.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (match, tagName, attrs) => {
    const tag = tagName.toLowerCase();
    if (!allowed.has(tag)) return '';
    if (match.startsWith('</')) return `</${tag}>`;
    if (tag === 'a') {
      const hrefM = attrs.match(/\bhref\s*=\s*["'](https?:\/\/[^"']+)["']/i);
      return hrefM ? `<a href="${hrefM[1]}" rel="noopener noreferrer nofollow" target="_blank">` : '<a>';
    }
    return `<${tag}>`;
  });
  return html.trim();
}

export function stripHtmlToText(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeTextSimilarity(a, b) {
  const tok = (s) =>
    new Set(
      stripHtmlToText(s)
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  const setA = tok(a);
  const setB = tok(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const w of setA) if (setB.has(w)) inter += 1;
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Validates a job creation/update payload with content-quality and duplicate checks.
 */
export function validateJobPayload(input, existingJobs = [], options = {}) {
  const errors = [];
  const warnings = [];
  const title = String(input?.title || '').trim();
  const companyId = String(input?.company_id || '').trim();
  const countryId = String(input?.country_id || '').trim();
  const cityId = String(input?.city_id || '').trim();
  const descText = stripHtmlToText(input?.description_html || '');
  const respText = stripHtmlToText(input?.responsibilities_html || '');
  const reqText = stripHtmlToText(input?.requirements_html || '');

  if (!title) errors.push('Job title is required.');
  if (GENERIC_TITLES.has(title.toLowerCase())) {
    errors.push(`Generic job title "${title}" is blocked. Use a specific role title.`);
  }
  if (!companyId) errors.push('Company is required.');
  if (!countryId) errors.push('Country is required.');
  if (!cityId) errors.push('City is required.');
  if (!descText) errors.push('Job description is required.');
  if (!respText && !reqText) {
    errors.push('At least responsibilities or requirements must be provided.');
  }

  const wordCount = descText ? descText.split(/\s+/).filter(Boolean).length : 0;
  if (wordCount > 0 && wordCount < 150) {
    warnings.push(`Description is ${wordCount} words (<150 recommended for strong SEO quality).`);
  }

  const method = String(input?.application_method || '').toLowerCase();
  if (!['internal', 'external', 'email'].includes(method)) {
    errors.push('Valid application_method (internal, external, or email) is required.');
  }
  if (method === 'external') {
    const url = String(input?.apply_url || '').trim();
    if (!/^https?:\/\/.+/i.test(url)) errors.push('External application requires a valid http(s) apply_url.');
  }
  if (method === 'email') {
    const email = String(input?.apply_email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Email application requires a valid apply_email.');
  }

  const sMin = input?.salary_min !== null && input?.salary_min !== undefined && input?.salary_min !== '' ? Number(input.salary_min) : null;
  const sMax = input?.salary_max !== null && input?.salary_max !== undefined && input?.salary_max !== '' ? Number(input.salary_max) : null;
  if (sMin !== null && sMax !== null && sMin > sMax) {
    errors.push('Salary minimum cannot exceed salary maximum.');
  }

  if (input?.valid_through && options.isNew !== false) {
    const dl = Date.parse(input.valid_through);
    if (Number.isNaN(dl)) {
      errors.push('Application deadline (valid_through) must be a valid ISO date.');
    } else if (dl < Date.now() - 60_000) {
      errors.push('Application deadline cannot be in the past for new jobs.');
    }
  }

  // Duplicate detection by title + company + city + 30-day similar job warning
  const normKey = `${title.toLowerCase()}|${companyId}|${cityId}`;
  const thirtyDaysMs = 30 * 86_400_000;
  for (const ex of existingJobs) {
    if (options.ignoreId && ex.id === options.ignoreId) continue;
    const exKey = `${String(ex.title || '').trim().toLowerCase()}|${ex.company_id}|${ex.city_id}`;
    if (exKey === normKey && ex.status !== 'deleted') {
      errors.push('Duplicate job detected with identical title, company, and city.');
      break;
    }
    if (ex.description_html && descText) {
      const sim = computeTextSimilarity(descText, ex.description_html);
      const postedAt = Date.parse(ex.date_posted || ex.created_at || '');
      const recent30d = !Number.isNaN(postedAt) && Date.now() - postedAt <= thirtyDaysMs;
      if (sim > 0.8) {
        warnings.push(`Description overlaps by ${Math.round(sim * 100)}% with existing job "${ex.title}".`);
      } else if (sim > 0.5 && recent30d) {
        warnings.push(`Similar job "${ex.title}" was posted within the last 30 days.`);
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Verifies real magic bytes for company logo uploads (JPEG, PNG, WebP only; <= 2MB; rejects SVG).
 */
export function validateLogoUpload({ mimeType, bytes, filename = '' }) {
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const mime = String(mimeType || '').toLowerCase();
  if (!allowedMimes.has(mime) || /\.svg$/i.test(filename)) {
    return { ok: false, error: 'Only JPEG, PNG, and WebP images are accepted (SVG rejected).' };
  }
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (buf.byteLength === 0) return { ok: false, error: 'Empty image file.' };
  if (buf.byteLength > 2 * 1024 * 1024) return { ok: false, error: 'Logo exceeds 2MB maximum size.' };

  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp =
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;

  if (mime === 'image/jpeg' && !isJpeg) return { ok: false, error: 'MIME mismatch: file bytes are not a valid JPEG.' };
  if (mime === 'image/png' && !isPng) return { ok: false, error: 'MIME mismatch: file bytes are not a valid PNG.' };
  if (mime === 'image/webp' && !isWebp) return { ok: false, error: 'MIME mismatch: file bytes are not a valid WebP.' };

  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp';
  return { ok: true, ext };
}

/**
 * RBAC check for /admin/jobs roles: admin | editor | viewer.
 * Admin: full access (including delete & user management).
 * Editor: view, create, update, publish, expire, import, upload_logo.
 * Viewer: read-only (403 on all uploads/mutations).
 */
export function hasStaffPermission(role, action) {
  const r = String(role || '').toLowerCase();
  if (r === 'admin') return true;
  if (r === 'editor') {
    return ['view', 'create', 'update', 'publish', 'expire', 'import', 'upload_logo'].includes(action);
  }
  if (r === 'viewer') {
    return action === 'view';
  }
  return false;
}

/**
 * Checks whether a job is expired (either status === 'expired' or valid_through in the past).
 */
export function isJobExpired(job) {
  if (!job) return true;
  if (job.status === 'expired') return true;
  if (job.valid_through) {
    const t = Date.parse(job.valid_through);
    if (!Number.isNaN(t) && t < Date.now()) return true;
  }
  return false;
}

/**
 * Generates Google Rich Results compliant JobPosting JSON-LD schema.
 * Returns null for expired or non-published jobs (never emits schema for expired/draft jobs).
 */
export function buildJobPostingJsonLd(job, company) {
  if (!job || job.status !== 'published' || isJobExpired(job)) return null;

  const employmentType = EMPLOYMENT_TYPE_MAP[slugify(job.job_type_slug || job.job_type_name || 'full-time')] || 'FULL_TIME';
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: sanitizeJobHtml(
      [job.description_html, job.responsibilities_html, job.requirements_html, job.benefits_html].filter(Boolean).join('\n')
    ),
    identifier: {
      '@type': 'PropertyValue',
      name: company?.name || job.company_name || 'ToolVerse Employer',
      value: job.external_id || job.id,
    },
    datePosted: job.date_posted || job.published_at || job.created_at,
    employmentType,
    hiringOrganization: {
      '@type': 'Organization',
      name: company?.name || job.company_name,
      ...(company?.website ? { sameAs: company.website } : {}),
      ...(company?.logo_url ? { logo: company.logo_url } : {}),
    },
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        ...(job.address ? { streetAddress: job.address } : {}),
        addressLocality: job.city_name,
        ...(job.province_name ? { addressRegion: job.province_name } : {}),
        ...(job.postal_code ? { postalCode: job.postal_code } : {}),
        addressCountry: job.country_iso2 || job.country_name,
      },
    },
    directApply: job.application_method === 'internal',
  };

  if (job.valid_through) schema.validThrough = job.valid_through;
  if (job.is_remote) {
    schema.jobLocationType = 'TELECOMMUTE';
    schema.applicantLocationRequirements = {
      '@type': 'Country',
      name: job.country_name || 'Global',
    };
  }
  if (job.education_requirements) schema.educationRequirements = job.education_requirements;
  if (job.experience_requirements) schema.experienceRequirements = job.experience_requirements;

  // Include baseSalary ONLY when real salary data exists and is marked visible
  if (job.is_salary_visible && (job.salary_min != null || job.salary_max != null) && job.salary_currency) {
    schema.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: job.salary_currency,
      value: {
        '@type': 'QuantitativeValue',
        ...(job.salary_min != null ? { minValue: Number(job.salary_min) } : {}),
        ...(job.salary_max != null ? { maxValue: Number(job.salary_max) } : {}),
        unitText: job.salary_period || 'YEAR',
      },
    };
  }

  return schema;
}

export function buildBreadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildCompanyJsonLd(company) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: company.name,
    url: `${SITE_ORIGIN}/companies/${company.slug}`,
    ...(company.website ? { sameAs: [company.website] } : {}),
    ...(company.logo_url ? { logo: company.logo_url } : {}),
    ...(company.description ? { description: company.description } : {}),
  };
}

/**
 * Parses and validates staff bulk CSV uploads (<=5MB, <=1,000 rows) with row-level error reporting.
 * Supports both friendly column names (company_name, country, city, description, show_salary)
 * and ID columns (company_id, country_id, city_id).
 */
export function parseAndValidateJobCsv(csvText, existingJobs = []) {
  const raw = String(csvText || '');
  if (new TextEncoder().encode(raw).byteLength > 5 * 1024 * 1024) {
    return { totalRows: 0, validRows: [], errors: [{ row: 0, title: '', errors: ['CSV file exceeds 5MB maximum size.'] }] };
  }
  const lines = raw.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) {
    return { totalRows: 0, validRows: [], errors: [{ row: 0, title: '', errors: ['CSV must include a header row and at least one job row.'] }] };
  }
  if (lines.length - 1 > 1000) {
    return { totalRows: lines.length - 1, validRows: [], errors: [{ row: 0, title: '', errors: ['CSV exceeds 1,000 rows maximum per batch.'] }] };
  }

  const splitCsvLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const validRows = [];
  const errors = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const rec = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? '';
    });

    const companyVal = rec.company_id || rec.company_name || '';
    const countryVal = rec.country_id || rec.country || '';
    const provinceVal = rec.province_id || rec.province || null;
    const cityVal = rec.city_id || rec.city || '';
    const showSal = rec.is_salary_visible || rec.show_salary || '';

    const payload = {
      external_id: rec.external_id || null,
      title: rec.title,
      company_id: companyVal,
      company_name: rec.company_name || companyVal,
      company_website: rec.company_website || null,
      company_logo_url: rec.company_logo_url || null,
      category_id: rec.category_id || rec.category || 'cat-eng',
      job_type_id: rec.job_type_id || rec.job_type || 'jt-ft',
      experience_level_id: rec.experience_level_id || rec.experience_level || 'exp-mid',
      country_id: countryVal,
      province_id: provinceVal,
      city_id: cityVal,
      address: rec.address || null,
      postal_code: rec.postal_code || null,
      is_remote: rec.is_remote === 'true' || rec.is_remote === '1' ? 1 : 0,
      is_hybrid: rec.is_hybrid === 'true' || rec.is_hybrid === '1' ? 1 : 0,
      description_html: sanitizeJobHtml(rec.description_html || rec.description || ''),
      responsibilities_html: sanitizeJobHtml(rec.responsibilities_html || rec.responsibilities || ''),
      requirements_html: sanitizeJobHtml(rec.requirements_html || rec.requirements || ''),
      benefits_html: sanitizeJobHtml(rec.benefits_html || rec.benefits || ''),
      skills: rec.skills || '',
      education_requirements: rec.education_requirements || rec.education || null,
      experience_requirements: rec.experience_requirements || rec.experience || null,
      salary_min: rec.salary_min ? Number(rec.salary_min) : null,
      salary_max: rec.salary_max ? Number(rec.salary_max) : null,
      salary_currency: rec.salary_currency || null,
      salary_period: (rec.salary_period || 'YEAR').toUpperCase(),
      is_salary_visible: showSal === 'true' || showSal === '1' ? 1 : 0,
      vacancies: Number(rec.vacancies) || 1,
      application_method: rec.application_method || 'external',
      apply_url: rec.apply_url || null,
      apply_email: rec.apply_email || null,
      contact_email: rec.contact_email || null,
      date_posted: rec.date_posted || null,
      valid_through: rec.valid_through || null,
      status: rec.status === 'published' ? 'published' : 'draft',
    };

    const check = validateJobPayload(payload, [...existingJobs, ...validRows], { isNew: !payload.external_id });
    if (!check.ok) {
      errors.push({ row: i + 1, title: payload.title || '(missing)', errors: check.errors });
    } else {
      validRows.push({ ...payload, _row: i + 1, _warnings: check.warnings });
    }
  }

  return { totalRows: lines.length - 1, validRows, errors };
}

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Edge SSR HTML generator for active job detail pages.
 * Injects unique title, meta description, canonical, OG/Twitter tags, BreadcrumbList & JobPosting JSON-LD
 * directly into the HTTP response (never relying on client-side JS for crawlers).
 */
export function renderJobDetailEdgeHtml(job, company, similarJobs = []) {
  const canonical = job.canonical_url || buildJobCanonicalUrl(job);
  const title =
    job.seo_title ||
    `${job.title} at ${company?.name || job.company_name} in ${job.city_name}, ${job.country_name} | ToolVerse Jobs`;
  const plainDesc = stripHtmlToText(job.description_html).slice(0, 155);
  const metaDesc =
    job.seo_description ||
    plainDesc ||
    `Apply for ${job.title} at ${company?.name || job.company_name} in ${job.city_name}, ${job.country_name}.`;

  const jobSchema = buildJobPostingJsonLd(job, company);
  const breadcrumbSchema = buildBreadcrumbJsonLd([
    { name: 'Home', url: SITE_ORIGIN },
    { name: 'Jobs', url: `${SITE_ORIGIN}/jobs` },
    { name: `${job.city_name}, ${job.country_name}`, url: `${SITE_ORIGIN}/jobs/${job.country_slug}/${job.city_slug}` },
    { name: job.title, url: canonical },
  ]);

  const schemasHtml = [jobSchema, breadcrumbSchema]
    .filter(Boolean)
    .map((s) => `<script type="application/ld+json">${JSON.stringify(s)}</script>`)
    .join('\n  ');

  const similarHtml = similarJobs
    .slice(0, 5)
    .map(
      (s) =>
        `<li><a href="${escapeAttr(buildJobCanonicalUrl(s))}">${escapeAttr(s.title)} — ${escapeAttr(s.city_name)}</a></li>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeAttr(title)}</title>
  <meta name="description" content="${escapeAttr(metaDesc)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${escapeAttr(canonical)}" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${escapeAttr(title)}" />
  <meta property="og:description" content="${escapeAttr(metaDesc)}" />
  <meta property="og:url" content="${escapeAttr(canonical)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeAttr(title)}" />
  <meta name="twitter:description" content="${escapeAttr(metaDesc)}" />
  ${schemasHtml}
</head>
<body>
  <main style="max-width:860px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#0f172a">
    <nav aria-label="Breadcrumb"><a href="/jobs">Jobs</a> / <a href="/jobs/${escapeAttr(job.country_slug)}/${escapeAttr(job.city_slug)}">${escapeAttr(job.city_name)}, ${escapeAttr(job.country_name)}</a> / <span>${escapeAttr(job.title)}</span></nav>
    <h1>${escapeAttr(job.title)}</h1>
    <p><strong>${escapeAttr(company?.name || job.company_name)}</strong> · ${escapeAttr(job.city_name)}, ${escapeAttr(job.country_name)} · ${escapeAttr(job.job_type_name || 'Full-Time')}${job.is_remote ? ' · Remote' : ''}</p>
    <p><small>Posted: ${escapeAttr(job.date_posted || job.published_at || '')}${job.valid_through ? ` · Deadline: ${escapeAttr(job.valid_through)}` : ''} · Updated: ${escapeAttr(job.updated_at || '')}</small></p>
    <section><h2>Job Description</h2>${sanitizeJobHtml(job.description_html)}</section>
    ${job.responsibilities_html ? `<section><h2>Responsibilities</h2>${sanitizeJobHtml(job.responsibilities_html)}</section>` : ''}
    ${job.requirements_html ? `<section><h2>Requirements</h2>${sanitizeJobHtml(job.requirements_html)}</section>` : ''}
    ${job.benefits_html ? `<section><h2>Benefits</h2>${sanitizeJobHtml(job.benefits_html)}</section>` : ''}
    ${similarHtml ? `<section><h2>Similar Jobs</h2><ul>${similarHtml}</ul></section>` : ''}
  </main>
</body>
</html>`;
}

