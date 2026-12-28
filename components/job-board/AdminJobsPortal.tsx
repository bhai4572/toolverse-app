'use client';

import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Plus, ShieldCheck, Upload } from 'lucide-react';
import { buildJobPostingJsonLd, parseAndValidateJobCsv, validateJobPayload } from '@/lib/job-board/core.js';

const CSV_TEMPLATE = [
  'external_id,title,company_id,category_id,job_type_id,experience_level_id,country_id,province_id,city_id,is_remote,description_html,responsibilities_html,requirements_html,skills,salary_min,salary_max,salary_currency,salary_period,is_salary_visible,application_method,apply_url,valid_through,status',
  'EXT-1001,"Senior Backend Engineer",comp-1,cat-eng,jt-ft,exp-senior,c-pk,p-pk-pb,city-lahore,true,"<p>Build scalable Cloudflare Workers and D1 APIs for global web utilities.</p>","<ul><li>Design SQL schemas</li><li>Maintain 99.9% uptime</li></ul>","<ul><li>4+ years TypeScript/Node.js</li></ul>","TypeScript,SQL,Cloudflare",300000,450000,PKR,MONTH,true,external,https://example.com/apply/1001,2027-06-30T23:59:59Z,draft',
].join('\n');

export default function AdminJobsPortal() {
  const [token, setToken] = useState('');
  const [role, setRole] = useState<'admin' | 'editor' | 'viewer'>('admin');
  const [loaded, setLoaded] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);

  // 7-section Job Form state
  const [form, setForm] = useState({
    title: '',
    company_id: '',
    category_id: 'cat-eng',
    job_type_id: 'jt-ft',
    experience_level_id: 'exp-mid',
    vacancies: 1,
    country_id: 'c-pk',
    province_id: 'p-pk-pb',
    city_id: 'city-lahore',
    address: '',
    postal_code: '',
    is_remote: false,
    is_hybrid: false,
    salary_min: '',
    salary_max: '',
    salary_currency: 'USD',
    salary_period: 'YEAR',
    is_salary_visible: false,
    description_html: '',
    responsibilities_html: '',
    requirements_html: '',
    benefits_html: '',
    skills: '',
    education_requirements: '',
    experience_requirements: '',
    application_method: 'external',
    apply_url: '',
    apply_email: '',
    contact_email: '',
    valid_through: '',
    seo_title: '',
    seo_description: '',
    status: 'draft',
    is_featured: false,
    is_urgent: false,
  });

  const [csvText, setCsvText] = useState('');
  const csvPreview = useMemo(() => (csvText.trim() ? parseAndValidateJobCsv(csvText, jobs) : null), [csvText, jobs]);
  const liveValidation = useMemo(() => validateJobPayload(form, jobs, { isNew: true }), [form, jobs]);
  const schemaPreview = useMemo(
    () =>
      buildJobPostingJsonLd(
        {
          ...form,
          id: 'preview-id',
          status: 'published',
          date_posted: new Date().toISOString(),
          company_name: companies.find((c) => c.id === form.company_id)?.name || 'Company Name',
          city_name: form.city_id,
          country_name: form.country_id,
        },
        companies.find((c) => c.id === form.company_id)
      ),
    [form, companies]
  );

  function authHeaders(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json', 'X-Staff-Role': role };
    if (token.trim()) h.Authorization = `Bearer ${token.trim()}`;
    return h;
  }

  async function loadDashboard() {
    setStatusMsg('Loading staff dashboard...');
    try {
      const res = await fetch('/api/admin/jobs', { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDashboard(data.dashboard);
      setJobs(data.jobs || []);
      setCompanies(data.companies || []);
      setLoaded(true);
      setStatusMsg(`Authenticated as ${data.staff?.email} (${data.staff?.role}).`);
    } catch (err: any) {
      setStatusMsg(err?.message || 'Staff authentication failed.');
    }
  }

  async function createJob(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg('Saving job...');
    const res = await fetch('/api/admin/jobs', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'create', ...form }),
    });
    const data = await res.json();
    if (res.ok) {
      setStatusMsg(`Job saved (${data.status}): ${data.canonical_url}`);
      loadDashboard();
    } else {
      setStatusMsg((data.errors || [data.error]).join(' | '));
    }
  }

  async function runJobAction(id: string, action: 'publish' | 'expire' | 'delete') {
    const res = await fetch('/api/admin/jobs', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action, id }),
    });
    const data = await res.json();
    setStatusMsg(res.ok ? `Action "${action}" completed for ${id}.` : data.error || 'Action failed.');
    if (res.ok) loadDashboard();
  }

  async function runCsvImport() {
    if (!csvText.trim()) return;
    setStatusMsg('Importing valid CSV rows...');
    const res = await fetch('/api/admin/jobs', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'import_csv', filename: 'staff-upload.csv', csvText }),
    });
    const data = await res.json();
    setStatusMsg(
      res.ok
        ? `Imported ${data.successRows}/${data.totalRows} rows (${data.failedRows} rejected).`
        : data.error || 'CSV import failed.'
    );
    if (res.ok) loadDashboard();
  }

  function downloadTemplate() {
    const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'toolverse-jobs-staff-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 py-4">
      <header className="p-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-brand-600" /> Staff Job Board Admin Portal
          </h1>
          <p className="text-xs text-slate-500">Protected by Cloudflare Access / Staff Bearer Auth with RBAC &amp; full audit logging.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Staff Bearer token (if not via CF Access)"
            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent"
          />
          <select value={role} onChange={(e) => setRole(e.target.value as any)} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
            <option value="admin">Admin</option>
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </select>
          <button type="button" onClick={loadDashboard} className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold">
            Connect Staff Portal
          </button>
        </div>
      </header>

      {statusMsg && <p className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold">{statusMsg}</p>}

      {loaded && dashboard && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Active Jobs</p><p className="text-2xl font-extrabold">{dashboard.activeJobs}</p></div>
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Expiring (7d)</p><p className="text-2xl font-extrabold">{dashboard.expiringIn7Days}</p></div>
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Pending Review</p><p className="text-2xl font-extrabold">{dashboard.pendingReview}</p></div>
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Drafts</p><p className="text-2xl font-extrabold">{dashboard.draftJobs}</p></div>
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Apply Clicks</p><p className="text-2xl font-extrabold">{dashboard.totalClicks}</p></div>
        </div>
      )}

      {/* 7-Section Create Job Form */}
      <form onSubmit={createJob} className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5 text-xs">
        <h2 className="text-base font-bold flex items-center gap-2"><Plus className="w-4 h-4" /> Create / Publish Job</h2>

        <div className="grid sm:grid-cols-3 gap-3">
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Job Title (specific role)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
          <input required value={form.company_id} onChange={(e) => setForm({ ...form, company_id: e.target.value })} placeholder="Company ID" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
          <select value={form.application_method} onChange={(e) => setForm({ ...form, application_method: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
            <option value="external">External Apply URL</option>
            <option value="internal">Internal Apply Form</option>
            <option value="email">Email Apply</option>
          </select>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <input value={form.apply_url} onChange={(e) => setForm({ ...form, apply_url: e.target.value })} placeholder="Apply URL (https://...)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
          <input value={form.apply_email} onChange={(e) => setForm({ ...form, apply_email: e.target.value })} placeholder="Apply Email (if email method)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
          <input type="date" value={form.valid_through} onChange={(e) => setForm({ ...form, valid_through: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
        </div>

        <textarea rows={4} value={form.description_html} onChange={(e) => setForm({ ...form, description_html: e.target.value })} placeholder="Job Description (150+ words recommended; HTML sanitized automatically)" className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
        <div className="grid sm:grid-cols-2 gap-3">
          <textarea rows={3} value={form.responsibilities_html} onChange={(e) => setForm({ ...form, responsibilities_html: e.target.value })} placeholder="Responsibilities (required if no requirements)" className="p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
          <textarea rows={3} value={form.requirements_html} onChange={(e) => setForm({ ...form, requirements_html: e.target.value })} placeholder="Requirements" className="p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
        </div>

        {liveValidation.warnings.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
            {liveValidation.warnings.map((w, i) => <p key={i}>Warning: {w}</p>)}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
            <option value="draft">Save as Draft</option>
            <option value="published">Publish Immediately (Admin)</option>
          </select>
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-brand-600 text-white font-bold">Save Job</button>
        </div>

        {schemaPreview && (
          <details className="pt-2">
            <summary className="cursor-pointer font-semibold text-slate-500">Live JobPosting Schema Preview (JSON-LD)</summary>
            <pre className="mt-2 p-3 rounded-xl bg-slate-950 text-emerald-300 overflow-x-auto text-[11px]">
              {JSON.stringify(schemaPreview, null, 2)}
            </pre>
          </details>
        )}
      </form>

      {/* Staff Bulk CSV Upload */}
      <section className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold flex items-center gap-2"><FileSpreadsheet className="w-4 h-4" /> Staff Bulk CSV Upload</h2>
          <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold">
            <Download className="w-3.5 h-3.5" /> Download CSV Template
          </button>
        </div>
        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Paste staff CSV rows here to preview row-level validation before importing..."
          className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent font-mono"
        />
        {csvPreview && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 space-y-1">
            <p className="font-bold">Preview: {csvPreview.validRows.length} valid / {csvPreview.errors.length} invalid (of {csvPreview.totalRows} rows)</p>
            {csvPreview.errors.map((err: any, i: number) => (
              <p key={i} className="text-red-600">Row {err.row} ({err.title}): {err.errors.join('; ')}</p>
            ))}
          </div>
        )}
        <button type="button" onClick={runCsvImport} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-600 text-white font-bold">
          <Upload className="w-4 h-4" /> Import Valid Rows
        </button>
      </section>

      {/* Managed Job List */}
      {jobs.length > 0 && (
        <section className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs">
          <h2 className="text-base font-bold">Managed Jobs ({jobs.length})</h2>
          <div className="space-y-2">
            {jobs.map((j) => (
              <div key={j.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold">{j.title} <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{j.status}</span></p>
                  <p className="text-slate-500">{j.company_name} · {j.city_name}, {j.country_name}</p>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => runJobAction(j.id, 'publish')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold">Publish</button>
                  <button type="button" onClick={() => runJobAction(j.id, 'expire')} className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold">Expire (410)</button>
                  <button type="button" onClick={() => runJobAction(j.id, 'delete')} className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-bold">Delete</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

