-- ToolVerse Production Job Board — Cloudflare D1 Schema
-- Migration: 0002_job_board_init.sql
-- Contains real geographic/category taxonomy ONLY (zero fake jobs or fake companies).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS countries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  iso2 TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS provinces (
  id TEXT PRIMARY KEY,
  country_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (country_id) REFERENCES countries(id) ON DELETE CASCADE,
  UNIQUE(country_id, slug)
);

CREATE TABLE IF NOT EXISTS cities (
  id TEXT PRIMARY KEY,
  country_id TEXT NOT NULL,
  province_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (country_id) REFERENCES countries(id) ON DELETE CASCADE,
  FOREIGN KEY (province_id) REFERENCES provinces(id) ON DELETE CASCADE,
  UNIQUE(country_id, province_id, slug)
);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  logo_url TEXT,
  logo_alt TEXT,
  website TEXT,
  description TEXT,
  industry TEXT,
  company_size TEXT,
  country_id TEXT,
  city_id TEXT,
  is_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (country_id) REFERENCES countries(id),
  FOREIGN KEY (city_id) REFERENCES cities(id)
);

CREATE TABLE IF NOT EXISTS job_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  parent_id TEXT,
  description TEXT,
  icon TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (parent_id) REFERENCES job_categories(id)
);

CREATE TABLE IF NOT EXISTS job_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS experience_levels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS job_board_users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer', -- admin | editor | viewer
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  external_id TEXT UNIQUE,
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  company_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  job_type_id TEXT NOT NULL,
  experience_level_id TEXT NOT NULL,
  country_id TEXT NOT NULL,
  province_id TEXT,
  city_id TEXT NOT NULL,
  address TEXT,
  postal_code TEXT,
  is_remote INTEGER NOT NULL DEFAULT 0,
  is_hybrid INTEGER NOT NULL DEFAULT 0,
  description_html TEXT NOT NULL,
  responsibilities_html TEXT,
  requirements_html TEXT,
  benefits_html TEXT,
  skills TEXT, -- comma-separated or JSON array
  education_requirements TEXT,
  experience_requirements TEXT,
  salary_min REAL,
  salary_max REAL,
  salary_currency TEXT,
  salary_period TEXT, -- YEAR | MONTH | WEEK | DAY | HOUR
  is_salary_visible INTEGER NOT NULL DEFAULT 0,
  vacancies INTEGER NOT NULL DEFAULT 1,
  application_method TEXT NOT NULL DEFAULT 'external', -- internal | external | email
  apply_url TEXT,
  apply_email TEXT,
  contact_email TEXT,
  date_posted TEXT,
  valid_through TEXT,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | pending_review | scheduled | published | expired | deleted
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_urgent INTEGER NOT NULL DEFAULT 0,
  views_count INTEGER NOT NULL DEFAULT 0,
  apply_clicks INTEGER NOT NULL DEFAULT 0,
  first_application_at TEXT,
  seo_title TEXT,
  seo_description TEXT,
  canonical_url TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT,
  expired_at TEXT,
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (category_id) REFERENCES job_categories(id),
  FOREIGN KEY (job_type_id) REFERENCES job_types(id),
  FOREIGN KEY (experience_level_id) REFERENCES experience_levels(id),
  FOREIGN KEY (country_id) REFERENCES countries(id),
  FOREIGN KEY (province_id) REFERENCES provinces(id),
  FOREIGN KEY (city_id) REFERENCES cities(id)
);

