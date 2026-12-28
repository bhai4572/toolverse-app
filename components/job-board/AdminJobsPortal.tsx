'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderTree,
  LayoutDashboard,
  MapPin,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  buildJobCanonicalUrl,
  buildJobPostingJsonLd,
  parseAndValidateJobCsv,
  sanitizeJobHtml,
  slugify,
  stripHtmlToText,
  validateJobPayload,
} from '@/lib/job-board/core.js';

type AdminSubRoute = 'list' | 'new' | 'import' | 'edit' | 'preview';
type NavTab =
  | 'dashboard'
  | 'all-jobs'
  | 'upload-job'
  | 'bulk-import'
  | 'companies'
  | 'categories'
  | 'locations'
  | 'staff-users'
  | 'audit-log';

interface Props {
  subRoute?: AdminSubRoute;
  jobId?: string;
}

const DEFAULT_LOCATIONS = {
  countries: [
    { id: 'c-pk', name: 'Pakistan', iso2: 'PK', slug: 'pakistan' },
    { id: 'c-in', name: 'India', iso2: 'IN', slug: 'india' },
    { id: 'c-us', name: 'United States', iso2: 'US', slug: 'united-states' },
    { id: 'c-gb', name: 'United Kingdom', iso2: 'GB', slug: 'united-kingdom' },
    { id: 'c-ca', name: 'Canada', iso2: 'CA', slug: 'canada' },
    { id: 'c-ae', name: 'United Arab Emirates', iso2: 'AE', slug: 'uae' },
  ],
  provinces: [
    { id: 'p-pk-pb', country_id: 'c-pk', name: 'Punjab', slug: 'punjab' },
    { id: 'p-pk-sd', country_id: 'c-pk', name: 'Sindh', slug: 'sindh' },
    { id: 'p-pk-ict', country_id: 'c-pk', name: 'Islamabad Capital Territory', slug: 'islamabad' },
    { id: 'p-in-ka', country_id: 'c-in', name: 'Karnataka', slug: 'karnataka' },
    { id: 'p-us-ca', country_id: 'c-us', name: 'California', slug: 'california' },
    { id: 'p-gb-ldn', country_id: 'c-gb', name: 'Greater London', slug: 'london' },
    { id: 'p-ca-on', country_id: 'c-ca', name: 'Ontario', slug: 'ontario' },
    { id: 'p-ae-du', country_id: 'c-ae', name: 'Dubai', slug: 'dubai' },
  ],
  cities: [
    { id: 'city-lahore', country_id: 'c-pk', province_id: 'p-pk-pb', name: 'Lahore', slug: 'lahore' },
    { id: 'city-karachi', country_id: 'c-pk', province_id: 'p-pk-sd', name: 'Karachi', slug: 'karachi' },
    { id: 'city-islamabad', country_id: 'c-pk', province_id: 'p-pk-ict', name: 'Islamabad', slug: 'islamabad' },
    { id: 'city-bengaluru', country_id: 'c-in', province_id: 'p-in-ka', name: 'Bengaluru', slug: 'bengaluru' },
    { id: 'city-sf', country_id: 'c-us', province_id: 'p-us-ca', name: 'San Francisco', slug: 'san-francisco' },
    { id: 'city-london', country_id: 'c-gb', province_id: 'p-gb-ldn', name: 'London', slug: 'london' },
    { id: 'city-toronto', country_id: 'c-ca', province_id: 'p-ca-on', name: 'Toronto', slug: 'toronto' },
    { id: 'city-dubai', country_id: 'c-ae', province_id: 'p-ae-du', name: 'Dubai', slug: 'dubai' },
  ],
  categories: [
    { id: 'cat-eng', name: 'Software Engineering', slug: 'software-engineering' },
    { id: 'cat-data', name: 'Data & AI', slug: 'data-ai' },
    { id: 'cat-design', name: 'Design & Product', slug: 'design-product' },
    { id: 'cat-marketing', name: 'Marketing & SEO', slug: 'marketing-seo' },
    { id: 'cat-finance', name: 'Finance & Accounting', slug: 'finance-accounting' },
    { id: 'cat-ops', name: 'Operations & Support', slug: 'operations-support' },
  ],
  jobTypes: [
    { id: 'jt-ft', name: 'Full-Time', slug: 'full-time' },
    { id: 'jt-pt', name: 'Part-Time', slug: 'part-time' },
    { id: 'jt-ct', name: 'Contract', slug: 'contract' },
    { id: 'jt-in', name: 'Internship', slug: 'internship' },
    { id: 'jt-fl', name: 'Freelance', slug: 'freelance' },
  ],
  experienceLevels: [
    { id: 'exp-entry', name: 'Entry Level', slug: 'entry-level' },
    { id: 'exp-mid', name: 'Mid Level', slug: 'mid-level' },
    { id: 'exp-senior', name: 'Senior', slug: 'senior' },
    { id: 'exp-lead', name: 'Lead / Principal', slug: 'lead-principal' },
    { id: 'exp-exec', name: 'Executive', slug: 'executive' },
  ],
};

