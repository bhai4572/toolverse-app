import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  escapeCsvCell,
  isAllowedByRobotsTxt,
  isBlockedSsrfHost,
  validateCrawlTargetUrl,
} from '../lib/seo-suite/security';
import {
  analyzeOnPageSeo,
  buildInternalLinkGraph,
  checkFreeTierQuota,
  expandAndClusterKeywords,
  runSiteAuditRules,
} from '../lib/seo-suite/auditEngine';
import { exportRowsToCsv, generateSeoSuitePdfReport } from '../lib/seo-suite/reportExport';
import type { CrawledPageRecord } from '../lib/seo-suite/types';
import { onRequestGet as crawlGetHandler, onRequestPost as crawlHandler } from '../functions/api/seo-suite/crawl.js';
import { onRequestGet as projectsGetHandler, onRequestPost as projectsPostHandler } from '../functions/api/seo-suite/projects.js';
import { onRequestGet as gscGetHandler, onRequestPost as gscPostHandler } from '../functions/api/seo-suite/gsc.js';
import { executeCrawlJob } from '../lib/seo-suite/crawlRunner.js';

/** Minimal in-memory D1 mock for verifying SQL persistence flows cleanly */
function createMockD1() {
  const store: Record<string, any[]> = {
    users: [],
    projects: [],
    project_domains: [],
    crawls: [],
    crawl_urls: [],
    crawl_issues: [],
    job_queue: [],
    gsc_connections: [],
  };

  return {
    store,
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      let bindings: any[] = [];
      const stmt = {
        bind(...args: any[]) {
          bindings = args;
          return stmt;
        },
        async run() {
          if (normalized.startsWith('INSERT OR IGNORE INTO users')) {
            if (!store.users.some((u) => u.id === bindings[0])) {
              store.users.push({ id: bindings[0] || 'default-free-user' });
            }
          } else if (normalized.startsWith('INSERT INTO projects')) {
            const hasUserParam = normalized.includes('VALUES (?, ?, ?, ?');
            store.projects.push(
              hasUserParam
                ? { id: bindings[0], user_id: bindings[1], name: bindings[2], primary_domain: bindings[3], status: 'active' }
                : { id: bindings[0], user_id: 'default-free-user', name: bindings[1], primary_domain: bindings[2], status: 'active' }
            );
          } else if (normalized.startsWith('UPDATE projects SET')) {
            const row = store.projects.find((p) => p.id === bindings[2]);
            if (row) {
              row.name = bindings[0];
              row.primary_domain = bindings[1];
            }
          } else if (normalized.startsWith('INSERT INTO project_domains')) {
            store.project_domains.push({ id: bindings[0], project_id: bindings[1], domain: bindings[2] });
          } else if (normalized.startsWith('INSERT INTO crawls')) {
            store.crawls.push({
              id: bindings[0],
              project_id: bindings[1],
              domain: bindings[2],
              status: 'queued',
              page_limit: bindings[3],
              pages_crawled: 0,
              issues_found: 0,
              health_score: null,
            });
          } else if (normalized.startsWith('UPDATE crawls SET status = \'running\'')) {
            const c = store.crawls.find((x) => x.id === bindings[0]);
            if (c) c.status = 'running';
          } else if (normalized.startsWith('UPDATE crawls SET pages_crawled = ?')) {
            const c = store.crawls.find((x) => x.id === bindings[1]);
            if (c) c.pages_crawled = bindings[0];
          } else if (normalized.startsWith('UPDATE crawls SET status = \'completed\'')) {
            const c = store.crawls.find((x) => x.id === bindings[4]);
            if (c) {
              c.status = 'completed';
              c.pages_crawled = bindings[0];
              c.issues_found = bindings[1];
              c.health_score = bindings[2];
              c.r2_snapshot_key = bindings[3];
            }
          } else if (normalized.startsWith('INSERT INTO crawl_urls')) {
            store.crawl_urls.push({
              id: bindings[0],
              crawl_id: bindings[1],
              project_id: bindings[2],
              url: bindings[3],
              status_code: bindings[4],
              response_time_ms: bindings[5],
              page_size_bytes: bindings[6],
              word_count: bindings[7],
              content_type: bindings[8],
              title: bindings[9],
              meta_description: bindings[10],
              h1_text: bindings[11],
              canonical_url: bindings[13],
              is_noindex: bindings[14],
              is_nofollow: bindings[15],
              has_hreflang: bindings[16],
              redirect_chain_json: bindings[22],
            });
          } else if (normalized.startsWith('INSERT INTO crawl_issues')) {
            store.crawl_issues.push({
              id: bindings[0],
              crawl_id: bindings[1],
              project_id: bindings[2],
              rule_code: bindings[3],
              severity: bindings[4],
              url: bindings[5],
              evidence: bindings[6],
              why_it_matters: bindings[7],
              exact_fix: bindings[8],
              effort: bindings[9],
            });
          } else if (normalized.startsWith('INSERT INTO job_queue')) {
            store.job_queue.push({ id: bindings[0], project_id: bindings[1], status: 'queued', progress_pct: 0 });
          } else if (normalized.startsWith('UPDATE job_queue SET status = \'completed\'')) {
            const j = store.job_queue.find((x) => x.id === bindings[0]);
            if (j) {
              j.status = 'completed';
              j.progress_pct = 100;
            }
          } else if (normalized.startsWith('INSERT INTO gsc_connections')) {
            store.gsc_connections.push({
              id: bindings[0],
              project_id: bindings[1],
              user_id: bindings[2],
              site_url: bindings[3],
              encrypted_access_token: bindings[4],
              encrypted_refresh_token: bindings[5],
              token_expires_at: bindings[6],
              status: 'connected',
            });
          }
          return { success: true };
        },
        async first() {
          if (normalized.includes('FROM projects')) return store.projects[0] || null;
          if (normalized.includes('FROM crawls WHERE id = ?')) return store.crawls.find((c) => c.id === bindings[0]) || null;
          if (normalized.includes('FROM crawls WHERE project_id = ?')) return store.crawls.find((c) => c.project_id === bindings[0]) || null;
          if (normalized.includes('FROM job_queue WHERE id = ?')) return store.job_queue.find((j) => j.id === bindings[0]) || null;
          if (normalized.includes('FROM gsc_connections')) return store.gsc_connections[0] || null;
          return null;
        },
        async all() {
          if (normalized.includes('FROM projects')) return { results: [...store.projects] };
          if (normalized.includes('FROM crawl_urls')) return { results: store.crawl_urls.filter((u) => u.crawl_id === bindings[0]) };
          if (normalized.includes('FROM crawl_issues')) return { results: store.crawl_issues.filter((i) => i.crawl_id === bindings[0]) };
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

function makePage(overrides: Partial<CrawledPageRecord>): CrawledPageRecord {
  return {
    url: 'https://example.com/',
    statusCode: 200,
    responseTimeMs: 180,
    pageSizeBytes: 12000,
    wordCount: 450,
    contentType: 'text/html',
    title: 'Example Home Page — Privacy First SEO',
    metaDescription: 'A complete, accurate meta description of suitable length for search snippets.',
    h1List: ['Example Home Page'],
    headings: [{ tag: 'h1', text: 'Example Home Page' }],
    canonicalUrl: 'https://example.com/',
    isNoindex: false,
    isNofollow: false,
    hasHreflang: true,
    internalLinks: [],
    externalLinks: [],
    images: [{ src: '/hero.webp', alt: 'Hero diagram' }],
    schemaBlocks: [{ raw: '{"@type":"WebSite"}', validJson: true, types: ['WebSite'] }],
    redirectChain: [],
    hasMixedContent: false,
    hasInsecureForm: false,
    missingSecurityHeaders: [],
    ...overrides,
  };
}

describe('ToolVerse Privacy-First SEO Suite', () => {
  it('1. Crawler respects robots.txt rules for ToolVerse-SEO-Crawler and wildcard', async () => {
    const robots = [
      'User-agent: *',
      'Disallow: /private/',
      'Allow: /private/public-doc',
      'User-agent: ToolVerse-SEO-Crawler',
      'Disallow: /admin',
    ].join('\n');

    expect(isAllowedByRobotsTxt(robots, '/admin/settings')).toBe(false);
    expect(isAllowedByRobotsTxt(robots, '/blog/guide')).toBe(true);
    expect(isAllowedByRobotsTxt('User-agent: *\nDisallow: /secret', '/secret/page')).toBe(false);

    const mockFetch = async (url: string) => {
      if (url.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nDisallow: /blocked\n', { status: 200 });
      }
      if (url === 'https://example.com/') {
        return new Response(
          '<html><head><title>Home</title></head><body><h1>Home</h1><a href="/blocked">Secret</a><a href="/allowed">Allowed</a></body></html>',
          { status: 200, headers: { 'content-type': 'text/html' } }
        );
      }
      return new Response('<html><head><title>Allowed</title></head><body><h1>Allowed</h1></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };

    const req = new Request('https://toolverse.baby/api/seo-suite/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify({ url: 'https://example.com/', pageLimit: 5 }),
    });
    // Inject mock fetcher via direct body override test helper
    const originalJson = req.json.bind(req);
    req.json = async () => ({ ...(await originalJson()), _testFetch: mockFetch });

    const res = await crawlHandler({ request: req, env: {} });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.blockedByRobots).toContain('https://example.com/blocked');
    expect(data.pages.map((p: { url: string }) => p.url)).toContain('https://example.com/allowed');
    expect(data.pages.map((p: { url: string }) => p.url)).not.toContain('https://example.com/blocked');
  });

  it('2. SSRF protection blocks private IPv4/IPv6, localhost, and cloud metadata hosts', () => {
    const blockedHosts = [
      'localhost',
      'sub.localhost',
      '127.0.0.1',
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '169.254.169.254',
      'metadata.google.internal',
      '::1',
      'fe80::1',
    ];
    for (const h of blockedHosts) {
      expect(isBlockedSsrfHost(h)).toBe(true);
    }
    expect(isBlockedSsrfHost('toolverse.baby')).toBe(false);
    expect(validateCrawlTargetUrl('http://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateCrawlTargetUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateCrawlTargetUrl('https://toolverse.baby/seo').ok).toBe(true);
  });

  it('3. Detects duplicate titles across crawled pages', () => {
    const pages = [
      makePage({ url: 'https://example.com/a', title: 'Same SEO Title For Two Pages' }),
      makePage({ url: 'https://example.com/b', title: 'Same SEO Title For Two Pages' }),
    ];
    const { issues } = runSiteAuditRules(pages);
    const dupTitles = issues.filter((i) => i.ruleCode === 'DUPLICATE_TITLE');
    expect(dupTitles.length).toBe(2);
    expect(dupTitles[0].dataSource).toBe('Calculated from page content');
  });

  it('4. Detects broken internal links pointing to 4xx/5xx pages', () => {
    const pages = [
      makePage({
        url: 'https://example.com/',
        internalLinks: [{ href: 'https://example.com/missing', anchor: 'Broken Page' }],
      }),
      makePage({ url: 'https://example.com/missing', statusCode: 404 }),
    ];
    const { issues } = runSiteAuditRules(pages);
    expect(issues.some((i) => i.ruleCode === 'BROKEN_INTERNAL_LINK' && i.url === 'https://example.com/')).toBe(true);
    expect(issues.some((i) => i.ruleCode === 'HTTP_4XX' && i.url === 'https://example.com/missing')).toBe(true);
  });

  it('5. Detects canonical mismatches', () => {
    const pages = [
      makePage({
        url: 'https://example.com/guide',
        canonicalUrl: 'https://example.com/other-guide',
      }),
    ];
    const { issues } = runSiteAuditRules(pages);
    expect(issues.some((i) => i.ruleCode === 'CANONICAL_MISMATCH')).toBe(true);
  });

  it('6. Encrypts and decrypts GSC OAuth tokens & BYOK API keys with AES-GCM', async () => {
    const secret = 'toolverse-test-master-secret-32-chars';
    const token = 'ya29.a0AfH6SM_example_gsc_oauth_token_12345';
    const encrypted = await encryptSecret(token, secret);
    expect(encrypted).not.toContain(token);
    const decrypted = await decryptSecret(encrypted, secret);
    expect(decrypted).toBe(token);
  });

  it('7. Enforces free-tier quotas (1 project, 500 pages, 20 keywords, 3 competitors, 10 AI prompts)', () => {
    expect(checkFreeTierQuota('projects', 1).allowed).toBe(false);
    expect(checkFreeTierQuota('crawl_pages', 500).allowed).toBe(false);
    expect(checkFreeTierQuota('keywords', 20).allowed).toBe(false);
    expect(checkFreeTierQuota('keywords', 19).allowed).toBe(true);
    expect(checkFreeTierQuota('competitors', 3).allowed).toBe(false);
    expect(checkFreeTierQuota('ai_prompts', 10).allowed).toBe(false);
  });

  it('8. Generates a valid branded PDF report with %PDF- header', () => {
    const bytes = generateSeoSuitePdfReport({
      projectName: 'ToolVerse',
      domain: 'https://toolverse.baby',
      generatedAt: '2026-12-28T00:00:00Z',
      healthScore: 92,
      pagesCrawled: 12,
      issues: [],
      trackedKeywordsCount: 5,
      discoveredBacklinksCount: 8,
      aiVisibilitySummary: 'Manual verification required',
    });
    expect(bytes.byteLength).toBeGreaterThan(500);
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe('%PDF-');
  });

  it('9. Exports CSV with formula-injection sanitization', () => {
    expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    const csv = exportRowsToCsv(['URL', 'Note'], [['https://example.com', '+1+1']]);
    expect(csv).toContain(`"'+1+1"`);
  });

  it('10. Zero fake metric generators (charCodeAt / Math.random) & honest keyword/on-page/link outputs', () => {
    const filesToScan = [
      path.resolve('lib/seo-suite/auditEngine.ts'),
      path.resolve('lib/seo-suite/cfHelpers.js'),
      path.resolve('lib/seo-suite/crawlRunner.js'),
      path.resolve('functions/api/seo-suite/crawl.js'),
      path.resolve('functions/api/seo-suite/technical.js'),
      path.resolve('functions/api/seo-suite/backlinks.js'),
      path.resolve('functions/api/seo-suite/projects.js'),
      path.resolve('workers/seo-crawl-consumer.js'),
    ];
    for (const file of filesToScan) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/charCodeAt\s*\(/);
      expect(content).not.toMatch(/Math\.random\s*\(/);
    }
    const gscSource = fs.readFileSync(path.resolve('functions/api/seo-suite/gsc.js'), 'utf8');
    expect(gscSource).not.toMatch(/Math\.random\s*\(/);

    const ideas = expandAndClusterKeywords({ seed: 'pdf compressor', gscQueries: ['compress pdf 200kb'] });
    expect(ideas.length).toBeGreaterThan(3);
    for (const idea of ideas) {
      expect(idea.searchVolume).toBeNull();
      expect(idea.difficulty).toBeNull();
      expect(idea.cpc).toBeNull();
    }

    const onPage = analyzeOnPageSeo({
      html: '<html><head><title>Compress PDF Free Online — ToolVerse</title><meta name="description" content="Compress PDF locally in your browser without uploading files to any server. Free and private."><link rel="canonical" href="https://toolverse.baby/tools/compress-pdf"></head><body><h1>Compress PDF Free</h1><p>Compress PDF files locally in your browser without uploading files.</p></body></html>',
      targetKeyword: 'compress pdf',
    });
    expect(onPage.dataSource).toBe('Calculated from page content');
    expect(onPage.score).toBeGreaterThan(40);

    const graph = buildInternalLinkGraph([
      makePage({ url: 'https://example.com/', internalLinks: [{ href: 'https://example.com/a', anchor: 'Guide A' }] }),
      makePage({ url: 'https://example.com/a', internalLinks: [] }),
      makePage({ url: 'https://example.com/orphan', internalLinks: [] }),
    ]);
    expect(graph.orphanPages).toContain('https://example.com/orphan');
    expect(graph.clickDepth['https://example.com/a']).toBe(1);
  });

  it('11. Persists projects in Cloudflare D1 and reloads them on GET', async () => {
    const mockDb = createMockD1();
    const postReq = new Request('https://toolverse.baby/api/seo-suite/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'ToolVerse', url: 'https://toolverse.baby/' }),
    });
    const postRes = await projectsPostHandler({ request: postReq, env: { SEO_SUITE_DB: mockDb } });
    expect(postRes.status).toBe(201);
    const created = await postRes.json();
    expect(created.project.primary_domain).toBe('https://toolverse.baby/');

    const getReq = new Request('https://toolverse.baby/api/seo-suite/projects');
    const getRes = await projectsGetHandler({ request: getReq, env: { SEO_SUITE_DB: mockDb } });
    const listed = await getRes.json();
    expect(getRes.status).toBe(200);
    expect(listed.projects.length).toBe(1);
    expect(listed.projects[0].name).toBe('ToolVerse');
  });

  it('12. Queues 50-page crawl non-blockingly (HTTP 202) and persists progress & issues in D1', async () => {
    const mockDb = createMockD1();
    const queuedMessages: any[] = [];
    const mockQueue = {
      async send(msg: any) {
        queuedMessages.push(msg);
      },
    };

    const postReq = new Request('https://toolverse.baby/api/seo-suite/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.22' },
      body: JSON.stringify({ url: 'https://example.com/', pageLimit: 50 }),
    });
    const postRes = await crawlHandler({
      request: postReq,
      env: { SEO_SUITE_DB: mockDb, SEO_CRAWL_QUEUE: mockQueue },
    });
    expect(postRes.status).toBe(202);
    const enqueued = await postRes.json();
    expect(enqueued.queued).toBe(true);
    expect(enqueued.pageLimit).toBe(50);
    expect(queuedMessages.length).toBe(1);

    // Execute queued job as the consumer worker would
    const mockFetch = async (url: string) => {
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /\n', { status: 200 });
      return new Response('<html><head><title></title></head><body><p>Thin page</p></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };
    await executeCrawlJob({ ...queuedMessages[0], env: { SEO_SUITE_DB: mockDb }, fetcher: mockFetch });

    const getReq = new Request(`https://toolverse.baby/api/seo-suite/crawl?id=${enqueued.crawlId}`);
    const getRes = await crawlGetHandler({ request: getReq, env: { SEO_SUITE_DB: mockDb } });
    const progress = await getRes.json();
    expect(getRes.status).toBe(200);
    expect(progress.crawl.status).toBe('completed');
    expect(progress.pages.length).toBe(1);
    expect(progress.issues.some((i: any) => i.ruleCode === 'MISSING_TITLE')).toBe(true);
  });

  it('13. GSC OAuth callback encrypts tokens in D1 and POST proxies real queries/pages', async () => {
    const mockDb = createMockD1();
    const env = {
      SEO_SUITE_DB: mockDb,
      GOOGLE_OAUTH_CLIENT_ID: 'test-client-id',
      GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
      GSC_TOKEN_SECRET: 'toolverse-test-gsc-secret-32-chars!!',
    };

    const mockFetch = async (url: string) => {
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.real_access', refresh_token: '1//real_refresh', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('webmasters/v3/sites') && !url.includes('searchAnalytics')) {
        return new Response(JSON.stringify({ siteEntry: [{ siteUrl: 'sc-domain:toolverse.baby', permissionLevel: 'siteOwner' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          rows: [{ keys: ['compress pdf 200kb', 'https://toolverse.baby/tools/compress-pdf-to-200kb'], clicks: 42, impressions: 900, ctr: 0.0467, position: 5.2 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const cbReq = new Request('https://toolverse.baby/api/seo-suite/gsc?action=callback&code=oauth_code_123');
    const cbRes = await gscGetHandler({ request: cbReq, env, _testFetch: mockFetch });
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get('location')).toBe('https://toolverse.baby/seo?gsc=connected');
    expect(mockDb.store.gsc_connections.length).toBe(1);
    expect(mockDb.store.gsc_connections[0].encrypted_access_token).not.toContain('ya29.real_access');

    const queryReq = new Request('https://toolverse.baby/api/seo-suite/gsc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'query' }),
    });
    const origJson = queryReq.json.bind(queryReq);
    queryReq.json = async () => ({ ...(await origJson()), _testFetch: mockFetch });

    const queryRes = await gscPostHandler({ request: queryReq, env });
    const gscData = await queryRes.json();
    expect(queryRes.status).toBe(200);
    expect(gscData.dataSource).toBe('Google Search Console data');
    expect(gscData.rows[0].query).toBe('compress pdf 200kb');
    expect(gscData.rows[0].clicks).toBe(42);
  });
});