CREATE TABLE IF NOT EXISTS job_import_batches (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  success_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  error_report TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL, -- create | update | publish | expire | delete | import | login
  entity_type TEXT NOT NULL, -- job | company | user | batch
  entity_id TEXT NOT NULL,
  details TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_applications (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  applicant_email TEXT NOT NULL,
  resume_url TEXT,
  cover_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_reports (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL, -- view | apply_click | external_apply | search | zero_result_search | expire
  job_id TEXT,
  query_text TEXT,
  filters_json TEXT,
  results_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Required Production Indexes
CREATE INDEX IF NOT EXISTS idx_jobs_status_date_posted ON jobs(status, date_posted);
CREATE INDEX IF NOT EXISTS idx_jobs_country_city_status ON jobs(country_id, city_id, status);
CREATE INDEX IF NOT EXISTS idx_jobs_category_status ON jobs(category_id, status);
CREATE INDEX IF NOT EXISTS idx_jobs_company_id ON jobs(company_id);
CREATE INDEX IF NOT EXISTS idx_jobs_slug ON jobs(slug);
CREATE INDEX IF NOT EXISTS idx_companies_slug ON companies(slug);
CREATE INDEX IF NOT EXISTS idx_cities_country_province ON cities(country_id, province_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);

-- Seed Reference Taxonomy ONLY (Countries, Provinces, Cities, Categories, Job Types, Experience Levels)
INSERT OR IGNORE INTO countries (id, name, iso2, slug, is_active) VALUES
  ('c-pk', 'Pakistan', 'PK', 'pakistan', 1),
  ('c-in', 'India', 'IN', 'india', 1),
  ('c-us', 'United States', 'US', 'united-states', 1),
  ('c-gb', 'United Kingdom', 'GB', 'united-kingdom', 1),
  ('c-ca', 'Canada', 'CA', 'canada', 1),
  ('c-ae', 'United Arab Emirates', 'AE', 'uae', 1),
  ('c-de', 'Germany', 'DE', 'germany', 1);

INSERT OR IGNORE INTO provinces (id, country_id, name, slug, is_active) VALUES
  ('p-pk-pb', 'c-pk', 'Punjab', 'punjab', 1),
  ('p-pk-sd', 'c-pk', 'Sindh', 'sindh', 1),
  ('p-pk-ict', 'c-pk', 'Islamabad Capital Territory', 'islamabad', 1),
  ('p-in-ka', 'c-in', 'Karnataka', 'karnataka', 1),
  ('p-in-mh', 'c-in', 'Maharashtra', 'maharashtra', 1),
  ('p-us-ca', 'c-us', 'California', 'california', 1),
  ('p-us-ny', 'c-us', 'New York', 'new-york', 1),
  ('p-gb-ldn', 'c-gb', 'Greater London', 'london', 1),
  ('p-ca-on', 'c-ca', 'Ontario', 'ontario', 1),
  ('p-ae-du', 'c-ae', 'Dubai', 'dubai', 1),
  ('p-de-be', 'c-de', 'Berlin', 'berlin', 1);

INSERT OR IGNORE INTO cities (id, country_id, province_id, name, slug, is_active) VALUES
  ('city-lahore', 'c-pk', 'p-pk-pb', 'Lahore', 'lahore', 1),
  ('city-karachi', 'c-pk', 'p-pk-sd', 'Karachi', 'karachi', 1),
  ('city-islamabad', 'c-pk', 'p-pk-ict', 'Islamabad', 'islamabad', 1),
  ('city-bengaluru', 'c-in', 'p-in-ka', 'Bengaluru', 'bengaluru', 1),
  ('city-mumbai', 'c-in', 'p-in-mh', 'Mumbai', 'mumbai', 1),
  ('city-sf', 'c-us', 'p-us-ca', 'San Francisco', 'san-francisco', 1),
  ('city-nyc', 'c-us', 'p-us-ny', 'New York', 'new-york', 1),
  ('city-london', 'c-gb', 'p-gb-ldn', 'London', 'london', 1),
  ('city-toronto', 'c-ca', 'p-ca-on', 'Toronto', 'toronto', 1),
  ('city-dubai', 'c-ae', 'p-ae-du', 'Dubai', 'dubai', 1),
  ('city-berlin', 'c-de', 'p-de-be', 'Berlin', 'berlin', 1);

INSERT OR IGNORE INTO job_categories (id, name, slug, description, icon, is_active) VALUES
  ('cat-eng', 'Software Engineering', 'software-engineering', 'Backend, frontend, full-stack, mobile, and DevOps roles.', 'code', 1),
  ('cat-data', 'Data & AI', 'data-ai', 'Data science, machine learning, analytics, and AI engineering.', 'cpu', 1),
  ('cat-design', 'Design & Product', 'design-product', 'UI/UX design, product management, and research.', 'palette', 1),
  ('cat-marketing', 'Marketing & SEO', 'marketing-seo', 'Digital marketing, technical SEO, content, and growth.', 'megaphone', 1),
  ('cat-finance', 'Finance & Accounting', 'finance-accounting', 'Accounting, FP&A, auditing, and corporate finance.', 'landmark', 1),
  ('cat-ops', 'Operations & Support', 'operations-support', 'Customer success, HR, project operations, and logistics.', 'briefcase', 1);

INSERT OR IGNORE INTO job_types (id, name, slug, is_active) VALUES
  ('jt-ft', 'Full-Time', 'full-time', 1),
  ('jt-pt', 'Part-Time', 'part-time', 1),
  ('jt-ct', 'Contract', 'contract', 1),
  ('jt-in', 'Internship', 'internship', 1),
  ('jt-fl', 'Freelance', 'freelance', 1);

INSERT OR IGNORE INTO experience_levels (id, name, slug, is_active) VALUES
  ('exp-entry', 'Entry Level', 'entry-level', 1),
  ('exp-mid', 'Mid Level', 'mid-level', 1),
  ('exp-senior', 'Senior', 'senior', 1),
  ('exp-lead', 'Lead / Principal', 'lead-principal', 1),
  ('exp-exec', 'Executive', 'executive', 1);

