import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  buildJobCanonicalUrl,
  buildJobPostingJsonLd,
  buildUniqueJobSlug,
  hasStaffPermission,
  parseAndValidateJobCsv,
  renderJobDetailEdgeHtml,
  sanitizeJobHtml,
  validateJobPayload,
  validateLogoUpload,
} from '../lib/job-board/core.js';
import { onRequestGet as jobDetailApiGet } from '../functions/api/jobs/[id].js';
import { onRequestGet as jobEdgeSsrGet } from '../functions/jobs/[country]/[city]/[slugId].js';
import { onRequestGet as sitemapGet } from '../functions/sitemaps/[name].js';
import { onRequestPost as adminJobsPost } from '../functions/api/admin/jobs.js';
import { onRequestPut as adminJobPut } from '../functions/api/admin/jobs/[id].js';
import { onRequestPost as adminImportPost } from '../functions/api/admin/jobs/import.js';
import { onRequestGet as adminImportBatchGet } from '../functions/api/admin/jobs/import/[batchId].js';
import { onRequestGet as adminLocationsGet } from '../functions/api/admin/locations.js';

function createJobMockD1(seedJobs: any[] = []) {
  const jobs = [...seedJobs];
  const auditLogs: any[] = [];
  const batches: any[] = [];

  return {
    jobs,
    auditLogs,
    batches,
    prepare(sql: string) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      let binds: any[] = [];
      const stmt = {
        bind(...args: any[]) {
          binds = args;
          return stmt;
        },
        async first() {
          if (norm.includes('FROM jobs j') && norm.includes('WHERE j.id = ?')) {
            return jobs.find((j) => j.id === binds[0] || j.id === binds[1] || j.slug === binds[2] || j.slug === binds[1]) || null;
          }
          if (norm.includes('FROM job_import_batches WHERE id = ?')) {
            return batches.find((b) => b.id === binds[0]) || null;
          }
          if (norm.includes('FROM jobs WHERE id = ?')) {
            return jobs.find((j) => j.id === binds[0]) || null;
          }
          return null;
        },
        async all() {
          if (norm.includes("WHERE j.status = 'published'") && norm.includes('valid_through')) {
            return {
              results: jobs.filter(
                (j) =>
                  j.status === 'published' &&
                  (!j.valid_through || Date.parse(j.valid_through) >= Date.now())
              ),
            };
          }
          if (norm.includes("WHERE status != 'deleted'")) {
            return { results: jobs.filter((j) => j.status !== 'deleted') };
          }
          if (norm.includes('FROM jobs j')) {
            return { results: jobs.filter((j) => j.status === 'published') };
          }
          return { results: [] };
        },
        async run() {
          if (norm.startsWith('INSERT INTO jobs')) {
            jobs.push({
              id: binds[0],
              title: binds[1],
              slug: binds[2],
              company_id: binds[3],
              country_id: binds[7],
              city_id: binds[9],
              status: binds[33],
              canonical_url: binds[38],
              country_slug: 'pakistan',
              city_slug: 'lahore',
              updated_at: new Date().toISOString(),
            });
          } else if (norm.startsWith("UPDATE jobs SET status = 'published'")) {
            const j = jobs.find((x) => x.id === binds[3]);
            if (j) j.status = 'published';
          } else if (norm.startsWith("UPDATE jobs SET status = 'expired'")) {
            const j = jobs.find((x) => x.id === binds[1]);
            if (j) j.status = 'expired';
          } else if (norm.startsWith('INSERT INTO audit_logs')) {
            auditLogs.push({ user_id: binds[1], action: binds[2], entity_id: binds[4] });
          } else if (norm.startsWith('INSERT INTO job_import_batches')) {
            batches.push({
              id: binds[0],
              filename: binds[1],
              total_rows: binds[2],
              success_rows: binds[3],
              failed_rows: binds[4],
              error_report: binds[5],
            });
          } else if (norm.startsWith('UPDATE jobs SET title = ?')) {
            const j = jobs.find((x) => x.id === binds[37]);
            if (j) {
              j.title = binds[0];
              j.status = binds[31];
            }
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
}

const SAMPLE_PUBLISHED_JOB = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Senior Full-Stack Engineer',
  slug: 'senior-full-stack-engineer-acme',
  company_id: 'comp-1',
  company_name: 'Acme Cloud',
  company_slug: 'acme-cloud',
  company_website: 'https://acme.example.com',
  category_id: 'cat-eng',
  job_type_name: 'Full-Time',
  job_type_slug: 'full-time',
  experience_level_name: 'Senior',
  country_id: 'c-pk',
  country_name: 'Pakistan',
  country_slug: 'pakistan',
  country_iso2: 'PK',
  province_name: 'Punjab',
  city_id: 'city-lahore',
  city_name: 'Lahore',
  city_slug: 'lahore',
  is_remote: 1,
  description_html: '<p>Build reliable TypeScript and Cloudflare D1 web applications.</p>',
  responsibilities_html: '<ul><li>Design APIs</li></ul>',
  requirements_html: '<ul><li>5+ years TypeScript</li></ul>',
  salary_min: 350000,
  salary_max: 500000,
  salary_currency: 'PKR',
  salary_period: 'MONTH',
  is_salary_visible: 1,
  application_method: 'external',
  apply_url: 'https://acme.example.com/jobs/1',
  date_posted: '2026-12-01T00:00:00Z',
  valid_through: '2028-12-31T23:59:59Z',
  status: 'published',
  updated_at: '2026-12-28T00:00:00Z',
};

describe('ToolVerse Production Job Board', () => {
  it('1. Admin creates and publishes a job with audit logging', async () => {
    const db = createJobMockD1();
    const req = new Request('https://toolverse.baby/api/admin/jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer secret-staff-token',
        'X-Staff-Role': 'admin',
      },
      body: JSON.stringify({
        action: 'create',
        title: 'Cloudflare Workers Engineer',
        company_id: 'comp-1',
        country_id: 'c-pk',
        country_slug: 'pakistan',
        city_id: 'city-lahore',
        city_slug: 'lahore',
        description_html: '<p>Build global edge APIs on Cloudflare Workers and D1.</p>',
        responsibilities_html: '<ul><li>Own edge latency</li></ul>',
        application_method: 'external',
        apply_url: 'https://acme.example.com/apply',
        status: 'published',
      }),
    });
    const res = await adminJobsPost({ request: req, env: { JOB_BOARD_DB: db, JOB_ADMIN_TOKEN: 'secret-staff-token' } });
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.status).toBe('published');
    expect(db.auditLogs.length).toBe(1);
    expect(db.auditLogs[0].action).toBe('create');
  });

  it('2. Draft jobs are never publicly visible (HTTP 404 on API and Edge SSR)', async () => {
    const draftJob = { ...SAMPLE_PUBLISHED_JOB, id: 'draft-1', status: 'draft' };
    const db = createJobMockD1([draftJob]);

    const apiRes = await jobDetailApiGet({ params: { id: 'draft-1' }, env: { JOB_BOARD_DB: db } });
    expect(apiRes.status).toBe(404);

    const ssrRes = await jobEdgeSsrGet({ params: { country: 'pakistan', city: 'lahore', slugId: 'draft-1' }, env: { JOB_BOARD_DB: db } });
    expect(ssrRes.status).toBe(404);
  });

  it('3. Expired jobs return HTTP 410 and emit zero JobPosting schema', async () => {
    const expiredJob = { ...SAMPLE_PUBLISHED_JOB, id: 'exp-1', status: 'expired' };
    const db = createJobMockD1([expiredJob]);

    const apiRes = await jobDetailApiGet({ params: { id: 'exp-1' }, env: { JOB_BOARD_DB: db } });
    expect(apiRes.status).toBe(410);

    const ssrRes = await jobEdgeSsrGet({ params: { country: 'pakistan', city: 'lahore', slugId: 'exp-1' }, env: { JOB_BOARD_DB: db } });
    expect(ssrRes.status).toBe(410);
    expect(buildJobPostingJsonLd(expiredJob, { name: 'Acme Cloud' })).toBeNull();
  });

  it('4. Generates unique job slugs when duplicates exist', () => {
    const s1 = buildUniqueJobSlug('Backend Engineer', 'Acme', []);
    const s2 = buildUniqueJobSlug('Backend Engineer', 'Acme', [s1]);
    const s3 = buildUniqueJobSlug('Backend Engineer', 'Acme', [s1, s2]);
    expect(s1).toBe('backend-engineer-acme');
    expect(s2).toBe('backend-engineer-acme-2');
    expect(s3).toBe('backend-engineer-acme-3');
  });

  it('5. Detects duplicates (title + company + city), blocks generic titles, and validates salary/deadline', () => {
    const genericCheck = validateJobPayload({
      title: 'Job Available',
      company_id: 'comp-1',
      country_id: 'c-pk',
      city_id: 'city-lahore',
      description_html: '<p>Apply now</p>',
      responsibilities_html: '<p>Tasks</p>',
      application_method: 'internal',
    });
    expect(genericCheck.ok).toBe(false);
    expect(genericCheck.errors.some((e) => e.includes('Generic job title'))).toBe(true);

    const dupCheck = validateJobPayload(
      {
        title: SAMPLE_PUBLISHED_JOB.title,
        company_id: SAMPLE_PUBLISHED_JOB.company_id,
        country_id: SAMPLE_PUBLISHED_JOB.country_id,
        city_id: SAMPLE_PUBLISHED_JOB.city_id,
        description_html: '<p>Same role</p>',
        responsibilities_html: '<p>Same</p>',
        application_method: 'internal',
        salary_min: 5000,
        salary_max: 2000,
        valid_through: '2020-01-01T00:00:00Z',
      },
      [SAMPLE_PUBLISHED_JOB]
    );
    expect(dupCheck.ok).toBe(false);
    expect(dupCheck.errors.some((e) => e.includes('Duplicate job'))).toBe(true);
    expect(dupCheck.errors.some((e) => e.includes('Salary minimum cannot exceed'))).toBe(true);
    expect(dupCheck.errors.some((e) => e.includes('cannot be in the past'))).toBe(true);
  });

  it('6. Validates CSV bulk import with row-level errors and rejects invalid rows', () => {
    const csv = [
      'external_id,title,company_id,country_id,city_id,description_html,responsibilities_html,application_method,apply_url',
      'EXT-1,Frontend Engineer,comp-1,c-pk,city-lahore,<p>Build React apps</p>,<ul><li>Ship UI</li></ul>,external,https://acme.example.com/1',
      'EXT-2,Job Available,comp-1,c-pk,city-lahore,<p>Bad</p>,,external,not-a-url',
    ].join('\n');
    const result = parseAndValidateJobCsv(csv, []);
    expect(result.totalRows).toBe(2);
    expect(result.validRows.length).toBe(1);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].row).toBe(3);
  });

  it('7. Verifies logo upload magic bytes (accepts real PNG, rejects fake PNG & SVG & >2MB)', () => {
    const realPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(validateLogoUpload({ mimeType: 'image/png', bytes: realPng, filename: 'logo.png' }).ok).toBe(true);

    const fakePng = new TextEncoder().encode('<svg onload=alert(1)></svg>');
    expect(validateLogoUpload({ mimeType: 'image/png', bytes: fakePng, filename: 'logo.png' }).ok).toBe(false);
    expect(validateLogoUpload({ mimeType: 'image/svg+xml', bytes: fakePng, filename: 'logo.svg' }).ok).toBe(false);

    const huge = new Uint8Array(2 * 1024 * 1024 + 10);
    huge.set(realPng, 0);
    expect(validateLogoUpload({ mimeType: 'image/png', bytes: huge, filename: 'big.png' }).ok).toBe(false);
  });

  it('8. Builds valid JobPosting JSON-LD with required fields, TELECOMMUTE remote, and honest salary', () => {
    const schema = buildJobPostingJsonLd(SAMPLE_PUBLISHED_JOB, {
      name: SAMPLE_PUBLISHED_JOB.company_name,
      website: SAMPLE_PUBLISHED_JOB.company_website,
    });
    expect(schema).not.toBeNull();
    expect(schema!['@type']).toBe('JobPosting');
    expect(schema!.title).toBe('Senior Full-Stack Engineer');
    expect(schema!.datePosted).toBe('2026-12-01T00:00:00Z');
    expect(schema!.hiringOrganization.name).toBe('Acme Cloud');
    expect(schema!.jobLocation.address.addressLocality).toBe('Lahore');
    expect(schema!.jobLocationType).toBe('TELECOMMUTE');
    expect(schema!.baseSalary?.currency).toBe('PKR');

    // No salary invented when is_salary_visible = 0
    const noSalarySchema = buildJobPostingJsonLd({ ...SAMPLE_PUBLISHED_JOB, is_salary_visible: 0 }, { name: 'Acme Cloud' });
    expect(noSalarySchema!.baseSalary).toBeUndefined();
  });

  it('9. Sitemap /sitemaps/jobs-1.xml includes active jobs and excludes expired & draft jobs', async () => {
    const expired = { ...SAMPLE_PUBLISHED_JOB, id: 'exp-2', slug: 'old-role', status: 'expired' };
    const draft = { ...SAMPLE_PUBLISHED_JOB, id: 'drf-2', slug: 'draft-role', status: 'draft' };
    const db = createJobMockD1([SAMPLE_PUBLISHED_JOB, expired, draft]);

    const res = await sitemapGet({ params: { name: 'jobs-1.xml' }, env: { JOB_BOARD_DB: db } });
    const xml = await res.text();
    expect(res.status).toBe(200);
    expect(xml).toContain(buildJobCanonicalUrl(SAMPLE_PUBLISHED_JOB));
    expect(xml).not.toContain('old-role');
    expect(xml).not.toContain('draft-role');
  });

  it('10. Canonical URL format and Edge SSR HTML include title, canonical, BreadcrumbList, and JobPosting', () => {
    const canonical = buildJobCanonicalUrl(SAMPLE_PUBLISHED_JOB);
    expect(canonical).toBe(
      'https://toolverse.baby/jobs/pakistan/lahore/senior-full-stack-engineer-acme-11111111-1111-4111-8111-111111111111'
    );
    const html = renderJobDetailEdgeHtml(SAMPLE_PUBLISHED_JOB, { name: 'Acme Cloud' }, []);
    expect(html).toContain('<title>Senior Full-Stack Engineer at Acme Cloud in Lahore, Pakistan | ToolVerse Jobs</title>');
    expect(html).toContain(`<link rel="canonical" href="${canonical}" />`);
    expect(html).toContain('"@type":"JobPosting"');
    expect(html).toContain('"@type":"BreadcrumbList"');
  });

  it('11. Enforces Admin/Editor/Viewer RBAC permissions and blocks unauthenticated staff requests', async () => {
    expect(hasStaffPermission('admin', 'publish')).toBe(true);
    expect(hasStaffPermission('admin', 'delete')).toBe(true);
    expect(hasStaffPermission('editor', 'create')).toBe(true);
    expect(hasStaffPermission('editor', 'publish')).toBe(true);
    expect(hasStaffPermission('editor', 'delete')).toBe(false);
    expect(hasStaffPermission('viewer', 'view')).toBe(true);
    expect(hasStaffPermission('viewer', 'create')).toBe(false);
    expect(hasStaffPermission('viewer', 'import')).toBe(false);

    const db = createJobMockD1();
    const unauthReq = new Request('https://toolverse.baby/api/admin/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create' }),
    });
    const unauthRes = await adminJobsPost({ request: unauthReq, env: { JOB_BOARD_DB: db, JOB_ADMIN_TOKEN: 'secret' } });
    expect(unauthRes.status).toBe(401);
  });

  it('12. Sanitizes XSS payloads in job descriptions', () => {
    const dirty = '<p>Hello</p><script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">Click</a><a href="https://toolverse.baby">Safe</a>';
    const clean = sanitizeJobHtml(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('<p>Hello</p>');
    expect(clean).toContain('href="https://toolverse.baby"');
  });

  it('13. Strict Ad Guardrail: zero ad code modified vs main', () => {
    const diff = execSync('git diff main -- components/ads/', { encoding: 'utf8' });
    expect(diff.trim()).toBe('');
  });

  it('14. Editor can create, publish, and update a job; Viewer receives 403 on upload & import', async () => {
    const db = createJobMockD1();
    const env = { JOB_BOARD_DB: db, JOB_ADMIN_TOKEN: 'staff-key' };

    // Viewer blocked with 403
    const viewerReq = new Request('https://toolverse.baby/api/admin/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-key', 'X-Staff-Role': 'viewer' },
      body: JSON.stringify({ action: 'create', title: 'Test Role' }),
    });
    const viewerRes = await adminJobsPost({ request: viewerReq, env });
    expect(viewerRes.status).toBe(403);

    const viewerImpReq = new Request('https://toolverse.baby/api/admin/jobs/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-key', 'X-Staff-Role': 'viewer', 'CF-Connecting-IP': '198.51.100.1' },
      body: JSON.stringify({ csvText: 'title\nRole' }),
    });
    const viewerImpRes = await adminImportPost({ request: viewerImpReq, env });
    expect(viewerImpRes.status).toBe(403);

    // Editor creates & publishes job
    const edReq = new Request('https://toolverse.baby/api/admin/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-key', 'X-Staff-Role': 'editor' },
      body: JSON.stringify({
        action: 'create',
        title: 'DevOps Platform Engineer',
        company_id: 'comp-1',
        country_id: 'c-pk',
        country_slug: 'pakistan',
        city_id: 'city-lahore',
        city_slug: 'lahore',
        description_html: '<p>Manage Cloudflare edge deployments and observability.</p>',
        responsibilities_html: '<ul><li>Automate CI/CD</li></ul>',
        application_method: 'external',
        apply_url: 'https://acme.example.com/devops',
        status: 'published',
      }),
    });
    const edRes = await adminJobsPost({ request: edReq, env });
    expect(edRes.status).toBe(201);
    const created = await edRes.json();
    expect(created.status).toBe('published');
    expect(created.sitemapStatus).toContain('/sitemaps/jobs-1.xml');

    // Editor updates job via PUT /api/admin/jobs/:id
    const putReq = new Request(`https://toolverse.baby/api/admin/jobs/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-key', 'X-Staff-Role': 'editor' },
      body: JSON.stringify({
        title: 'Senior DevOps Platform Engineer',
        company_id: 'comp-1',
        country_id: 'c-pk',
        country_slug: 'pakistan',
        city_id: 'city-lahore',
        city_slug: 'lahore',
        description_html: '<p>Updated DevOps role managing global edge infrastructure.</p>',
        responsibilities_html: '<ul><li>Lead SRE</li></ul>',
        application_method: 'external',
        apply_url: 'https://acme.example.com/devops',
        status: 'published',
      }),
    });
    const putRes = await adminJobPut({ request: putReq, params: { id: created.id }, env });
    expect(putRes.status).toBe(200);
  });

  it('15. Country -> Province -> City cascade works via GET /api/admin/locations', async () => {
    const locDb = {
      prepare(sql: string) {
        let binds: any[] = [];
        return {
          bind(...a: any[]) {
            binds = a;
            return this;
          },
          async all() {
            if (sql.includes('FROM countries')) return { results: [{ id: 'c-pk', name: 'Pakistan', slug: 'pakistan' }] };
            if (sql.includes('FROM provinces')) {
              const all = [
                { id: 'p-pk-pb', country_id: 'c-pk', name: 'Punjab', slug: 'punjab' },
                { id: 'p-us-ca', country_id: 'c-us', name: 'California', slug: 'california' },
              ];
              return { results: binds[0] ? all.filter((p) => p.country_id === binds[0]) : all };
            }
            if (sql.includes('FROM cities')) {
              const all = [
                { id: 'city-lahore', country_id: 'c-pk', province_id: 'p-pk-pb', name: 'Lahore', slug: 'lahore' },
                { id: 'city-karachi', country_id: 'c-pk', province_id: 'p-pk-sd', name: 'Karachi', slug: 'karachi' },
              ];
              return { results: binds[0] ? all.filter((c) => c.province_id === binds[0] || c.country_id === binds[0]) : all };
            }
            return { results: [] };
          },
        };
      },
    };

    const req = new Request('https://toolverse.baby/api/admin/locations?country_id=c-pk&province_id=p-pk-pb');
    const res = await adminLocationsGet({ request: req, env: { JOB_BOARD_DB: locDb } });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.provinces.map((p: any) => p.id)).toEqual(['p-pk-pb']);
    expect(data.cities.map((c: any) => c.id)).toEqual(['city-lahore']);
  });

  it('16. Bulk CSV endpoint imports valid rows only and GET /api/admin/jobs/import/:batchId returns error report', async () => {
    const db = createJobMockD1();
    const env = { JOB_BOARD_DB: db, JOB_ADMIN_TOKEN: 'staff-key' };
    const csvText = [
      'title,company_name,country,province,city,description,responsibilities,application_method,apply_url,status',
      '"QA Automation Engineer","Acme Cloud",c-pk,p-pk-pb,city-lahore,"<p>Write Playwright and Vitest test suites.</p>","<ul><li>Maintain CI</li></ul>",external,https://acme.example.com/qa,published',
      '"Job Available","Acme Cloud",c-pk,p-pk-pb,city-lahore,"<p>Bad row</p>","",external,bad-url,published',
    ].join('\n');

    const postReq = new Request('https://toolverse.baby/api/admin/jobs/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer staff-key', 'X-Staff-Role': 'editor', 'CF-Connecting-IP': '198.51.100.2' },
      body: JSON.stringify({ filename: 'daily-batch.csv', csvText }),
    });
    const postRes = await adminImportPost({ request: postReq, env });
    expect(postRes.status).toBe(201);
    const summary = await postRes.json();
    expect(summary.totalRows).toBe(2);
    expect(summary.imported).toBe(1);
    expect(summary.failed).toBe(1);

    const getReq = new Request(`https://toolverse.baby/api/admin/jobs/import/${summary.batchId}`, {
      headers: { Authorization: 'Bearer staff-key', 'X-Staff-Role': 'editor' },
    });
    const getRes = await adminImportBatchGet({ request: getReq, params: { batchId: summary.batchId }, env });
    expect(getRes.status).toBe(200);
    const batchData = await getRes.json();
    expect(batchData.batch.success_rows).toBe(1);
    expect(batchData.batch.failed_rows).toBe(1);
    expect(batchData.batch.errors.length).toBe(1);
  });
});

