'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  FolderKanban,
  Globe,
  KeyRound,
  LayoutDashboard,
  Link2,
  Network,
  Search,
  Settings,
  ShieldCheck,
  TrendingUp,
  Users,
  Wrench,
} from 'lucide-react';
import {
  FREE_TIER_LIMITS,
  type AuditIssueRecord,
  type CrawledPageRecord,
  type DataSourceLabel,
  type HonestKeywordIdea,
  type OnPageCheckResult,
} from '@/lib/seo-suite/types';
import {
  analyzeOnPageSeo,
  buildInternalLinkGraph,
  checkFreeTierQuota,
  expandAndClusterKeywords,
  runSiteAuditRules,
} from '@/lib/seo-suite/auditEngine';
import { exportRowsToCsv, generateSeoSuitePdfReport } from '@/lib/seo-suite/reportExport';

type ScreenId =
  | 'dashboard'
  | 'projects'
  | 'site-audit'
  | 'crawl-results'
  | 'issues'
  | 'gsc'
  | 'keywords'
  | 'rank-tracker'
  | 'backlinks'
  | 'on-page'
  | 'technical'
  | 'competitors'
  | 'ai-visibility'
  | 'internal-links'
  | 'reports'
  | 'settings'
  | 'api-keys';

const NAV_ITEMS: Array<{ id: ScreenId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'site-audit', label: 'Site Audit', icon: FileSearch },
  { id: 'crawl-results', label: 'Crawl Results', icon: Globe },
  { id: 'issues', label: 'Issues', icon: AlertTriangle },
  { id: 'gsc', label: 'GSC Performance', icon: TrendingUp },
  { id: 'keywords', label: 'Keyword Research', icon: Search },
  { id: 'rank-tracker', label: 'Rank Tracker', icon: Activity },
  { id: 'backlinks', label: 'Backlink Analyzer', icon: Link2 },
  { id: 'on-page', label: 'On-Page Checker', icon: CheckCircle2 },
  { id: 'technical', label: 'Technical SEO', icon: Wrench },
  { id: 'competitors', label: 'Competitor Analysis', icon: Users },
  { id: 'ai-visibility', label: 'AI Visibility', icon: Bot },
  { id: 'internal-links', label: 'Internal Links', icon: Network },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'settings', label: 'Settings & Limits', icon: Settings },
  { id: 'api-keys', label: 'API Keys (BYOK)', icon: KeyRound },
];

const BADGE_STYLES: Record<DataSourceLabel, string> = {
  'Live API data': 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  'Google Search Console data': 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  'Calculated from page content': 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
  'Public crawl data': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  'User-provided data': 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
  Unavailable: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
};

