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
import { onRequestPost as crawlHandler } from '../functions/api/seo-suite/crawl.js';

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
      path.resolve('functions/api/seo-suite/crawl.js'),
      path.resolve('functions/api/seo-suite/technical.js'),
      path.resolve('functions/api/seo-suite/backlinks.js'),
      path.resolve('functions/api/seo-suite/gsc.js'),
    ];
    for (const file of filesToScan) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/charCodeAt\s*\(/);
      expect(content).not.toMatch(/Math\.random\s*\(/);
    }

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
});