function initialTabForRoute(subRoute: AdminSubRoute): NavTab {
  if (subRoute === 'new' || subRoute === 'edit' || subRoute === 'preview') return 'upload-job';
  if (subRoute === 'import') return 'bulk-import';
  return 'all-jobs';
}

export default function AdminJobsPortal({ subRoute = 'list', jobId = '' }: Props) {
  const [activeTab, setActiveTab] = useState<NavTab>(() => initialTabForRoute(subRoute));
  const [previewMode, setPreviewMode] = useState(subRoute === 'preview');
  const [token, setToken] = useState('');
  const [role, setRole] = useState<'admin' | 'editor' | 'viewer'>('admin');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [locations, setLocations] = useState<any>(DEFAULT_LOCATIONS);

  // Company inline add
  const [companySearch, setCompanySearch] = useState('');
  const [showAddCompany, setShowAddCompany] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyWebsite, setNewCompanyWebsite] = useState('');

  // Logo upload state
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  // Post-publish confirmation card
  const [publishResult, setPublishResult] = useState<any | null>(null);

  // 8-Section Single Job Form
  const [form, setForm] = useState({
    title: '',
    company_id: '',
    category_id: 'cat-eng',
    job_type_id: 'jt-ft',
    experience_level_id: 'exp-mid',
    vacancies: 1,
    is_urgent: false,
    is_featured: false,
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
    salary_period: 'MONTH',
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
    slug: '',
    seo_title: '',
    seo_description: '',
    schedule_publish_at: '',
    status: 'draft',
  });

  // Bulk CSV Import state
  const [csvFilename, setCsvFilename] = useState('upload.csv');
  const [csvText, setCsvText] = useState('');
  const [csvFileError, setCsvFileError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importSummary, setImportSummary] = useState<any | null>(null);

  useEffect(() => {
    setActiveTab(initialTabForRoute(subRoute));
    setPreviewMode(subRoute === 'preview');
  }, [subRoute]);

  function authHeaders(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json', 'X-Staff-Role': role };
    if (token.trim()) h.Authorization = `Bearer ${token.trim()}`;
    return h;
  }

  // Load cascade locations from /api/admin/locations
  useEffect(() => {
    fetch('/api/admin/locations')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && Array.isArray(d.countries) && d.countries.length > 0) setLocations(d);
      })
      .catch(() => {});
  }, []);

  // Load single job when on /admin/jobs/:id/edit or /preview
  useEffect(() => {
    if ((subRoute === 'edit' || subRoute === 'preview') && jobId) {
      fetch(`/api/admin/jobs/${encodeURIComponent(jobId)}`, { headers: authHeaders() })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.job) {
            setForm((prev) => ({
              ...prev,
              ...d.job,
              is_remote: Boolean(d.job.is_remote),
              is_hybrid: Boolean(d.job.is_hybrid),
              is_featured: Boolean(d.job.is_featured),
              is_urgent: Boolean(d.job.is_urgent),
              is_salary_visible: Boolean(d.job.is_salary_visible),
              salary_min: d.job.salary_min ?? '',
              salary_max: d.job.salary_max ?? '',
              valid_through: (d.job.valid_through || '').slice(0, 10),
            }));
            if (d.job.company_logo) setLogoPreview(d.job.company_logo);
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subRoute, jobId]);

  const filteredProvinces = useMemo(
    () => (locations.provinces || []).filter((p: any) => !form.country_id || p.country_id === form.country_id),
    [locations.provinces, form.country_id]
  );

  const filteredCities = useMemo(
    () =>
      (locations.cities || []).filter(
        (c: any) => (!form.country_id || c.country_id === form.country_id) && (!form.province_id || c.province_id === form.province_id)
      ),
    [locations.cities, form.country_id, form.province_id]
  );

  const filteredCompanies = useMemo(
    () =>
      companies.filter((c) => !companySearch.trim() || c.name.toLowerCase().includes(companySearch.toLowerCase())),
    [companies, companySearch]
  );

  const selectedCompany = companies.find((c) => c.id === form.company_id);
  const selectedCountry = (locations.countries || []).find((c: any) => c.id === form.country_id);
  const selectedCity = (locations.cities || []).find((c: any) => c.id === form.city_id);

  const descWordCount = useMemo(() => {
    const txt = stripHtmlToText(form.description_html);
    return txt ? txt.split(/\s+/).filter(Boolean).length : 0;
  }, [form.description_html]);

  const computedSlug = form.slug.trim() || slugify(`${form.title} ${selectedCompany?.name || ''}`);
  const canonicalPreview = buildJobCanonicalUrl({
    id: jobId || 'new-id',
    slug: computedSlug || 'job-title',
    country_slug: selectedCountry?.slug || 'country',
    city_slug: selectedCity?.slug || 'city',
  });

  const liveValidation = useMemo(
    () => validateJobPayload(form, jobs, { isNew: subRoute !== 'edit', ignoreId: jobId || undefined }),
    [form, jobs, subRoute, jobId]
  );

  const publishChecklist = useMemo(
    () => [
      { label: 'Title added', ok: Boolean(form.title.trim()) },
      { label: 'Company selected', ok: Boolean(form.company_id.trim()) },
      { label: 'Country & city selected', ok: Boolean(form.country_id && form.city_id) },
      { label: 'Description >= 150 words', ok: descWordCount >= 150 },
      {
        label: 'Application method valid',
        ok:
          form.application_method === 'internal' ||
          (form.application_method === 'external' && /^https?:\/\/.+/.test(form.apply_url)) ||
          (form.application_method === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.apply_email)),
      },
      { label: 'Logo uploaded or fallback ready', ok: true },
      { label: 'Deadline valid', ok: !form.valid_through || Date.parse(form.valid_through) >= Date.now() - 86_400_000 },
    ],
    [form, descWordCount]
  );

  const completionPct = Math.round((publishChecklist.filter((c) => c.ok).length / publishChecklist.length) * 100);

  const schemaPreview = useMemo(
    () =>
      buildJobPostingJsonLd(
        {
          ...form,
          id: jobId || 'preview-id',
          slug: computedSlug,
          status: 'published',
          date_posted: new Date().toISOString(),
          company_name: selectedCompany?.name || form.company_id || 'Company',
          country_name: selectedCountry?.name || 'Country',
          country_iso2: selectedCountry?.iso2 || 'US',
          city_name: selectedCity?.name || 'City',
        },
        selectedCompany || { name: form.company_id || 'Company', logo_url: logoPreview }
      ),
    [form, jobId, computedSlug, selectedCompany, selectedCountry, selectedCity, logoPreview]
  );

  const csvPreview = useMemo(() => (csvText.trim() ? parseAndValidateJobCsv(csvText, jobs) : null), [csvText, jobs]);

  async function loadDashboard() {
    setStatusMsg('Connecting to Staff Admin API...');
    try {
      const res = await fetch('/api/admin/jobs', { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDashboard(data.dashboard);
      setJobs(data.jobs || []);
      setCompanies(data.companies || []);
      setAuditLogs(data.recentActivity || []);
      setStatusMsg(`Signed in as ${data.staff?.email} (${data.staff?.role}).`);
    } catch (err: any) {
      setStatusMsg(err?.message || 'Staff authentication failed.');
    }
  }

  async function handleCreateCompany() {
    if (!newCompanyName.trim()) return;
    const res = await fetch('/api/admin/companies', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        name: newCompanyName.trim(),
        website: newCompanyWebsite.trim() || null,
        logo_url: logoPreview,
        country_id: form.country_id,
        city_id: form.city_id,
      }),
    });
    const data = await res.json();
    if (res.ok && data.company) {
      setCompanies((prev) => [...prev, data.company]);
      setForm((prev) => ({ ...prev, company_id: data.company.id }));
      setShowAddCompany(false);
      setNewCompanyName('');
      setNewCompanyWebsite('');
      setStatusMsg(`Created company "${data.company.name}".`);
    } else {
      setStatusMsg(data.error || 'Could not create company.');
    }
  }

  async function handleLogoFile(file: File) {
    setLogoError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setLogoError('Invalid file type. Only JPEG, PNG, and WebP logos are allowed (SVG rejected).');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setLogoError('File exceeds 2MB maximum size.');
      return;
    }
    setLogoUploading(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      const base64 = btoa(bin);
      const localUrl = URL.createObjectURL(file);
      setLogoPreview(localUrl);

      const res = await fetch('/api/admin/jobs', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ action: 'upload_logo', filename: file.name, mimeType: file.type, base64, alt: `${selectedCompany?.name || 'Company'} logo` }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Logo upload rejected.');
      if (data.logo_url) setLogoPreview(data.logo_url);
      setStatusMsg('Company logo validated (magic bytes) and uploaded to R2.');
    } catch (err: any) {
      setLogoError(err?.message || 'Logo upload failed.');
    } finally {
      setLogoUploading(false);
    }
  }

  async function submitJob(targetStatus: 'draft' | 'published') {
    setStatusMsg(targetStatus === 'published' ? 'Publishing job...' : 'Saving draft...');
    setPublishResult(null);
    const payload = {
      ...form,
      slug: computedSlug,
      status: targetStatus,
      country_slug: selectedCountry?.slug || form.country_id,
      city_slug: selectedCity?.slug || form.city_id,
      company_name: selectedCompany?.name || form.company_id,
    };

    const isEdit = subRoute === 'edit' && Boolean(jobId);
    const res = await fetch(isEdit ? `/api/admin/jobs/${encodeURIComponent(jobId)}` : '/api/admin/jobs', {
      method: isEdit ? 'PUT' : 'POST',
      headers: authHeaders(),
      body: JSON.stringify(isEdit ? payload : { action: 'create', ...payload }),
    });
    const data = await res.json();
    if (res.ok) {
      setPublishResult(data);
      setStatusMsg(targetStatus === 'published' ? 'Job published successfully.' : 'Draft saved.');
      loadDashboard();
    } else {
      setStatusMsg((data.errors || [data.error]).join(' | '));
    }
  }

  function handleCsvFile(file: File) {
    setCsvFileError(null);
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setCsvFileError('Only .csv files are accepted.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setCsvFileError('CSV file exceeds 5MB maximum size.');
      return;
    }
    setCsvFilename(file.name);
    file.text().then((txt) => setCsvText(txt));
  }

  async function runBulkImport() {
    if (!csvText.trim()) return;
    setImporting(true);
    setImportProgress(30);
    setImportSummary(null);
    try {
      const res = await fetch('/api/admin/jobs/import', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ filename: csvFilename, csvText }),
      });
      setImportProgress(90);
      const data = await res.json();
      if (!res.ok) throw new Error((data.errors?.[0]?.errors || [data.error]).join('; '));
      setImportSummary(data);
      setImportProgress(100);
      setStatusMsg(`Bulk import complete: ${data.imported} imported, ${data.failed} failed.`);
      loadDashboard();
    } catch (err: any) {
      setStatusMsg(err?.message || 'Bulk CSV import failed.');
    } finally {
      setImporting(false);
    }
  }

  function downloadErrorReport() {
    const errs = importSummary?.errors || csvPreview?.errors || [];
    const lines = ['row,title,errors', ...errs.map((e: any) => `${e.row},"${String(e.title || '').replace(/"/g, '""')}","${(e.errors || []).join('; ').replace(/"/g, '""')}"`)];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'job-import-error-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const NAV_ITEMS: Array<{ id: NavTab; label: string; href?: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'all-jobs', label: 'All Jobs', href: '/admin/jobs', icon: Briefcase },
    { id: 'upload-job', label: 'Upload Job', href: '/admin/jobs/new', icon: Plus },
    { id: 'bulk-import', label: 'Bulk Import', href: '/admin/jobs/import', icon: FileSpreadsheet },
    { id: 'companies', label: 'Companies', icon: Building2 },
    { id: 'categories', label: 'Categories', icon: FolderTree },
    { id: 'locations', label: 'Locations', icon: MapPin },
    { id: 'staff-users', label: 'Staff Users', icon: Users },
    { id: 'audit-log', label: 'Audit Log', icon: ClipboardList },
  ];

  return (
    <div className="space-y-4 py-4">
      {/* Staff Auth Header */}
      <header className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-brand-600" />
          <div>
            <h1 className="text-lg font-extrabold">ToolVerse Jobs Admin Portal</h1>
            <p className="text-[11px] text-slate-500">RBAC protected (Admin / Editor upload; Viewer read-only) · Full D1 audit logging</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Staff Bearer Token" className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
          <select value={role} onChange={(e) => setRole(e.target.value as any)} className="px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
            <option value="admin">Admin</option>
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </select>
          <button type="button" onClick={loadDashboard} className="px-3.5 py-1.5 rounded-xl bg-brand-600 text-white font-bold">Connect</button>
        </div>
      </header>

      {statusMsg && <p className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-semibold">{statusMsg}</p>}

      <div className="grid lg:grid-cols-[220px_1fr] gap-4">
        {/* Sidebar Navigation */}
        <aside className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 h-fit">
          <nav className="flex lg:flex-col gap-1 overflow-x-auto" aria-label="Job Admin Navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return item.href ? (
                <Link
                  key={item.id}
                  href={item.href}
                  onClick={() => {
                    setActiveTab(item.id);
                    setPreviewMode(false);
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap ${
                    active ? 'bg-brand-600 text-white' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {item.label}
                </Link>
              ) : (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap text-left ${
                    active ? 'bg-brand-600 text-white' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {item.label}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Panel */}
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5 text-xs">
          {/* ALL JOBS & DASHBOARD */}
          {(activeTab === 'dashboard' || activeTab === 'all-jobs') && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">{activeTab === 'dashboard' ? 'Admin Dashboard' : 'All Jobs'}</h2>
                <div className="flex gap-2">
                  <Link href="/admin/jobs/import" onClick={() => setActiveTab('bulk-import')} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold">
                    <FileSpreadsheet className="w-4 h-4" /> Bulk Import
                  </Link>
                  <Link href="/admin/jobs/new" onClick={() => setActiveTab('upload-job')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold shadow-sm">
                    <Plus className="w-4 h-4" /> Upload Job
                  </Link>
                </div>
              </div>

              {dashboard && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Active</p><p className="text-xl font-extrabold">{dashboard.activeJobs}</p></div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Expiring 7d</p><p className="text-xl font-extrabold">{dashboard.expiringIn7Days}</p></div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Pending</p><p className="text-xl font-extrabold">{dashboard.pendingReview}</p></div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Drafts</p><p className="text-xl font-extrabold">{dashboard.draftJobs}</p></div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800"><p className="text-slate-500">Apply Clicks</p><p className="text-xl font-extrabold">{dashboard.totalClicks}</p></div>
                </div>
              )}

              {jobs.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No jobs loaded yet. Click <strong>Connect</strong> above or click <strong>Upload Job</strong> to post your first verified opening.</p>
              ) : (
                <div className="space-y-2">
                  {jobs.map((j) => (
                    <div key={j.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">{j.title} <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{j.status}</span></p>
                        <p className="text-slate-500">{j.company_name} · {j.city_name}, {j.country_name}</p>
                      </div>
                      <div className="flex gap-1.5">
                        <Link href={`/admin/jobs/${j.id}/edit`} className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold">Edit</Link>
                        <Link href={`/admin/jobs/${j.id}/preview`} className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold">Preview</Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SINGLE JOB UPLOAD / EDIT / PREVIEW */}
          {activeTab === 'upload-job' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">{previewMode ? 'Job Preview (Before Publish)' : subRoute === 'edit' ? 'Edit Job' : 'Upload New Job'}</h2>
                  <p className="text-slate-500">Completion progress: {completionPct}%</p>
                </div>
                <div className="w-40 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${completionPct}%` }} />
                </div>
              </div>

              {publishResult && (
                <div className="p-4 rounded-2xl border border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/30 space-y-1.5">
                  <p className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Job {publishResult.status === 'published' ? 'Published' : 'Saved'}</p>
                  <p>Live URL: <span className="font-mono">{publishResult.canonical_url}</span></p>
                  <p>Sitemap: {publishResult.sitemapStatus || 'Live in /sitemaps/jobs-1.xml'}</p>
                  <p>Indexing: {publishResult.indexingStatus ? 'Submitted to IndexNow & Google Indexing API' : 'Pending publish'}</p>
                  {publishResult.canonical_url && (
                    <a href={publishResult.canonical_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 mt-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">
                      View live job <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}

              {previewMode ? (
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <h3 className="text-xl font-extrabold">{form.title || '(Untitled Job)'}</h3>
                  <p className="text-slate-500">{selectedCompany?.name || form.company_id} · {selectedCity?.name}, {selectedCountry?.name}</p>
                  <div className="prose dark:prose-invert max-w-none text-xs" dangerouslySetInnerHTML={{ __html: sanitizeJobHtml(form.description_html) }} />
                  <div className="flex gap-2 pt-3">
                    <button type="button" onClick={() => setPreviewMode(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold">Back to Editor</button>
                    <button type="button" disabled={!liveValidation.ok || role === 'viewer'} onClick={() => submitJob('published')} className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold disabled:opacity-50">Publish Job</button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Section 1: Job Details */}
                  <section className="space-y-3">
                    <h3 className="font-bold text-sm border-b border-slate-200 dark:border-slate-800 pb-1">1. Job Details</h3>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Job Title (required)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <div className="flex gap-2">
                        <input value={companySearch} onChange={(e) => setCompanySearch(e.target.value)} placeholder="Filter companies..." className="w-1/3 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                        <select value={form.company_id} onChange={(e) => setForm({ ...form, company_id: e.target.value })} className="flex-1 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                          <option value="">Select Company (required)</option>
                          {filteredCompanies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <button type="button" onClick={() => setShowAddCompany((v) => !v)} className="px-2.5 py-2 rounded-xl border border-brand-500 text-brand-600 font-bold">+ New</button>
                      </div>
                    </div>
                    {showAddCompany && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex flex-wrap gap-2">
                        <input value={newCompanyName} onChange={(e) => setNewCompanyName(e.target.value)} placeholder="New company name" className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
                        <input value={newCompanyWebsite} onChange={(e) => setNewCompanyWebsite(e.target.value)} placeholder="https://company.com" className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent" />
                        <button type="button" onClick={handleCreateCompany} className="px-3 py-1.5 rounded-lg bg-brand-600 text-white font-bold">Add Company</button>
                      </div>
                    )}
                    <div className="grid sm:grid-cols-4 gap-3">
                      <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        {(locations.categories || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <select value={form.job_type_id} onChange={(e) => setForm({ ...form, job_type_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        {(locations.jobTypes || []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                      <select value={form.experience_level_id} onChange={(e) => setForm({ ...form, experience_level_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        {(locations.experienceLevels || []).map((el: any) => <option key={el.id} value={el.id}>{el.name}</option>)}
                      </select>
                      <input type="number" min={1} value={form.vacancies} onChange={(e) => setForm({ ...form, vacancies: Number(e.target.value) || 1 })} placeholder="Vacancies" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    </div>
                    <div className="flex gap-4">
                      <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.is_urgent} onChange={(e) => setForm({ ...form, is_urgent: e.target.checked })} /> Urgent Hiring</label>
                      <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} /> Featured Job</label>
                    </div>
                  </section>

                  {/* Section 2: Location Cascade */}
                  <section className="space-y-3">
                    <h3 className="font-bold text-sm border-b border-slate-200 dark:border-slate-800 pb-1">2. Location</h3>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <select value={form.country_id} onChange={(e) => setForm({ ...form, country_id: e.target.value, province_id: '', city_id: '' })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        <option value="">Select Country</option>
                        {(locations.countries || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <select value={form.province_id} onChange={(e) => setForm({ ...form, province_id: e.target.value, city_id: '' })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        <option value="">Select Province</option>
                        {filteredProvinces.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <select value={form.city_id} onChange={(e) => setForm({ ...form, city_id: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        <option value="">Select City</option>
                        {filteredCities.map((ci: any) => <option key={ci.id} value={ci.id}>{ci.name}</option>)}
                      </select>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Area or street address" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <input value={form.postal_code} onChange={(e) => setForm({ ...form, postal_code: e.target.value })} placeholder="Postal code" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    </div>
                    <div className="flex gap-4">
                      <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.is_remote} onChange={(e) => setForm({ ...form, is_remote: e.target.checked })} /> Remote Job (TELECOMMUTE)</label>
                      <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.is_hybrid} onChange={(e) => setForm({ ...form, is_hybrid: e.target.checked })} /> Hybrid</label>
                    </div>
                  </section>

                  {/* Section 3: Salary */}
                  <section className="space-y-3">
                    <h3 className="font-bold text-sm border-b border-slate-200 dark:border-slate-800 pb-1">3. Salary</h3>
                    <div className="grid sm:grid-cols-4 gap-3">
                      <input type="number" value={form.salary_min} onChange={(e) => setForm({ ...form, salary_min: e.target.value })} placeholder="Salary Min" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <input type="number" value={form.salary_max} onChange={(e) => setForm({ ...form, salary_max: e.target.value })} placeholder="Salary Max" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <input value={form.salary_currency} onChange={(e) => setForm({ ...form, salary_currency: e.target.value.toUpperCase() })} placeholder="Currency (USD/PKR/INR)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <select value={form.salary_period} onChange={(e) => setForm({ ...form, salary_period: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        <option value="MONTH">Monthly</option>
                        <option value="YEAR">Yearly</option>
                        <option value="DAY">Daily</option>
                        <option value="HOUR">Hourly</option>
                      </select>
                    </div>
                    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.is_salary_visible} onChange={(e) => setForm({ ...form, is_salary_visible: e.target.checked })} /> Show salary publicly (only when real salary is provided)</label>
                  </section>

                  {/* Section 4: Job Description */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1">
                      <h3 className="font-bold text-sm">4. Job Description</h3>
                      <span className={descWordCount < 150 ? 'text-amber-600 font-semibold' : 'text-emerald-600 font-semibold'}>
                        {descWordCount} words {descWordCount < 150 ? '(recommend 150+)' : '(good length)'}
                      </span>
                    </div>
                    <textarea rows={4} value={form.description_html} onChange={(e) => setForm({ ...form, description_html: e.target.value })} placeholder="Full job description (HTML sanitized automatically)" className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    <div className="grid sm:grid-cols-2 gap-3">
                      <textarea rows={3} value={form.responsibilities_html} onChange={(e) => setForm({ ...form, responsibilities_html: e.target.value })} placeholder="Responsibilities" className="p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <textarea rows={3} value={form.requirements_html} onChange={(e) => setForm({ ...form, requirements_html: e.target.value })} placeholder="Requirements" className="p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    </div>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <input value={form.benefits_html} onChange={(e) => setForm({ ...form, benefits_html: e.target.value })} placeholder="Benefits" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <input value={form.skills} onChange={(e) => setForm({ ...form, skills: e.target.value })} placeholder="Skills (comma-separated)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <input value={form.education_requirements} onChange={(e) => setForm({ ...form, education_requirements: e.target.value })} placeholder="Education requirements" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    </div>
                  </section>

                  {/* Section 5: Application */}
                  <section className="space-y-3">
                    <h3 className="font-bold text-sm border-b border-slate-200 dark:border-slate-800 pb-1">5. Application</h3>
                    <div className="grid sm:grid-cols-4 gap-3">
                      <select value={form.application_method} onChange={(e) => setForm({ ...form, application_method: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent">
                        <option value="external">External URL</option>
                        <option value="internal">Internal Form</option>
                        <option value="email">Email Apply</option>
                      </select>
                      <input value={form.apply_url} onChange={(e) => setForm({ ...form, apply_url: e.target.value })} placeholder="Apply URL (https://...)" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <input value={form.apply_email} onChange={(e) => setForm({ ...form, apply_email: e.target.value })} placeholder="Apply Email" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                      <input type="date" value={form.valid_through} onChange={(e) => setForm({ ...form, valid_through: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    </div>
                  </section>

                  {/* Section 6: Company Logo (R2) */}
                  <section className="space-y-3">
                    <h3 className="font-bold text-sm border-b border-slate-200 dark:border-slate-800 pb-1">6. Company Logo (R2 `JOB_LOGOS_R2` · JPEG/PNG/WebP · Max 2MB)</h3>
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) handleLogoFile(f);
                      }}
                      className="p-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3">
                        {logoPreview ? (
                          <img src={logoPreview} alt="Company logo preview" className="w-12 h-12 rounded-xl object-contain border border-slate-200 bg-white p-1" />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"><Upload className="w-5 h-5 text-slate-400" /></div>
                        )}
                        <div>
                          <p className="font-semibold">{logoUploading ? 'Uploading to R2...' : 'Drag & drop logo here or choose file'}</p>
                          <p className="text-slate-500">Magic bytes verified server-side. SVG rejected.</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <label className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer">
                          {logoPreview ? 'Replace' : 'Select Logo'}
                          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && handleLogoFile(e.target.files[0])} />
                        </label>
                        {logoPreview && (
                          <button type="button" onClick={() => setLogoPreview(null)} className="px-2.5 py-1.5 rounded-lg text-red-600 border border-red-200"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </div>
                    </div>
                    {logoError && <p className="text-red-600 font-semibold">{logoError}</p>}
                  </section>

                  {/* Section 7: SEO & Schema Preview */}
                  <section className="space-y-3">
                    <h3 className="font-bold text-sm border-b border-slate-200 dark:border-slate-800 pb-1">7. SEO &amp; JobPosting Schema</h3>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder={`Auto slug: ${computedSlug}`} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent font-mono" />
                      <input value={form.seo_title} onChange={(e) => setForm({ ...form, seo_title: e.target.value })} placeholder={`SEO Title (${form.seo_title.length}/60 chars)`} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    </div>
                    <input value={form.seo_description} onChange={(e) => setForm({ ...form, seo_description: e.target.value })} placeholder={`SEO Description (${form.seo_description.length}/155 chars)`} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent" />
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 space-y-1">
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono truncate">{canonicalPreview}</p>
                      <p className="text-sm font-bold text-blue-700 dark:text-blue-400">{form.seo_title || `${form.title || 'Job Title'} at ${selectedCompany?.name || 'Company'} | ToolVerse Jobs`}</p>
                      <p className="text-slate-600 dark:text-slate-400">{form.seo_description || stripHtmlToText(form.description_html).slice(0, 155) || 'Meta description preview...'}</p>
                    </div>
                    <details>
                      <summary className="cursor-pointer font-semibold text-slate-500">Live JobPosting JSON-LD Preview</summary>
                      <pre className="mt-2 p-3 rounded-xl bg-slate-950 text-emerald-300 overflow-x-auto text-[11px]">{JSON.stringify(schemaPreview, null, 2)}</pre>
                    </details>
                  </section>

                  {/* Section 8: Publishing & Checklist */}
                  <section className="space-y-3">
                    <h3 className="font-bold text-sm border-b border-slate-200 dark:border-slate-800 pb-1">8. Publishing Checklist</h3>
                    <div className="grid sm:grid-cols-2 gap-1.5">
                      {publishChecklist.map((c) => (
                        <div key={c.label} className={c.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}>
                          {c.ok ? '✓' : '○'} {c.label}
                        </div>
                      ))}
                    </div>
                    {liveValidation.errors.length > 0 && (
                      <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 space-y-0.5">
                        {liveValidation.errors.map((err, i) => <p key={i}>• {err}</p>)}
                      </div>
                    )}
                    {liveValidation.warnings.length > 0 && (
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 space-y-0.5">
                        {liveValidation.warnings.map((w, i) => <p key={i}>Warning: {w}</p>)}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2">
                      <button type="button" disabled={role === 'viewer'} onClick={() => submitJob('draft')} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold disabled:opacity-50">Save Draft</button>
                      <button type="button" onClick={() => setPreviewMode(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold"><Eye className="w-3.5 h-3.5" /> Preview</button>
                      <button type="button" disabled={!liveValidation.ok || role === 'viewer'} onClick={() => submitJob('published')} className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold disabled:opacity-50">Publish Job</button>
                      <Link href="/admin/jobs" onClick={() => setActiveTab('all-jobs')} className="px-4 py-2 rounded-xl text-slate-500 font-semibold">Cancel</Link>
                    </div>
                  </section>
                </div>
              )}
            </div>
          )}

          {/* BULK CSV IMPORT */}
          {activeTab === 'bulk-import' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">Bulk CSV Job Import</h2>
                  <p className="text-slate-500">CSV only · Max 5MB · Max 1,000 rows per batch · Invalid rows are never published</p>
                </div>
                <a href="/downloads/toolverse-jobs-template.csv" download className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold">
                  <Download className="w-4 h-4" /> Download Template
                </a>
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleCsvFile(f);
                }}
                className="p-6 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2"
              >
                <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400" />
                <p className="font-semibold">Drag &amp; drop CSV file here or select from disk</p>
                <label className="inline-block px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white font-bold cursor-pointer">
                  Choose CSV File
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && handleCsvFile(e.target.files[0])} />
                </label>
                {csvFileError && <p className="text-red-600 font-semibold">{csvFileError}</p>}
              </div>

              <textarea rows={4} value={csvText} onChange={(e) => setCsvText(e.target.value)} placeholder="Or paste CSV content directly to preview row-level validation..." className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent font-mono" />

              {csvPreview && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold">
                      Validation Preview: <span className="text-emerald-600">{csvPreview.validRows.length} valid</span> · <span className="text-red-600">{csvPreview.errors.length} invalid</span> (of {csvPreview.totalRows})
                    </p>
                    {csvPreview.errors.length > 0 && (
                      <button type="button" onClick={downloadErrorReport} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border border-red-300 text-red-600 font-semibold">
                        <Download className="w-3.5 h-3.5" /> Download Error Report
                      </button>
                    )}
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-1">
                    {csvPreview.validRows.slice(0, 20).map((r: any) => (
                      <div key={`ok-${r._row}`} className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300">
                        Row {r._row} [VALID]: {r.title} ({r.company_name})
                      </div>
                    ))}
                    {csvPreview.errors.map((e: any, i: number) => (
                      <div key={`err-${i}`} className="p-2 rounded-lg bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
                        Row {e.row} [INVALID] {e.title}: {(e.errors || []).join('; ')}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {importing && (
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${importProgress}%` }} />
                </div>
              )}

              <button
                type="button"
                disabled={importing || role === 'viewer' || !csvPreview || csvPreview.validRows.length === 0}
                onClick={runBulkImport}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 text-white font-bold disabled:opacity-50"
              >
                <Upload className="w-4 h-4" /> Import Valid Rows Only
              </button>

              {importSummary && (
                <div className="p-4 rounded-2xl border border-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1">
                  <p className="font-bold">Batch {importSummary.batchId}</p>
                  <p>Total: {importSummary.totalRows} | Imported: {importSummary.imported} | Skipped: {importSummary.skipped} | Failed: {importSummary.failed}</p>
                  <Link href="/admin/jobs" onClick={() => setActiveTab('all-jobs')} className="inline-block text-brand-600 font-bold hover:underline">
                    View Imported Jobs →
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* SECONDARY SIDEBAR TABS */}
          {activeTab === 'companies' && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Companies ({companies.length})</h2>
              {companies.map((c) => (
                <div key={c.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between">
                  <span className="font-bold">{c.name}</span>
                  <span className="text-slate-500">{c.website || 'No website'}</span>
                </div>
              ))}
            </div>
          )}
          {activeTab === 'categories' && (
            <div className="space-y-2">
              <h2 className="text-lg font-bold">Job Categories</h2>
              {(locations.categories || []).map((c: any) => <div key={c.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">{c.name} ({c.slug})</div>)}
            </div>
          )}
          {activeTab === 'locations' && (
            <div className="space-y-2">
              <h2 className="text-lg font-bold">Configured Locations</h2>
              {(locations.countries || []).map((c: any) => <div key={c.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">{c.name} ({c.iso2})</div>)}
            </div>
          )}
          {activeTab === 'staff-users' && (
            <div className="space-y-2">
              <h2 className="text-lg font-bold">Staff Roles &amp; Permissions</h2>
              <p className="text-slate-500">Admin: full access (publish, delete, users). Editor: create, edit, publish, upload logos, bulk import. Viewer: read-only (403 on uploads).</p>
            </div>
          )}
          {activeTab === 'audit-log' && (
            <div className="space-y-2">
              <h2 className="text-lg font-bold">Audit Log ({auditLogs.length})</h2>
              {auditLogs.length === 0 ? <p className="text-slate-500">Connect to view recent D1 audit log entries.</p> : auditLogs.map((l) => (
                <div key={l.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                  [{l.created_at}] {l.user_id} — {l.action} {l.entity_type} ({l.entity_id})
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
