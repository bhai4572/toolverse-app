-- ToolVerse Free Privacy-First SEO Suite — Cloudflare D1 Initial Schema
-- Migration: 0001_seo_suite_init.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  plan TEXT NOT NULL DEFAULT 'free',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  primary_domain TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_domains (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'primary', -- primary | competitor
  verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS gsc_connections (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  site_url TEXT NOT NULL,
  encrypted_access_token TEXT NOT NULL,
  encrypted_refresh_token TEXT NOT NULL,
  token_expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'connected',
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crawls (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  domain TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', -- queued | running | completed | cancelled | failed
  page_limit INTEGER NOT NULL DEFAULT 100,
  pages_crawled INTEGER NOT NULL DEFAULT 0,
  issues_found INTEGER NOT NULL DEFAULT 0,
  health_score INTEGER,
  r2_snapshot_key TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS crawl_urls (
  id TEXT PRIMARY KEY,
  crawl_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  url TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_time_ms INTEGER NOT NULL,
  page_size_bytes INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  content_type TEXT,
  title TEXT,
  meta_description TEXT,
  h1_text TEXT,
  h1_count INTEGER NOT NULL DEFAULT 0,
  canonical_url TEXT,
  is_noindex INTEGER NOT NULL DEFAULT 0,
  is_nofollow INTEGER NOT NULL DEFAULT 0,
  has_hreflang INTEGER NOT NULL DEFAULT 0,
  internal_links_count INTEGER NOT NULL DEFAULT 0,
  external_links_count INTEGER NOT NULL DEFAULT 0,
  images_missing_alt INTEGER NOT NULL DEFAULT 0,
  schema_count INTEGER NOT NULL DEFAULT 0,
  click_depth INTEGER NOT NULL DEFAULT 0,
  redirect_chain_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (crawl_id) REFERENCES crawls(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_rules (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL, -- Critical | High | Medium | Low
  why_it_matters TEXT NOT NULL,
  exact_fix TEXT NOT NULL,
  effort TEXT NOT NULL DEFAULT 'Low',
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS crawl_issues (
  id TEXT PRIMARY KEY,
  crawl_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  rule_code TEXT NOT NULL,
  severity TEXT NOT NULL,
  url TEXT NOT NULL,
  evidence TEXT NOT NULL,
  why_it_matters TEXT NOT NULL,
  exact_fix TEXT NOT NULL,
  effort TEXT NOT NULL DEFAULT 'Low',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (crawl_id) REFERENCES crawls(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_results (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  crawl_id TEXT,
  domain TEXT NOT NULL,
  audit_type TEXT NOT NULL, -- site_audit | on_page | technical | psi
  score INTEGER,
  data_source TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS keywords (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  keyword TEXT NOT NULL,
  intent TEXT,
  cluster_name TEXT,
  target_url TEXT,
  data_source TEXT NOT NULL DEFAULT 'User-provided data',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS keyword_rankings (
  id TEXT PRIMARY KEY,
  keyword_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  position REAL,
  clicks INTEGER,
  impressions INTEGER,
  ctr REAL,
  serp_features_json TEXT,
  ranking_url TEXT,
  data_source TEXT NOT NULL, -- Google Search Console data | Live API data | Unavailable
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (keyword_id) REFERENCES keywords(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS backlink_sources (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  coverage_label TEXT NOT NULL DEFAULT 'partial',
  disclaimer TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS backlinks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  source_id TEXT,
  target_domain TEXT NOT NULL,
  referring_url TEXT NOT NULL,
  referring_domain TEXT NOT NULL,
  anchor_text TEXT,
  rel_type TEXT NOT NULL DEFAULT 'unknown', -- follow | nofollow | unknown
  first_seen TEXT,
  last_seen TEXT,
  data_source TEXT NOT NULL DEFAULT 'Public crawl data',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (source_id) REFERENCES backlink_sources(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS ai_visibility_checks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'manual',
  brand_mentioned INTEGER NOT NULL DEFAULT 0,
  brand_cited INTEGER NOT NULL DEFAULT 0,
  sentiment TEXT DEFAULT 'neutral',
  cited_urls_json TEXT,
  competitor_urls_json TEXT,
  status TEXT NOT NULL DEFAULT 'manual_required', -- verified | manual_required | unavailable
  data_source TEXT NOT NULL DEFAULT 'User-provided data',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'pdf', -- pdf | csv
  r2_key TEXT,
  status TEXT NOT NULL DEFAULT 'ready',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS api_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project_id TEXT,
  endpoint TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  quota_bucket TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL, -- serpapi | dataforseo | openpagerank | psi
  encrypted_key TEXT NOT NULL,
  key_hint TEXT NOT NULL, -- last 4 chars only
  status TEXT NOT NULL DEFAULT 'active',
  last_accessed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_queue (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  job_type TEXT NOT NULL, -- site_crawl | gsc_sync | backlink_discovery | pdf_report
  status TEXT NOT NULL DEFAULT 'queued', -- queued | running | completed | failed | cancelled
  progress_pct INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- Required indexes on project_id, domain, created_at, status, and keyword_id
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_projects_domain ON projects(primary_domain);
CREATE INDEX IF NOT EXISTS idx_project_domains_project ON project_domains(project_id, domain);
CREATE INDEX IF NOT EXISTS idx_gsc_connections_project ON gsc_connections(project_id, status);
CREATE INDEX IF NOT EXISTS idx_crawls_project_status ON crawls(project_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_crawls_domain ON crawls(domain, created_at);
CREATE INDEX IF NOT EXISTS idx_crawl_urls_project ON crawl_urls(project_id, crawl_id);
CREATE INDEX IF NOT EXISTS idx_crawl_issues_project_status ON crawl_issues(project_id, status, severity);
CREATE INDEX IF NOT EXISTS idx_audit_results_project ON audit_results(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_keywords_project_status ON keywords(project_id, status);
CREATE INDEX IF NOT EXISTS idx_keyword_rankings_keyword ON keyword_rankings(keyword_id, created_at);
CREATE INDEX IF NOT EXISTS idx_keyword_rankings_project ON keyword_rankings(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_backlinks_project_domain ON backlinks(project_id, target_domain, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_visibility_project ON ai_visibility_checks(project_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_project ON reports(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_api_usage_user ON api_usage(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_user_api_keys_user ON user_api_keys(user_id, status);
CREATE INDEX IF NOT EXISTS idx_job_queue_project_status ON job_queue(project_id, status, created_at);

-- Seed default partial public backlink source
INSERT OR IGNORE INTO backlink_sources (id, name, coverage_label, disclaimer)
VALUES (
  'common-crawl',
  'Common Crawl Public Web Index',
  'partial',
  'This is a partial public-web index, not a commercial backlink index.'
);

