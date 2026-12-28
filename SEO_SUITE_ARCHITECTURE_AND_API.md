# ToolVerse Privacy-First SEO Suite — Architecture, API & Deployment Guide

**Branch:** `feat/seo-suite`  
**Route:** `/seo` (mounted cleanly alongside existing `/workspace` and `/tools/*` without modifying any ad code)

---

## 1. Non-Negotiable Data Honesty Policy

Every metric displayed in the SEO Suite carries one of six explicit data-source badges:

| Metric / Module | Primary Source | Exact Badge Label | Fallback When Unavailable |
|---|---|---|---|
| Site Audit Crawl (21 rules) | Live robots.txt-compliant HTTP fetch | `Public crawl data` / `Calculated from page content` | HTTP error / robots.txt block reported explicitly |
| Core Web Vitals (LCP, INP, CLS) | Google PageSpeed Insights API v5 + CrUX | `Live API data` | `Unavailable` — *"Data unavailable for this metric."* |
| DNS & HTTP Security Headers | Cloudflare DoH (`cloudflare-dns.com/dns-query`) + live fetch | `Live API data` / `Public crawl data` | `Unavailable` |
| Search Queries, Clicks, CTR, Position | Official Google Search Console (OAuth or CSV upload) | `Google Search Console data` | `Unavailable` |
| Keyword Research Ideas & Intent | GSC queries + page-content bigrams + modifier rules | `Google Search Console data` / `Calculated from page content` | Search Volume, KD%, CPC = `Unavailable` (unless BYOK connected) |
| Rank Tracker | GSC average position or optional BYOK SERP API | `Google Search Console data` / `Live API data` | `Unavailable` |
| Backlink Analyzer | Common Crawl CDX Public Index (`CC-MAIN-2024-51`) | `Public crawl data` | Always labeled `Coverage: partial` + explicit disclaimer |
| On-Page SEO Checker | Local HTML parser + weighted 9-check rubric | `Calculated from page content` | N/A |
| Competitor Analysis | Public on-page HTML signals only | `Public crawl data` | Competitor traffic = `Unavailable` |
| AI Visibility / GEO Tracker | Optional BYOK AI API or manual check | `Live API data` / `User-provided data` | Explicitly marked *"Manual verification required"* |
| Internal Linking Optimizer | BFS graph built from crawled internal links | `Calculated from page content` | Requires completed crawl |

Zero `charCodeAt()`, `Math.random()`, hardcoded TLD percentages, or simulated API responses exist anywhere in the SEO suite.

---

## 2. Database Schema (Cloudflare D1)

Migration file: [`migrations/0001_seo_suite_init.sql`](./migrations/0001_seo_suite_init.sql)

Contains all **18 tables** with indexes on `project_id`, `domain`, `created_at`, `status`, and `keyword_id`:
`users`, `projects`, `project_domains`, `gsc_connections`, `crawls`, `crawl_urls`, `crawl_issues`, `audit_rules`, `audit_results`, `keywords`, `keyword_rankings`, `backlinks`, `backlink_sources`, `ai_visibility_checks`, `reports`, `api_usage`, `user_api_keys`, `job_queue`.

---

## 3. API Endpoints (Cloudflare Pages Functions)

All endpoints return `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and enforce SSRF protection (blocking private IPv4/IPv6, localhost, and cloud metadata endpoints such as `169.254.169.254`).

1. **`GET` / `POST` / `DELETE /api/seo-suite/projects`** (`functions/api/seo-suite/projects.js`)
   - Persists and reloads projects in Cloudflare D1 (`SEO_SUITE_DB`), enforcing the Free-Tier 1-project limit.
2. **`POST` / `GET /api/seo-suite/crawl`** (`functions/api/seo-suite/crawl.js` + `workers/seo-crawl-consumer.js`)
   - `POST`: `{ "url": "https://example.com", "pageLimit": 50 }` — returns **`202 Accepted`** immediately (non-blocking) when `SEO_SUITE_DB` is bound, enqueuing to `SEO_CRAWL_QUEUE` (or `waitUntil`) and persisting `crawls`, `crawl_urls`, `crawl_issues`, and `job_queue` in D1.
   - `GET /api/seo-suite/crawl?id=<crawlId>` (or `?projectId=<id>`) — polls live progress, pages crawled, and persisted D1 issues.
3. **`POST /api/seo-suite/technical`** (`functions/api/seo-suite/technical.js`)
   - Body: `{ "url": "https://example.com", "strategy": "mobile" }`
   - Checks HTTPS, HTTP status, security headers, viewport meta, `robots.txt`, `sitemap.xml`, Cloudflare DoH DNS records, and Google PageSpeed Insights v5.
4. **`POST /api/seo-suite/backlinks`** (`functions/api/seo-suite/backlinks.js`)
   - Body: `{ "url": "https://example.com" }`
   - Queries Common Crawl public CDX index; always returns `coverage: "partial"` and the honest non-commercial disclaimer.
5. **`GET` / `POST /api/seo-suite/gsc`** (`functions/api/seo-suite/gsc.js`)
   - `GET`: returns OAuth consent URL & connection status, or handles `?action=callback&code=...` (encrypts tokens with AES-GCM via `GSC_TOKEN_SECRET` into D1 `gsc_connections`, redirects cleanly to `/seo?gsc=connected`).
   - `POST`: `{ "action": "list_properties" }` or `{ "action": "query" }` — fetches live verified properties, queries, pages, clicks, impressions, CTR, and position with automatic token refresh and optional `SEO_SUITE_KV` caching.

---

## 4. Cloudflare Deployment Guide (Manual Dashboard Steps)

1. **Create & migrate D1 database:**
   ```bash
   npx wrangler d1 create toolverse-seo-suite
   npx wrangler d1 execute toolverse-seo-suite --remote --file=migrations/0001_seo_suite_init.sql
   ```
   Bind in Cloudflare Pages → Settings → Functions → D1 database bindings as **`SEO_SUITE_DB`**.
2. **Optional R2 bucket for crawl snapshots & exported PDFs:**
   Create bucket `toolverse-seo-snapshots` and bind as **`SEO_SNAPSHOTS_R2`**.
3. **Optional KV namespace for rate-limit/cache persistence:**
   Bind as **`SEO_SUITE_KV`**.
4. **Optional Environment Variables (Pages → Settings → Environment variables):**
   - `PSI_API_KEY` — Google PageSpeed Insights API key (increases free quota)
   - `GOOGLE_OAUTH_CLIENT_ID` & `GOOGLE_OAUTH_CLIENT_SECRET` — Google Search Console read-only OAuth
   - `GSC_TOKEN_SECRET` — 32+ character secret used for AES-GCM token encryption

---

## 5. Free-Tier Limits & What This Tool Can / Cannot Do

**Free-Tier Quotas:**
- `1` project per user
- `500` crawled pages per audit (`1` full crawl per week; synchronous edge batch capped at 25 pages per request)
- `20` tracked keywords
- `3` competitor domains
- `10` AI visibility prompts
- Branded PDF & formula-safe CSV export included free

**What it CAN do:** Honest technical site auditing (21 rules), robots.txt-compliant crawling, real Google Search Console analysis (OAuth or CSV), live Core Web Vitals via PageSpeed Insights, partial Common Crawl link discovery, on-page scoring, internal link graph optimization, and PDF/CSV reporting.

**What it CANNOT do without a BYOK paid API key:** Commercial keyword search volume, Keyword Difficulty (KD%), CPC, competitor traffic estimates, or a complete commercial backlink index.