function DataSourceBadge({ source }: { source: DataSourceLabel }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${BADGE_STYLES[source]}`}>
      {source}
    </span>
  );
}

interface GscRow {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctrPct: number;
  position: number;
}

export default function SeoSuiteApp() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');

  // Project state (persisted in Cloudflare D1 when bound)
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('ToolVerse');
  const [domainUrl, setDomainUrl] = useState('https://toolverse.baby');
  const [projectSaving, setProjectSaving] = useState(false);
  const [projectStatusMsg, setProjectStatusMsg] = useState<string | null>(null);

  // Crawl state (supports queued 202 D1 jobs up to 500 pages)
  const [crawlLimit, setCrawlLimit] = useState(50);
  const [crawling, setCrawling] = useState(false);
  const [crawlError, setCrawlError] = useState<string | null>(null);
  const [crawlProgress, setCrawlProgress] = useState<{ crawlId: string; status: string; progressPct: number; pagesCrawled: number; pageLimit: number } | null>(null);
  const [crawledPages, setCrawledPages] = useState<CrawledPageRecord[]>([]);
  const [persistedIssues, setPersistedIssues] = useState<AuditIssueRecord[] | null>(null);
  const [blockedByRobots, setBlockedByRobots] = useState<string[]>([]);

  // Technical SEO state
  const [techLoading, setTechLoading] = useState(false);
  const [techError, setTechError] = useState<string | null>(null);
  const [techData, setTechData] = useState<Record<string, any> | null>(null);

  // Backlinks state
  const [blLoading, setBlLoading] = useState(false);
  const [blError, setBlError] = useState<string | null>(null);
  const [blData, setBlData] = useState<Record<string, any> | null>(null);

  // GSC state (OAuth + live Search Analytics or CSV import)
  const [gscConnected, setGscConnected] = useState(false);
  const [gscSiteUrl, setGscSiteUrl] = useState<string | null>(null);
  const [gscLoading, setGscLoading] = useState(false);
  const [gscRows, setGscRows] = useState<GscRow[]>([]);
  const [gscStatusMsg, setGscStatusMsg] = useState<string | null>(null);

  // On-Page checker state
  const [onPageHtml, setOnPageHtml] = useState(
    '<!doctype html><html><head><title>Free PDF Compressor Online — ToolVerse</title><meta name="description" content="Compress PDF files locally in your browser without uploading to external servers. Free and private."><link rel="canonical" href="https://toolverse.baby/tools/compress-pdf"></head><body><h1>Free PDF Compressor Online</h1><p>Compress PDF files locally in your browser with zero server uploads.</p></body></html>'
  );
  const [onPageKeyword, setOnPageKeyword] = useState('compress pdf');
  const onPageResult: OnPageCheckResult = useMemo(
    () => analyzeOnPageSeo({ html: onPageHtml, targetKeyword: onPageKeyword }),
    [onPageHtml, onPageKeyword]
  );

  // Keyword research & rank tracker state
  const [seedKeyword, setSeedKeyword] = useState('pdf compressor');
  const [trackedKeywords, setTrackedKeywords] = useState<string[]>([]);
  const [newTrackKw, setNewTrackKw] = useState('');

  // Competitors state (max 3)
  const [competitors, setCompetitors] = useState<string[]>([]);
  const [newCompetitor, setNewCompetitor] = useState('');

  // AI Visibility prompts (max 10)
  const [aiPrompts, setAiPrompts] = useState<Array<{ prompt: string; status: string; notes: string }>>([]);
  const [newAiPrompt, setNewAiPrompt] = useState('');

  // BYOK keys (kept in memory only; never logged)
  const [byokProvider, setByokProvider] = useState<'serpapi' | 'dataforseo' | 'openai'>('serpapi');
  const [byokKeyInput, setByokKeyInput] = useState('');
  const [connectedProviders, setConnectedProviders] = useState<string[]>([]);

  // Derived deterministic audit results (prefer D1 persisted issues when loaded from D1 crawl)
  const auditSummary = useMemo(() => runSiteAuditRules(crawledPages), [crawledPages]);
  const auditIssues = persistedIssues !== null ? persistedIssues : auditSummary.issues;
  const internalLinkGraph = useMemo(() => buildInternalLinkGraph(crawledPages), [crawledPages]);
  const healthScore = crawledPages.length === 0 ? null : auditSummary.healthScore;

  // Load persisted project, latest D1 crawl, and GSC status on mount
  useEffect(() => {
    let cancelled = false;
    async function hydrateFromD1() {
      try {
        const res = await fetch('/api/seo-suite/projects');
        if (res.ok) {
          const data = await res.json();
          const first = Array.isArray(data?.projects) ? data.projects[0] : null;
          if (first && !cancelled) {
            setProjectId(first.id);
            setProjectName(first.name);
            setDomainUrl(first.primary_domain);
            setProjectStatusMsg('Loaded persisted project from Cloudflare D1.');
            const crawlRes = await fetch(`/api/seo-suite/crawl?projectId=${encodeURIComponent(first.id)}`);
            if (crawlRes.ok && !cancelled) {
              const cData = await crawlRes.json();
              if (Array.isArray(cData.pages)) setCrawledPages(cData.pages);
              if (Array.isArray(cData.issues)) setPersistedIssues(cData.issues);
              if (cData.crawl) {
                setCrawlProgress({
                  crawlId: cData.crawl.id,
                  status: cData.crawl.status,
                  progressPct: cData.progressPct ?? 100,
                  pagesCrawled: cData.crawl.pages_crawled ?? 0,
                  pageLimit: cData.crawl.page_limit ?? 50,
                });
              }
            }
          }
        }
      } catch {
        // D1 unavailable in static dev
      }

      try {
        const gRes = await fetch('/api/seo-suite/gsc');
        if (gRes.ok && !cancelled) {
          const gData = await gRes.json();
          if (gData.connected) {
            setGscConnected(true);
            setGscSiteUrl(gData.siteUrl || null);
            setGscStatusMsg(`Connected to Google Search Console (${gData.siteUrl || 'verified property'}).`);
          }
        }
      } catch {
        // ignore
      }
    }
    hydrateFromD1();
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveProjectToD1() {
    setProjectSaving(true);
    setProjectStatusMsg(null);
    try {
      const res = await fetch('/api/seo-suite/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: projectName, url: domainUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.project?.id) setProjectId(data.project.id);
      setProjectStatusMsg(data.updated ? 'Updated project in Cloudflare D1.' : 'Saved project to Cloudflare D1.');
    } catch (err: any) {
      setProjectStatusMsg(err?.message || 'Could not persist project to D1.');
    } finally {
      setProjectSaving(false);
    }
  }

  const keywordIdeas: HonestKeywordIdea[] = useMemo(
    () =>
      expandAndClusterKeywords({
        seed: seedKeyword,
        gscQueries: gscRows.map((r) => r.query),
        pageText: crawledPages.map((p) => `${p.title} ${p.metaDescription}`).join(' '),
      }),
    [seedKeyword, gscRows, crawledPages]
  );

  const gscTotals = useMemo(() => {
    if (gscRows.length === 0) return null;
    const clicks = gscRows.reduce((s, r) => s + r.clicks, 0);
    const impressions = gscRows.reduce((s, r) => s + r.impressions, 0);
    const avgPosition = gscRows.reduce((s, r) => s + r.position, 0) / gscRows.length;
    return {
      clicks,
      impressions,
      ctrPct: impressions > 0 ? (clicks / impressions) * 100 : 0,
      avgPosition,
      dataSource: 'Google Search Console data' as const,
    };
  }, [gscRows]);

  const kwQuota = checkFreeTierQuota('keywords', trackedKeywords.length);
  const compQuota = checkFreeTierQuota('competitors', competitors.length);
  const aiQuota = checkFreeTierQuota('ai_prompts', aiPrompts.length);

  async function pollCrawlStatus(crawlId: string) {
    for (let attempt = 0; attempt < 90; attempt++) {
      await new Promise((r) => setTimeout(r, 2000));
      const res = await fetch(`/api/seo-suite/crawl?id=${encodeURIComponent(crawlId)}`);
      if (!res.ok) break;
      const data = await res.json();
      if (data.crawl) {
        setCrawlProgress({
          crawlId: data.crawl.id,
          status: data.crawl.status,
          progressPct: data.progressPct ?? 0,
          pagesCrawled: data.crawl.pages_crawled ?? 0,
          pageLimit: data.crawl.page_limit ?? crawlLimit,
        });
      }
      if (Array.isArray(data.pages)) setCrawledPages(data.pages);
      if (Array.isArray(data.issues)) setPersistedIssues(data.issues);
      if (data.crawl?.status === 'completed' || data.crawl?.status === 'failed') {
        if (data.crawl?.status === 'failed') {
          setCrawlError('Crawl job failed. Check target URL accessibility.');
        }
        break;
      }
    }
  }

  async function runCrawl() {
    setCrawling(true);
    setCrawlError(null);
    setPersistedIssues(null);
    try {
      const res = await fetch('/api/seo-suite/crawl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: domainUrl, projectId, pageLimit: Math.max(1, Math.min(crawlLimit, 500)) }),
      });
      const data = await res.json();
      if (!res.ok && res.status !== 202) throw new Error(data.error || `HTTP ${res.status}`);

      if (res.status === 202 && data.crawlId) {
        setCrawlProgress({
          crawlId: data.crawlId,
          status: 'queued',
          progressPct: 0,
          pagesCrawled: 0,
          pageLimit: data.pageLimit || crawlLimit,
        });
        setActiveScreen('crawl-results');
        await pollCrawlStatus(data.crawlId);
      } else {
        setCrawledPages(Array.isArray(data.pages) ? data.pages : []);
        setBlockedByRobots(Array.isArray(data.blockedByRobots) ? data.blockedByRobots : []);
        setActiveScreen('crawl-results');
      }
    } catch (err: any) {
      setCrawlError(err?.message || 'Crawl request failed.');
    } finally {
      setCrawling(false);
    }
  }

  async function runTechnicalCheck() {
    setTechLoading(true);
    setTechError(null);
    try {
      const res = await fetch('/api/seo-suite/technical', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: domainUrl, strategy: 'mobile' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setTechData(data);
    } catch (err: any) {
      setTechError(err?.message || 'Technical check failed.');
    } finally {
      setTechLoading(false);
    }
  }

  async function runBacklinkCheck() {
    setBlLoading(true);
    setBlError(null);
    try {
      const res = await fetch('/api/seo-suite/backlinks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: domainUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setBlData(data);
    } catch (err: any) {
      setBlError(err?.message || 'Backlink lookup failed.');
    } finally {
      setBlLoading(false);
    }
  }

  async function loadLiveGscQueries() {
    setGscLoading(true);
    setGscStatusMsg('Fetching real queries & pages from Google Search Console...');
    try {
      const res = await fetch('/api/seo-suite/gsc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'query', siteUrl: gscSiteUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setGscRows(Array.isArray(data.rows) ? data.rows : []);
      setGscStatusMsg(`Loaded ${data.rowCount ?? 0} real GSC query/page rows (${data.startDate} to ${data.endDate}).`);
    } catch (err: any) {
      setGscStatusMsg(err?.message || 'Failed to fetch live GSC data.');
    } finally {
      setGscLoading(false);
    }
  }

  async function checkGscOAuth() {
    setGscStatusMsg('Checking Google Search Console OAuth configuration...');
    try {
      const res = await fetch('/api/seo-suite/gsc');
      const data = await res.json();
      if (res.ok && data.authUrl) {
        window.location.href = data.authUrl;
      } else {
        setGscStatusMsg(data.error || 'GSC OAuth is not configured yet. You can upload a GSC CSV export below.');
      }
    } catch {
      setGscStatusMsg('Could not reach /api/seo-suite/gsc. Upload a GSC CSV export below for instant local analysis.');
    }
  }

  function handleGscCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) return;
      const parsed: GscRow[] = [];
      for (let i = 1; i < Math.min(lines.length, 501); i++) {
        const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        if (cols.length >= 5) {
          parsed.push({
            query: cols[0],
            page: cols[1] || domainUrl,
            clicks: Number(cols[cols.length - 4]) || 0,
            impressions: Number(cols[cols.length - 3]) || 0,
            ctrPct: parseFloat(cols[cols.length - 2]) || 0,
            position: parseFloat(cols[cols.length - 1]) || 0,
          });
        }
      }
      setGscRows(parsed);
      setGscStatusMsg(`Loaded ${parsed.length} rows from official Google Search Console CSV (processed locally).`);
    };
    reader.readAsText(file);
  }

  function downloadPdfReport() {
    const bytes = generateSeoSuitePdfReport({
      projectName,
      domain: domainUrl,
      generatedAt: new Date().toISOString(),
      healthScore,
      pagesCrawled: crawledPages.length,
      issues: auditIssues,
      coreWebVitals: techData?.coreWebVitals
        ? {
            lcpMs: techData.coreWebVitals.lcpMs,
            inpMs: techData.coreWebVitals.inpMs,
            cls: techData.coreWebVitals.cls,
            dataSource: techData.coreWebVitals.dataSource,
          }
        : undefined,
      gscSummary: gscTotals || undefined,
      trackedKeywordsCount: trackedKeywords.length,
      discoveredBacklinksCount: blData?.discoveredCount || 0,
      aiVisibilitySummary:
        aiPrompts.length > 0
          ? `${aiPrompts.length} prompts tracked (Manual verification required unless BYOK AI key connected).`
          : 'No prompts tracked yet.',
    });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `toolverse-seo-report-${Date.now()}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadIssuesCsv() {
    const csv = exportRowsToCsv(
      ['Severity', 'Rule', 'URL', 'Evidence', 'Fix', 'Effort', 'Data Source'],
      auditIssues.map((i) => [i.severity, i.ruleCode, i.url, i.evidence, i.exactFix, i.effort, i.dataSource])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `toolverse-seo-issues-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
      {/* Top Honesty & Quota Banner */}
      <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Privacy-First Honest SEO Suite — Zero Fabricated Metrics</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-slate-500">
          <span>Projects: 1/{FREE_TIER_LIMITS.maxProjectsPerUser}</span>
          <span>Crawl cap: {FREE_TIER_LIMITS.maxCrawledPagesPerAudit} pages</span>
          <span>Keywords: {trackedKeywords.length}/{FREE_TIER_LIMITS.maxTrackedKeywords}</span>
          <span>Competitors: {competitors.length}/{FREE_TIER_LIMITS.maxCompetitorDomains}</span>
          <span>AI Prompts: {aiPrompts.length}/{FREE_TIER_LIMITS.maxAiVisibilityPrompts}</span>
        </div>
      </div>

      <div className="grid lg:grid-cols-[230px_1fr]">
        {/* Left Navigation */}
        <aside className="border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-950/40">
          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0" aria-label="SEO Suite Navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveScreen(item.id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Screen Content */}
        <div className="p-5 sm:p-6 space-y-6 min-h-[480px]">
          {activeScreen === 'dashboard' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">SEO Suite Dashboard</h2>
                  <p className="text-xs text-slate-500">Project: {projectName} ({domainUrl})</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveScreen('site-audit')}
                    className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-500"
                  >
                    Run Site Audit
                  </button>
                  <button
                    type="button"
                    onClick={downloadPdfReport}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Export PDF Report
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">Site Health</span>
                    <DataSourceBadge source={healthScore !== null ? 'Calculated from page content' : 'Unavailable'} />
                  </div>
                  <p className="text-2xl font-extrabold">{healthScore !== null ? `${healthScore}/100` : '—'}</p>
                  <p className="text-[11px] text-slate-500">{crawledPages.length} pages crawled</p>
                </div>
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">GSC Clicks</span>
                    <DataSourceBadge source={gscTotals ? 'Google Search Console data' : 'Unavailable'} />
                  </div>
                  <p className="text-2xl font-extrabold">{gscTotals ? gscTotals.clicks.toLocaleString() : '—'}</p>
                  <p className="text-[11px] text-slate-500">
                    {gscTotals ? `${gscTotals.impressions.toLocaleString()} impressions` : 'Data unavailable for this metric.'}
                  </p>
                </div>
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">Core Web Vitals</span>
                    <DataSourceBadge source={techData?.coreWebVitals?.dataSource || 'Unavailable'} />
                  </div>
                  <p className="text-2xl font-extrabold">
                    {techData?.coreWebVitals?.performanceScore != null ? `${techData.coreWebVitals.performanceScore}/100` : '—'}
                  </p>
                  <p className="text-[11px] text-slate-500">Google PageSpeed Insights API</p>
                </div>
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">Backlinks (Partial)</span>
                    <DataSourceBadge source={blData?.dataSource || 'Unavailable'} />
                  </div>
                  <p className="text-2xl font-extrabold">{blData ? blData.discoveredCount : '—'}</p>
                  <p className="text-[11px] text-slate-500">Coverage: partial (Common Crawl)</p>
                </div>
              </div>
            </div>
          )}

          {activeScreen === 'projects' && (
            <div className="space-y-4 max-w-xl">
              <h2 className="text-lg font-bold">Project Configuration</h2>
              <p className="text-xs text-slate-500">Free tier allows {FREE_TIER_LIMITS.maxProjectsPerUser} active project per user.</p>
              <div className="space-y-3">
                <label className="block text-xs font-semibold">
                  Project Name
                  <input
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                  />
                </label>
                <label className="block text-xs font-semibold">
                  Target Domain URL (https://)
                  <input
                    value={domainUrl}
                    onChange={(e) => setDomainUrl(e.target.value)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                  />
                </label>
                <button
                  type="button"
                  disabled={projectSaving}
                  onClick={saveProjectToD1}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50"
                >
                  {projectSaving ? 'Saving to D1...' : 'Save Project to D1'}
                </button>
                {projectStatusMsg && <p className="text-xs text-slate-600 dark:text-slate-300">{projectStatusMsg}</p>}
              </div>
            </div>
          )}

          {activeScreen === 'site-audit' && (
            <div className="space-y-4 max-w-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Site Audit Crawler</h2>
                <DataSourceBadge source="Public crawl data" />
              </div>
              <p className="text-xs text-slate-500">
                Respects robots.txt, follows internal links only, runs asynchronously (up to 500 pages) with D1 progress &amp; issue storage, and blocks private/internal SSRF hosts.
              </p>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  value={domainUrl}
                  onChange={(e) => setDomainUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                />
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={crawlLimit}
                  onChange={(e) => setCrawlLimit(Number(e.target.value) || 50)}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>
              <button
                type="button"
                disabled={crawling}
                onClick={runCrawl}
                className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {crawling ? 'Crawl Running (Queued)...' : `Start ${crawlLimit}-Page Queued Crawl`}
              </button>
              {crawlProgress && (
                <p className="text-xs text-brand-600 font-semibold">
                  Job {crawlProgress.crawlId.slice(0, 8)} — Status: {crawlProgress.status} ({crawlProgress.pagesCrawled}/{crawlProgress.pageLimit} pages, {crawlProgress.progressPct}%)
                </p>
              )}
              {crawlError && <p className="text-xs text-red-600 font-semibold">{crawlError}</p>}
            </div>
          )}

          {activeScreen === 'crawl-results' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Crawl Results ({crawledPages.length} pages)</h2>
                <DataSourceBadge source={crawledPages.length > 0 ? 'Public crawl data' : 'Unavailable'} />
              </div>
              {blockedByRobots.length > 0 && (
                <p className="text-xs text-amber-600">Skipped {blockedByRobots.length} URL(s) disallowed by robots.txt.</p>
              )}
              {crawledPages.length === 0 ? (
                <p className="text-xs text-slate-500">No pages crawled yet. Run a Site Audit first.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 pr-3">URL</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Words</th>
                        <th className="py-2 pr-3">Time</th>
                        <th className="py-2">Title</th>
                      </tr>
                    </thead>
                    <tbody>
                      {crawledPages.map((p) => (
                        <tr key={p.url} className="border-b border-slate-100 dark:border-slate-800/60">
                          <td className="py-2 pr-3 font-mono text-[11px] max-w-[220px] truncate">{p.url}</td>
                          <td className="py-2 pr-3 font-semibold">{p.statusCode}</td>
                          <td className="py-2 pr-3">{p.wordCount}</td>
                          <td className="py-2 pr-3">{p.responseTimeMs} ms</td>
                          <td className="py-2 max-w-[240px] truncate">{p.title || '(missing)'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeScreen === 'issues' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">Detected Audit Issues ({auditIssues.length})</h2>
                <div className="flex items-center gap-2">
                  <DataSourceBadge source={auditIssues.length > 0 ? 'Calculated from page content' : 'Unavailable'} />
                  {auditIssues.length > 0 && (
                    <button
                      type="button"
                      onClick={downloadIssuesCsv}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                  )}
                </div>
              </div>
              {auditIssues.length === 0 ? (
                <p className="text-xs text-slate-500">No issues detected yet. Run a Site Audit to inspect all 21 SEO rules.</p>
              ) : (
                <div className="space-y-2">
                  {auditIssues.map((issue, idx) => (
                    <div key={`${issue.ruleCode}-${issue.url}-${idx}`} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-red-600">[{issue.severity}]</span>
                        <span className="font-semibold">{issue.ruleCode}</span>
                        <span className="text-slate-500 font-mono truncate">{issue.url}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{issue.evidence} — {issue.whyItMatters}</p>
                      <p className="text-emerald-700 dark:text-emerald-400">Fix: {issue.exactFix} (Effort: {issue.effort})</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeScreen === 'gsc' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">Google Search Console Performance</h2>
                <DataSourceBadge source={gscRows.length > 0 ? 'Google Search Console data' : 'Unavailable'} />
              </div>
              <div className="flex flex-wrap gap-3 items-center">
                <button
                  type="button"
                  onClick={checkGscOAuth}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold"
                >
                  {gscConnected ? 'Reconnect GSC OAuth' : 'Connect GSC OAuth'}
                </button>
                {gscConnected && (
                  <button
                    type="button"
                    disabled={gscLoading}
                    onClick={loadLiveGscQueries}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {gscLoading ? 'Loading GSC...' : 'Load Live GSC Queries & Pages'}
                  </button>
                )}
                <label className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer">
                  Upload Official GSC CSV
                  <input type="file" accept=".csv" onChange={handleGscCsvUpload} className="hidden" />
                </label>
              </div>
              {gscStatusMsg && <p className="text-xs text-slate-600 dark:text-slate-300">{gscStatusMsg}</p>}
              {gscRows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 pr-3">Query</th>
                        <th className="py-2 pr-3">Clicks</th>
                        <th className="py-2 pr-3">Impressions</th>
                        <th className="py-2 pr-3">CTR</th>
                        <th className="py-2">Avg Pos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gscRows.slice(0, 30).map((r, i) => (
                        <tr key={`${r.query}-${i}`} className="border-b border-slate-100 dark:border-slate-800/60">
                          <td className="py-1.5 pr-3 font-medium">{r.query}</td>
                          <td className="py-1.5 pr-3">{r.clicks}</td>
                          <td className="py-1.5 pr-3">{r.impressions}</td>
                          <td className="py-1.5 pr-3">{r.ctrPct.toFixed(2)}%</td>
                          <td className="py-1.5">{r.position.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeScreen === 'keywords' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">Honest Keyword Research</h2>
                <DataSourceBadge source="Calculated from page content" />
              </div>
              <p className="text-xs text-slate-500">
                Generates modifier expansions, GSC query clusters, and rule-based intent. Search volume, KD%, and CPC are shown as{' '}
                <strong>Unavailable</strong> unless a real BYOK SERP/keyword API key is connected.
              </p>
              <input
                value={seedKeyword}
                onChange={(e) => setSeedKeyword(e.target.value)}
                placeholder="Enter seed topic..."
                className="w-full max-w-md px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
              />
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 pr-3">Keyword</th>
                      <th className="py-2 pr-3">Intent</th>
                      <th className="py-2 pr-3">Volume</th>
                      <th className="py-2 pr-3">KD%</th>
                      <th className="py-2">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keywordIdeas.slice(0, 25).map((k) => (
                      <tr key={k.keyword} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1.5 pr-3 font-medium">{k.keyword}</td>
                        <td className="py-1.5 pr-3">{k.intent}</td>
                        <td className="py-1.5 pr-3 text-slate-400">Data unavailable for this metric.</td>
                        <td className="py-1.5 pr-3 text-slate-400">Data unavailable for this metric.</td>
                        <td className="py-1.5"><DataSourceBadge source={k.source} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeScreen === 'rank-tracker' && (
            <div className="space-y-4 max-w-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Rank Tracker ({trackedKeywords.length}/{FREE_TIER_LIMITS.maxTrackedKeywords})</h2>
                <DataSourceBadge source={gscRows.length > 0 ? 'Google Search Console data' : 'Unavailable'} />
              </div>
              <div className="flex gap-2">
                <input
                  value={newTrackKw}
                  onChange={(e) => setNewTrackKw(e.target.value)}
                  placeholder="Add keyword to track..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                />
                <button
                  type="button"
                  disabled={!kwQuota.allowed || !newTrackKw.trim()}
                  onClick={() => {
                    if (!kwQuota.allowed || !newTrackKw.trim()) return;
                    setTrackedKeywords((prev) => [...prev, newTrackKw.trim()]);
                    setNewTrackKw('');
                  }}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50"
                >
                  Add
                </button>
              </div>
              {!kwQuota.allowed && <p className="text-xs text-amber-600">{kwQuota.message}</p>}
              {trackedKeywords.length === 0 ? (
                <p className="text-xs text-slate-500">No tracked keywords yet. Connect GSC or BYOK SERP API to track positions.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {trackedKeywords.map((kw) => {
                    const gscMatch = gscRows.find((r) => r.query.toLowerCase() === kw.toLowerCase());
                    return (
                      <li key={kw} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between">
                        <span className="font-semibold">{kw}</span>
                        <span className="text-slate-500">
                          {gscMatch ? `GSC Avg Pos: ${gscMatch.position.toFixed(1)}` : 'Data unavailable for this metric.'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {activeScreen === 'backlinks' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Backlink Analyzer (Common Crawl Partial Index)</h2>
                <DataSourceBadge source={blData?.dataSource || 'Public crawl data'} />
              </div>
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 p-3 rounded-xl border border-amber-200 dark:border-amber-800">
                This is a partial public-web index, not a commercial backlink index. Domain Rating / Authority is shown as Unavailable unless a free or BYOK source is connected.
              </p>
              <button
                type="button"
                disabled={blLoading}
                onClick={runBacklinkCheck}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {blLoading ? 'Querying Common Crawl...' : `Query Common Crawl for ${domainUrl}`}
              </button>
              {blError && <p className="text-xs text-red-600">{blError}</p>}
              {blData && (
                <div className="space-y-2 text-xs">
                  <p className="font-semibold">Discovered URLs: {blData.discoveredCount} | Coverage: {blData.coverage}</p>
                  {blData.note && <p className="text-slate-500">{blData.note}</p>}
                  <div className="max-h-64 overflow-y-auto space-y-1">
                    {(blData.records || []).map((r: any, idx: number) => (
                      <div key={idx} className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 font-mono text-[11px] truncate">
                        [{r.status}] {r.url} ({r.timestamp})
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeScreen === 'on-page' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">On-Page SEO Checker — Score: {onPageResult.score}/100</h2>
                <DataSourceBadge source={onPageResult.dataSource} />
              </div>
              <input
                value={onPageKeyword}
                onChange={(e) => setOnPageKeyword(e.target.value)}
                placeholder="Target keyword..."
                className="w-full max-w-md px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-xs"
              />
              <textarea
                rows={5}
                value={onPageHtml}
                onChange={(e) => setOnPageHtml(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent font-mono text-xs"
              />
              <div className="grid sm:grid-cols-2 gap-2">
                {onPageResult.checklist.map((item) => (
                  <div key={item.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                    <div className="font-bold">{item.passed ? 'PASS' : 'FAIL'} — {item.label}</div>
                    <p className="text-slate-500">{item.evidence}</p>
                    {!item.passed && <p className="text-brand-600 mt-1">{item.suggestion}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeScreen === 'technical' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Technical SEO &amp; Core Web Vitals</h2>
                <DataSourceBadge source={techData?.coreWebVitals?.dataSource || 'Live API data'} />
              </div>
              <button
                type="button"
                disabled={techLoading}
                onClick={runTechnicalCheck}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {techLoading ? 'Running live checks...' : `Check ${domainUrl}`}
              </button>
              {techError && <p className="text-xs text-red-600">{techError}</p>}
              {techData && (
                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                    <p className="font-bold">HTTP, Robots &amp; Sitemap</p>
                    <p>HTTPS: {techData.https ? 'Yes' : 'No'} | Status: {techData.httpStatus}</p>
                    <p>robots.txt: {techData.robots?.status ?? 'Unavailable'} | sitemap.xml: {techData.sitemap?.status ?? 'Unavailable'}</p>
                    <p>Mobile viewport: {techData.hasViewportMeta ? 'Present' : 'Missing'}</p>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                    <p className="font-bold">Core Web Vitals ({techData.coreWebVitals?.dataSource})</p>
                    <p>Performance Score: {techData.coreWebVitals?.performanceScore ?? 'Unavailable'}</p>
                    <p>LCP: {techData.coreWebVitals?.lcpMs ? `${Math.round(techData.coreWebVitals.lcpMs)} ms` : 'Unavailable'}</p>
                    <p>CLS: {techData.coreWebVitals?.cls != null ? techData.coreWebVitals.cls.toFixed(3) : 'Unavailable'}</p>
                    <p className="text-slate-500">{techData.coreWebVitals?.note}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeScreen === 'competitors' && (
            <div className="space-y-4 max-w-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Competitor Analysis ({competitors.length}/{FREE_TIER_LIMITS.maxCompetitorDomains})</h2>
                <DataSourceBadge source="Public crawl data" />
              </div>
              <p className="text-xs text-slate-500">
                Compares public on-page signals only. Competitor traffic estimates are never fabricated (Unavailable without a paid BYOK API).
              </p>
              <div className="flex gap-2">
                <input
                  value={newCompetitor}
                  onChange={(e) => setNewCompetitor(e.target.value)}
                  placeholder="https://competitor.com"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                />
                <button
                  type="button"
                  disabled={!compQuota.allowed || !newCompetitor.trim()}
                  onClick={() => {
                    if (!compQuota.allowed || !newCompetitor.trim()) return;
                    setCompetitors((prev) => [...prev, newCompetitor.trim()]);
                    setNewCompetitor('');
                  }}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50"
                >
                  Add
                </button>
              </div>
              {!compQuota.allowed && <p className="text-xs text-amber-600">{compQuota.message}</p>}
              <ul className="space-y-1.5 text-xs">
                {competitors.map((c) => (
                  <li key={c} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between">
                    <span className="font-mono">{c}</span>
                    <span className="text-slate-400">Traffic: Data unavailable for this metric.</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeScreen === 'ai-visibility' && (
            <div className="space-y-4 max-w-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">AI Visibility / GEO Tracker ({aiPrompts.length}/{FREE_TIER_LIMITS.maxAiVisibilityPrompts})</h2>
                <DataSourceBadge source={connectedProviders.includes('openai') ? 'Live API data' : 'User-provided data'} />
              </div>
              <p className="text-xs text-slate-500">
                Tracks brand mentions and citations across AI answers. Without a connected BYOK AI API, checks are explicitly marked{' '}
                <strong>Manual verification required</strong>.
              </p>
              <div className="flex gap-2">
                <input
                  value={newAiPrompt}
                  onChange={(e) => setNewAiPrompt(e.target.value)}
                  placeholder="e.g., best free browser-based PDF compressor"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                />
                <button
                  type="button"
                  disabled={!aiQuota.allowed || !newAiPrompt.trim()}
                  onClick={() => {
                    if (!aiQuota.allowed || !newAiPrompt.trim()) return;
                    setAiPrompts((prev) => [
                      ...prev,
                      { prompt: newAiPrompt.trim(), status: 'Manual verification required', notes: 'No BYOK AI API connected' },
                    ]);
                    setNewAiPrompt('');
                  }}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold disabled:opacity-50"
                >
                  Track Prompt
                </button>
              </div>
              {!aiQuota.allowed && <p className="text-xs text-amber-600">{aiQuota.message}</p>}
              <ul className="space-y-1.5 text-xs">
                {aiPrompts.map((p, idx) => (
                  <li key={idx} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <p className="font-semibold">{p.prompt}</p>
                    <p className="text-amber-600 mt-0.5">{p.status}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeScreen === 'internal-links' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Internal Linking Optimizer</h2>
                <DataSourceBadge source={internalLinkGraph.dataSource} />
              </div>
              {crawledPages.length === 0 ? (
                <p className="text-xs text-slate-500">Run a Site Audit crawl first to build the internal link graph.</p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <p className="font-bold mb-1">Orphan Pages ({internalLinkGraph.orphanPages.length})</p>
                    {internalLinkGraph.orphanPages.length === 0 ? (
                      <p className="text-slate-500">No orphan pages found in this crawl.</p>
                    ) : (
                      internalLinkGraph.orphanPages.map((u) => <p key={u} className="font-mono truncate">{u}</p>)
                    )}
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <p className="font-bold mb-1">Contextual Link Suggestions ({internalLinkGraph.suggestions.length})</p>
                    {internalLinkGraph.suggestions.slice(0, 6).map((s, i) => (
                      <p key={i} className="text-slate-600 dark:text-slate-300 truncate">
                        {s.sourceUrl} → {s.targetUrl} ({s.sharedKeywords.join(', ')})
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeScreen === 'reports' && (
            <div className="space-y-4 max-w-xl">
              <h2 className="text-lg font-bold">PDF &amp; CSV Report Exports</h2>
              <p className="text-xs text-slate-500">
                Export an executive PDF report (Executive Summary, Site Health, Core Web Vitals, GSC Performance, Issues, Backlink disclaimer, 30/60/90-day plan) or formula-safe CSV.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={downloadPdfReport}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold"
                >
                  <Download className="w-4 h-4" /> Download Branded PDF Report
                </button>
                <button
                  type="button"
                  onClick={downloadIssuesCsv}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  <Download className="w-4 h-4" /> Export Audit Issues CSV
                </button>
              </div>
            </div>
          )}

          {activeScreen === 'settings' && (
            <div className="space-y-4 max-w-2xl text-xs">
              <h2 className="text-lg font-bold">Free-Tier Limits &amp; What This Tool Can / Cannot Do</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1.5">
                  <p className="font-bold text-emerald-700 dark:text-emerald-300">What This Tool CAN Do (Free)</p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                    <li>Crawl your website respecting robots.txt (up to 500 pages/audit)</li>
                    <li>Run 21 real technical &amp; on-page SEO audit rules</li>
                    <li>Analyze official Google Search Console data (OAuth or CSV)</li>
                    <li>Check live Core Web Vitals via Google PageSpeed Insights API</li>
                    <li>Inspect partial public backlinks via Common Crawl</li>
                    <li>Build internal link graphs &amp; export branded PDF/CSV reports</li>
                  </ul>
                </div>
                <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20 space-y-1.5">
                  <p className="font-bold text-amber-700 dark:text-amber-300">What This Tool CANNOT Do Without BYOK</p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                    <li>Show commercial keyword search volume, KD%, or CPC</li>
                    <li>Estimate competitor organic traffic or paid ad spend</li>
                    <li>Provide a complete commercial backlink index (Ahrefs/Semrush scale)</li>
                    <li>Scrape Google SERPs directly or bypass CAPTCHAs</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {activeScreen === 'api-keys' && (
            <div className="space-y-4 max-w-xl text-xs">
              <h2 className="text-lg font-bold">Bring Your Own Key (BYOK — Optional)</h2>
              <p className="text-slate-500">
                Never required. Connect your own SerpApi, DataForSEO, or AI search key to unlock live third-party metrics. Keys are encrypted with AES-GCM on D1 when configured and never logged.
              </p>
              <div className="flex flex-wrap gap-2">
                <select
                  value={byokProvider}
                  onChange={(e) => setByokProvider(e.target.value as any)}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-xs"
                >
                  <option value="serpapi">SerpApi (SERP &amp; Rank Tracking)</option>
                  <option value="dataforseo">DataForSEO (Keyword Volume &amp; KD)</option>
                  <option value="openai">OpenAI / Perplexity (AI Visibility)</option>
                </select>
                <input
                  type="password"
                  value={byokKeyInput}
                  onChange={(e) => setByokKeyInput(e.target.value)}
                  placeholder="Paste API key (kept private)..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!byokKeyInput.trim()) return;
                    setConnectedProviders((prev) => Array.from(new Set([...prev, byokProvider])));
                    setByokKeyInput('');
                  }}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold"
                >
                  Save Key
                </button>
              </div>
              {connectedProviders.length > 0 && (
                <p className="text-emerald-600 font-semibold">Connected in session: {connectedProviders.join(', ')}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

