'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  Building2,
  Calendar,
  ExternalLink,
  Flag,
  Globe,
  MapPin,
  Search,
  Share2,
  SlidersHorizontal,
} from 'lucide-react';
import { buildJobCanonicalUrl, sanitizeJobHtml } from '@/lib/job-board/core.js';

interface Props {
  mode: 'search' | 'detail' | 'companies' | 'company-detail' | 'locations';
  initialCountry?: string;
  initialCity?: string;
  initialCategory?: string;
  initialType?: string;
  jobId?: string;
  companySlug?: string;
}

export default function JobBoardPublic({
  mode,
  initialCountry = '',
  initialCity = '',
  initialCategory = '',
  initialType = '',
  jobId = '',
  companySlug = '',
}: Props) {
  const [q, setQ] = useState('');
  const [country, setCountry] = useState(initialCountry);
  const [province, setProvince] = useState('');
  const [city, setCity] = useState(initialCity);
  const [category, setCategory] = useState(initialCategory);
  const [jobType, setJobType] = useState(initialType);
  const [experience, setExperience] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [salaryMin, setSalaryMin] = useState('');
  const [sort, setSort] = useState<'newest' | 'deadline' | 'salary'>('newest');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [taxonomy, setTaxonomy] = useState<any>({
    countries: [],
    provinces: [],
    cities: [],
    categories: [],
    jobTypes: [],
    experienceLevels: [],
  });

  // Detail state
  const [detail, setDetail] = useState<any | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [applicantName, setApplicantName] = useState('');
  const [applicantEmail, setApplicantEmail] = useState('');
  const [coverNote, setCoverNote] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Cascade provinces & cities based on selected country/province
  const filteredProvinces = useMemo(() => {
    if (!country) return taxonomy.provinces || [];
    const cObj = (taxonomy.countries || []).find((c: any) => c.slug === country || c.id === country);
    if (!cObj) return taxonomy.provinces || [];
    return (taxonomy.provinces || []).filter((p: any) => p.country_id === cObj.id);
  }, [taxonomy, country]);

  const filteredCities = useMemo(() => {
    let list = taxonomy.cities || [];
    if (country) {
      const cObj = (taxonomy.countries || []).find((c: any) => c.slug === country || c.id === country);
      if (cObj) list = list.filter((ci: any) => ci.country_id === cObj.id);
    }
    if (province) {
      const pObj = (taxonomy.provinces || []).find((p: any) => p.slug === province || p.id === province);
      if (pObj) list = list.filter((ci: any) => ci.province_id === pObj.id);
    }
    return list;
  }, [taxonomy, country, province]);

  async function fetchJobs(targetPage = 1, includeMeta = false) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (country) params.set('country', country);
      if (province) params.set('province', province);
      if (city) params.set('city', city);
      if (category) params.set('category', category);
      if (jobType) params.set('type', jobType);
      if (experience) params.set('experience', experience);
      if (companySlug) params.set('company', companySlug);
      if (remoteOnly) params.set('remote', '1');
      if (salaryMin) params.set('salaryMin', salaryMin);
      params.set('sort', sort);
      params.set('page', String(targetPage));
      params.set('limit', '20');
      if (includeMeta) params.set('meta', '1');

      const res = await fetch(`/api/jobs?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setJobs(targetPage === 1 ? data.jobs || [] : (prev) => [...prev, ...(data.jobs || [])]);
      setTotal(data.total || 0);
      setHasMore(Boolean(data.hasMore));
      if (data.taxonomy) setTaxonomy(data.taxonomy);
      setPage(targetPage);
    } catch (err: any) {
      setError(err?.message || 'Could not load jobs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (mode === 'detail' && jobId) {
      setLoading(true);
      fetch(`/api/jobs/${encodeURIComponent(jobId)}`)
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
          setDetail(d);
        })
        .catch((e) => setError(e?.message || 'Job unavailable.'))
        .finally(() => setLoading(false));
    } else {
      fetchJobs(1, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, jobId, companySlug, initialCountry, initialCity, initialCategory, initialType]);

  function clearFilters() {
    setQ('');
    setCountry('');
    setProvince('');
    setCity('');
    setCategory('');
    setJobType('');
    setExperience('');
    setRemoteOnly(false);
    setSalaryMin('');
    setSort('newest');
  }

  async function trackApplyClick(id: string) {
    await fetch(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'apply_click' }),
    }).catch(() => {});
  }

  async function submitInternalApply(e: React.FormEvent) {
    e.preventDefault();
    if (!detail?.job?.id) return;
    setActionMsg('Submitting application...');
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(detail.job.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          applicant_name: applicantName,
          applicant_email: applicantEmail,
          cover_note: coverNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed.');
      setActionMsg('Application submitted successfully.');
      setApplicantName('');
      setApplicantEmail('');
      setCoverNote('');
      setApplyOpen(false);
    } catch (err: any) {
      setActionMsg(err?.message || 'Could not submit application.');
    }
  }

  async function reportJob(id: string) {
    const reason = window.prompt('Reason for reporting this job (e.g., expired, misleading, spam):');
    if (!reason) return;
    const res = await fetch(`/api/jobs/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'report', reason }),
    });
    setActionMsg(res.ok ? 'Thank you. Our moderation team has received your report.' : 'Could not submit report.');
  }

  // DETAIL VIEW
  if (mode === 'detail') {
    if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading job details...</div>;
    if (error || !detail?.job) {
      return (
        <div className="max-w-2xl mx-auto p-8 rounded-3xl border border-slate-200 dark:border-slate-800 text-center space-y-3">
          <h1 className="text-xl font-bold">Job Listing Unavailable</h1>
          <p className="text-sm text-slate-500">{error || 'This listing may have expired or been removed.'}</p>
          <Link href="/jobs" className="inline-block px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold">
            Browse Active Jobs
          </Link>
        </div>
      );
    }

    const { job, company, similarJobs = [] } = detail;
    const jobUrl = job.canonical_url || buildJobCanonicalUrl(job);

    return (
      <article className="max-w-4xl mx-auto space-y-6 py-4">
        <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex flex-wrap gap-1.5">
          <Link href="/jobs" className="hover:underline">Jobs</Link>
          <span>/</span>
          <Link href={`/jobs/${job.country_slug}/${job.city_slug}`} className="hover:underline">
            {job.city_name}, {job.country_name}
          </Link>
          <span>/</span>
          <span className="text-slate-900 dark:text-white font-semibold">{job.title}</span>
        </nav>

        <header className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              {company?.logo_url ? (
                <img src={company.logo_url} alt={`${company.name} logo`} loading="lazy" className="w-14 h-14 rounded-2xl object-contain border border-slate-200 p-1 bg-white" />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-brand-600 text-white font-extrabold text-xl flex items-center justify-center shrink-0">
                  {(company?.name || 'T').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">{job.title}</h1>
                <Link href={`/companies/${company?.slug || ''}`} className="text-sm font-semibold text-brand-600 hover:underline">
                  {company?.name}
                </Link>
                <div className="flex flex-wrap gap-2 mt-2 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {job.city_name}{job.province_name ? `, ${job.province_name}` : ''}, {job.country_name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">{job.job_type_name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">{job.experience_level_name}</span>
                  {job.is_remote ? <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Remote</span> : job.is_hybrid ? <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Hybrid</span> : <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">On-site</span>}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {job.application_method === 'external' && job.apply_url && (
                <a
                  href={job.apply_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackApplyClick(job.id)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-sm font-bold"
                >
                  Apply Now <ExternalLink className="w-4 h-4" />
                </a>
              )}
              {job.application_method === 'email' && job.apply_email && (
                <a
                  href={`mailto:${job.apply_email}?subject=${encodeURIComponent(`Application: ${job.title}`)}`}
                  onClick={() => trackApplyClick(job.id)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-sm font-bold"
                >
                  Apply via Email
                </a>
              )}
              {job.application_method === 'internal' && (
                <button
                  type="button"
                  onClick={() => setApplyOpen((v) => !v)}
                  className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-sm font-bold"
                >
                  Apply Directly
                </button>
              )}
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(jobUrl).then(() => setActionMsg('Job link copied.'))}
                className="p-2.5 rounded-xl border border-slate-300 dark:border-slate-700"
                aria-label="Share job link"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => reportJob(job.id)}
                className="p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-500"
                aria-label="Report job"
              >
                <Flag className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
            {job.is_salary_visible && (job.salary_min || job.salary_max) && (
              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                Salary: {job.salary_currency} {job.salary_min ?? ''}{job.salary_max ? ` – ${job.salary_max}` : ''} / {job.salary_period || 'YEAR'}
              </span>
            )}
            <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> Posted: {(job.date_posted || '').slice(0, 10)}</span>
            {job.valid_through && <span>Deadline: {job.valid_through.slice(0, 10)}</span>}
            <span>Last Updated: {(job.updated_at || '').slice(0, 10)}</span>
            <span>Status: Active</span>
          </div>
          {actionMsg && <p className="text-xs font-semibold text-brand-600">{actionMsg}</p>}
        </header>

        {applyOpen && (
          <form onSubmit={submitInternalApply} className="p-5 rounded-2xl border border-brand-300 dark:border-brand-800 bg-brand-50/30 dark:bg-brand-950/20 space-y-3">
            <h2 className="text-sm font-bold">Direct Application for {job.title}</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input required value={applicantName} onChange={(e) => setApplicantName(e.target.value)} placeholder="Full name" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
              <input required type="email" value={applicantEmail} onChange={(e) => setApplicantEmail(e.target.value)} placeholder="Email address" className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
            </div>
            <textarea rows={3} value={coverNote} onChange={(e) => setCoverNote(e.target.value)} placeholder="Short cover note or portfolio URL" className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
            <button type="submit" className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold">Submit Application</button>
          </form>
        )}

        <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-6 prose dark:prose-invert max-w-none text-sm">
          <section>
            <h2>Job Description</h2>
            <div dangerouslySetInnerHTML={{ __html: sanitizeJobHtml(job.description_html) }} />
          </section>
          {job.responsibilities_html && (
            <section>
              <h2>Responsibilities</h2>
              <div dangerouslySetInnerHTML={{ __html: sanitizeJobHtml(job.responsibilities_html) }} />
            </section>
          )}
          {job.requirements_html && (
            <section>
              <h2>Requirements</h2>
              <div dangerouslySetInnerHTML={{ __html: sanitizeJobHtml(job.requirements_html) }} />
            </section>
          )}
          {job.benefits_html && (
            <section>
              <h2>Benefits</h2>
              <div dangerouslySetInnerHTML={{ __html: sanitizeJobHtml(job.benefits_html) }} />
            </section>
          )}
          {job.skills && (
            <div className="flex flex-wrap gap-1.5 not-prose">
              {String(job.skills).split(',').map((s) => s.trim()).filter(Boolean).map((sk) => (
                <span key={sk} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold">{sk}</span>
              ))}
            </div>
          )}
        </div>

        {similarJobs.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Similar Open Roles</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              {similarJobs.map((s: any) => (
                <Link key={s.id} href={`/jobs/${s.country_slug}/${s.city_slug}/${s.slug}-${s.id}`} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-brand-500">
                  <p className="font-bold text-sm">{s.title}</p>
                  <p className="text-xs text-slate-500">{s.company_name} · {s.city_name}</p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </article>
    );
  }

  // LOCATIONS DIRECTORY
  if (mode === 'locations') {
    return (
      <div className="space-y-6 py-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold">Browse Jobs by Country &amp; City</h1>
          <p className="text-xs text-slate-500 mt-1">Only locations with active verified openings are indexed in search sitemaps.</p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(taxonomy.countries || []).map((co: any) => (
            <div key={co.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
              <h2 className="font-bold flex items-center gap-2"><Globe className="w-4 h-4 text-brand-600" /> {co.name}</h2>
              <div className="flex flex-wrap gap-1.5">
                {(taxonomy.cities || []).filter((ci: any) => ci.country_id === co.id).map((ci: any) => (
                  <Link key={ci.id} href={`/jobs/${co.slug}/${ci.slug}`} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs hover:text-brand-600">
                    {ci.name}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // MAIN SEARCH / CATEGORY / CITY / COMPANY LISTINGS
  return (
    <div className="space-y-6 py-4">
      <section className="rounded-3xl border border-slate-800 bg-slate-950 text-white p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-brand-300">ToolVerse Verified Job Board</p>
            <h1 className="text-2xl sm:text-4xl font-extrabold mt-1">
              {companySlug ? `Open Roles at ${companySlug}` : city ? `Jobs in ${city}` : category ? `${category} Jobs` : 'Find Verified Jobs Globally'}
            </h1>
          </div>
          <div className="flex gap-2 text-xs">
            <Link href="/locations" className="px-3 py-1.5 rounded-xl border border-slate-700 hover:border-brand-400">Locations</Link>
            <Link href="/companies" className="px-3 py-1.5 rounded-xl border border-slate-700 hover:border-brand-400">Companies</Link>
            <Link href="/admin/jobs" className="px-3 py-1.5 rounded-xl bg-brand-600 font-bold">Staff Portal</Link>
          </div>
        </div>

        {/* Search & Cascade Filters */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchJobs(1, false);
          }}
          className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={120}
            placeholder="Keyword, skill, company..."
            className="lg:col-span-2 px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white"
          />
          <select value={country} onChange={(e) => { setCountry(e.target.value); setProvince(''); setCity(''); }} className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white">
            <option value="">All Countries</option>
            {(taxonomy.countries || []).map((c: any) => <option key={c.id} value={c.slug}>{c.name}</option>)}
          </select>
          <select value={province} onChange={(e) => { setProvince(e.target.value); setCity(''); }} className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white">
            <option value="">All Provinces</option>
            {filteredProvinces.map((p: any) => <option key={p.id} value={p.slug}>{p.name}</option>)}
          </select>
          <select value={city} onChange={(e) => setCity(e.target.value)} className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white">
            <option value="">All Cities</option>
            {filteredCities.map((ci: any) => <option key={ci.id} value={ci.slug}>{ci.name}</option>)}
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 font-bold text-sm">
            <Search className="w-4 h-4" /> Search
          </button>
        </form>

        {/* Secondary Filters */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700">
            <option value="">All Categories</option>
            {(taxonomy.categories || []).map((cat: any) => <option key={cat.id} value={cat.slug}>{cat.name}</option>)}
          </select>
          <select value={jobType} onChange={(e) => setJobType(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700">
            <option value="">All Job Types</option>
            {(taxonomy.jobTypes || []).map((jt: any) => <option key={jt.id} value={jt.slug}>{jt.name}</option>)}
          </select>
          <select value={experience} onChange={(e) => setExperience(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700">
            <option value="">All Experience</option>
            {(taxonomy.experienceLevels || []).map((el: any) => <option key={el.id} value={el.slug}>{el.name}</option>)}
          </select>
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 cursor-pointer">
            <input type="checkbox" checked={remoteOnly} onChange={(e) => setRemoteOnly(e.target.checked)} /> Remote Only
          </label>
          <input type="number" value={salaryMin} onChange={(e) => setSalaryMin(e.target.value)} placeholder="Min salary" className="w-28 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700" />
          <select value={sort} onChange={(e) => setSort(e.target.value as any)} className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700">
            <option value="newest">Sort: Newest</option>
            <option value="deadline">Sort: Deadline</option>
            <option value="salary">Sort: Salary</option>
          </select>
          <button type="button" onClick={clearFilters} className="text-brand-300 hover:underline ml-auto">Clear filters</button>
        </div>
      </section>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{loading ? 'Searching jobs...' : `${total} active job${total === 1 ? '' : 's'} found`}</span>
        <a href="/jobs/feed.xml" className="text-brand-600 hover:underline">RSS Feed</a>
      </div>

      {error && <p className="p-4 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">{error}</p>}

      {!loading && jobs.length === 0 ? (
        <div className="p-8 rounded-3xl border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <Briefcase className="w-8 h-8 mx-auto text-slate-400" />
          <p className="font-bold text-sm">No active jobs match your current filters.</p>
          <p className="text-xs text-slate-500">We never publish placeholder or fake listings. Try clearing filters or browsing all locations.</p>
          <button type="button" onClick={() => { clearFilters(); fetchJobs(1, false); }} className="mt-2 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold">
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid gap-3">
          {jobs.map((job) => (
            <Link
              key={job.id}
              href={`/jobs/${job.country_slug}/${job.city_slug}/${job.slug}-${job.id}`}
              className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-brand-500 transition-colors flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                {job.company_logo ? (
                  <img src={job.company_logo} alt={`${job.company_name} logo`} loading="lazy" className="w-11 h-11 rounded-xl object-contain border border-slate-200 p-1 bg-white" />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-slate-900 text-white font-bold flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <h2 className="font-bold text-base text-slate-900 dark:text-white">{job.title}</h2>
                  <p className="text-xs text-slate-500">{job.company_name} · {job.city_name}, {job.country_name}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">{job.job_type_name}</span>
                    {job.is_remote ? <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Remote</span> : null}
                    {job.is_salary_visible && job.salary_min ? (
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                        {job.salary_currency} {job.salary_min}{job.salary_max ? `–${job.salary_max}` : ''}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="text-right text-[11px] text-slate-500">
                <p>Posted {(job.date_posted || '').slice(0, 10)}</p>
                {job.valid_through && <p>Deadline {job.valid_through.slice(0, 10)}</p>}
              </div>
            </Link>
          ))}
        </div>
      )}

      {hasMore && (
        <div className="text-center">
          <button type="button" onClick={() => fetchJobs(page + 1, false)} className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold">
            Load More Jobs
          </button>
        </div>
      )}
    </div>
  );
}

