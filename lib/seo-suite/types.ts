/**
 * Core types and non-negotiable data honesty labels for the ToolVerse Free SEO Suite.
 */

export type DataSourceLabel =
  | 'Live API data'
  | 'Google Search Console data'
  | 'Calculated from page content'
  | 'Public crawl data'
  | 'User-provided data'
  | 'Unavailable';

export type IssueSeverity = 'Critical' | 'High' | 'Medium' | 'Low';

export const FREE_TIER_LIMITS = {
  maxProjectsPerUser: 1,
  maxCrawledPagesPerAudit: 500,
  maxFullCrawlsPerWeek: 1,
  maxTrackedKeywords: 20,
  maxCompetitorDomains: 3,
  maxAiVisibilityPrompts: 10,
  csvExportAllowed: true,
  pdfExportAllowed: true,
} as const;

export interface CrawledPageRecord {
  url: string;
  statusCode: number;
  responseTimeMs: number;
  pageSizeBytes: number;
  wordCount: number;
  contentType: string;
  title: string;
  metaDescription: string;
  h1List: string[];
  headings: Array<{ tag: string; text: string }>;
  canonicalUrl: string | null;
  isNoindex: boolean;
  isNofollow: boolean;
  hasHreflang: boolean;
  internalLinks: Array<{ href: string; anchor: string }>;
  externalLinks: Array<{ href: string; anchor: string }>;
  images: Array<{ src: string; alt: string; sizeBytes?: number }>;
  schemaBlocks: Array<{ raw: string; validJson: boolean; types: string[] }>;
  redirectChain: Array<{ url: string; status: number }>;
  hasMixedContent: boolean;
  hasInsecureForm: boolean;
  missingSecurityHeaders: string[];
  inSitemap?: boolean;
  contentHash?: string;
}

export interface AuditIssueRecord {
  ruleCode: string;
  severity: IssueSeverity;
  url: string;
  evidence: string;
  whyItMatters: string;
  exactFix: string;
  effort: 'Low' | 'Medium' | 'High';
  dataSource: DataSourceLabel;
}

export interface InternalLinkSuggestion {
  sourceUrl: string;
  targetUrl: string;
  sharedKeywords: string[];
  reason: string;
}

export interface InternalLinkGraphReport {
  dataSource: 'Calculated from page content';
  totalPages: number;
  orphanPages: string[];
  lowInboundPages: Array<{ url: string; inboundCount: number }>;
  clickDepth: Record<string, number>;
  overusedAnchors: Array<{ anchor: string; count: number }>;
  suggestions: InternalLinkSuggestion[];
}

export interface OnPageCheckResult {
  dataSource: 'Calculated from page content';
  score: number;
  checklist: Array<{
    id: string;
    label: string;
    passed: boolean;
    evidence: string;
    suggestion: string;
  }>;
  beforeAfterExamples: Array<{
    element: string;
    before: string;
    after: string;
  }>;
  metrics: {
    titleLength: number;
    metaDescriptionLength: number;
    h1Count: number;
    wordCount: number;
    keywordDensityPct: number | null;
    internalLinks: number;
    externalLinks: number;
    imageAltCoveragePct: number;
    schemaCount: number;
    readabilityGrade: number;
    hasCanonical: boolean;
    isIndexable: boolean;
    hasOpenGraph: boolean;
    hasTwitterCard: boolean;
  };
}

export interface HonestKeywordIdea {
  keyword: string;
  intent: 'Informational' | 'Commercial' | 'Transactional' | 'Navigational';
  cluster: string;
  source: DataSourceLabel;
  searchVolume: number | null;
  difficulty: number | null;
  cpc: number | null;
}

export interface QuotaCheckResult {
  allowed: boolean;
  limit: number;
  used: number;
  remaining: number;
  message?: string;
}

export interface SeoReportPayload {
  projectName: string;
  domain: string;
  generatedAt: string;
  healthScore: number | null;
  pagesCrawled: number;
  issues: AuditIssueRecord[];
  coreWebVitals?: {
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
    dataSource: DataSourceLabel;
  };
  gscSummary?: {
    clicks: number;
    impressions: number;
    ctrPct: number;
    avgPosition: number;
    dataSource: DataSourceLabel;
  };
  trackedKeywordsCount: number;
  discoveredBacklinksCount: number;
  aiVisibilitySummary: string;
}

