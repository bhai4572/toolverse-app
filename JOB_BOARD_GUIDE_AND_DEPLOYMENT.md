# ToolVerse Production Job Board — Admin Guide, SEO Checklist & Deployment Runbook

**Branch:** `feat/job-board`  
**Public Routes:** `/jobs`, `/jobs/{country}/{city}`, `/jobs/category/{category}`, `/jobs/type/{type}`, `/jobs/{country}/{city}/{slug}-{id}`, `/companies`, `/companies/{slug}`, `/locations`, `/jobs/feed.xml`  
**Admin Route:** `/admin/jobs`  
**Ad Guardrail:** Zero changes to any ad code (`components/ads/*`, Adsterra scripts, slots, or CSS).

---

## 1. Staff Admin User Guide (Publish a Job in Under 3 Minutes)

1. Open **`https://toolverse.baby/admin/jobs`** (protected by Cloudflare Access or Staff Bearer Token).
2. **Roles:**
   - **Admin:** Full access — create, edit, publish, expire (`410`), delete, bulk import, manage users.
   - **Editor:** Create, edit, upload company logos, import drafts (`pending_review`).
   - **Viewer:** Read-only dashboard & job list.
3. **Create & Publish a Job:**
   - Fill **Title** (specific role — generic titles like `"Job Available"` are blocked), **Company**, **Country → Province → City**, **Application Method** (`external`, `internal`, or `email`), **Description** (`150+` words recommended), and **Responsibilities or Requirements**.
   - Optional: add real salary range + toggle *"Show salary publicly"* (never invent salary or deadlines).
   - Inspect the live **JobPosting JSON-LD Preview** and click **Publish Immediately**.
   - Every create, update, publish, expire, delete, and CSV import is automatically recorded in D1 `audit_logs`.
4. **Staff Bulk CSV Upload:**
   - Download the official template at [`/downloads/toolverse-jobs-template.csv`](./public/downloads/toolverse-jobs-template.csv).
   - Paste or upload CSV rows in `/admin/jobs` to preview row-level validation errors before importing. Invalid rows are rejected and logged in `job_import_batches`; valid rows are imported cleanly.
5. **Expiring a Job:**
   - Click **Expire (410)** on any filled role. The job immediately returns **HTTP 410 Gone**, drops its `JobPosting` schema, disappears from `/sitemaps/jobs-1.xml`, and triggers IndexNow + Google Indexing API `URL_DELETED`.

---

## 2. Technical SEO & Google Rich Results Checklist

- [x] **Edge-Rendered HTML:** `/jobs/{country}/{city}/{slug}-{id}` renders full HTML at the Cloudflare edge (`functions/jobs/[country]/[city]/[slugId].js`) with unique `<title>`, `<meta name="description">`, `<link rel="canonical">`, Open Graph, Twitter Card, `BreadcrumbList`, and `JobPosting` JSON-LD — zero reliance on client-side JS.
- [x] **JobPosting Schema:** Emits `title`, `description`, `datePosted`, `hiringOrganization`, `jobLocation`, `validThrough`, `employmentType`, `directApply`, `identifier`, `TELECOMMUTE` + `applicantLocationRequirements` for remote roles, and `baseSalary` ONLY when real salary is marked visible.
- [x] **Strict Lifecycle Codes:** Draft/deleted -> `404`; Expired -> `410 Gone` (zero schema); Active -> `200`.
- [x] **Dynamic XML Sitemaps:** `/sitemaps/jobs-1.xml` (active non-expired jobs only, 50k/file), `/sitemaps/companies.xml`, `/sitemaps/categories.xml`, `/sitemaps/locations.xml` (only locations with >= 1 active job).
- [x] **RSS Feed:** `/jobs/feed.xml` (latest 50 active jobs).
- [x] **robots.txt:** Explicitly allows `/jobs/` and `/companies/`, disallows `/admin/` and internal search query URLs (`/*?q=`).
- [x] **Indexing Automation:** IndexNow (`/toolverse-indexnow-key.txt`) for Bing/Yandex + Google Indexing API v3 (`URL_UPDATED` / `URL_DELETED`) — never sends Google to IndexNow.

---

## 3. Cloudflare Deployment Guide

1. **Create & migrate D1 database:**
   ```bash
   npx wrangler d1 create toolverse-jobs
   npx wrangler d1 execute toolverse-jobs --remote --file=migrations/0002_job_board_init.sql
   ```
   Bind in Cloudflare Pages → Settings → Functions as **`JOB_BOARD_DB`**.
2. **Create & bind R2 bucket for company logos:**
   ```bash
   npx wrangler r2 bucket create toolverse-job-logos
   ```
   Bind in Cloudflare Pages → Settings → Functions as **`JOB_LOGOS_R2`**.
3. **Configure Security & Indexing Environment Variables:**
   - Protect `/admin/*` with **Cloudflare Access** (recommended) and/or set **`JOB_ADMIN_TOKEN`**.
   - Set **`INDEXNOW_KEY=toolverse-indexnow-key-verify-2026`** (matches `public/toolverse-indexnow-key.txt`).
   - *(Optional)* Set **`GOOGLE_INDEXING_ACCESS_TOKEN`** for Google Indexing API v3 pings.

---

## 4. Rollback Instructions

1. **Code Rollback:** Revert to `main` (`git checkout main`) or roll back the Cloudflare Pages deployment from **Cloudflare Dashboard → Pages → `toolverse-app` → Deployments → Rollback to previous deployment**.
2. **Database Rollback:** D1 migration `0002_job_board_init.sql` is purely additive (`CREATE TABLE IF NOT EXISTS`). Existing ToolVerse tables and static routes are unaffected.

