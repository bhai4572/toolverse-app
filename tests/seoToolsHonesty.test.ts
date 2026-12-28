import { describe, it, expect } from 'vitest';
import { generateKeywordData, analyzeBacklinkProfile } from '@/lib/seo/seoEngine';
import { onRequest as httpStatusHandler } from '@/functions/api/http-status.js';

describe('Phase 1 — Honest SEO Tools (Zero Fake Third-Party Metrics)', () => {
  it('generateKeywordData never returns invented search volume, KD%, or CPC', () => {
    const out = generateKeywordData('compress pdf');
    expect(out.dataSource).toBe('Calculated locally');
    expect(out.thirdPartyMetricsAvailable).toBe(false);
    expect(out.notice).toContain('Live data unavailable');
    expect(out.summary.avgVolume).toBeNull();
    expect(out.summary.avgKd).toBeNull();
    expect(out.summary.avgCpc).toBeNull();
    expect(out.keywords.length).toBeGreaterThan(5);
    for (const item of out.keywords) {
      expect(item.searchVolume).toBeNull();
      expect(item.keywordDifficulty).toBeNull();
      expect(item.cpc).toBeNull();
    }
  });

  it('analyzeBacklinkProfile never invents DR or hardcoded TLD percentages', () => {
    const empty = analyzeBacklinkProfile({ domainOrUrl: 'toolverse.baby' });
    expect(empty.domainRating).toBeNull();
    expect(empty.urlRating).toBeNull();
    expect(empty.dofollowRatio).toBeNull();
    expect(empty.totalBacklinks).toBe(0);
    expect(empty.referringDomains).toBe(0);
    expect(empty.topTldBreakdown).toEqual([]);

    const real = analyzeBacklinkProfile({
      domainOrUrl: 'toolverse.baby',
      pastedLinks: 'https://a.org/post\nhttps://a.org/post2\nhttps://b.dev/tools',
    });
    expect(real.totalBacklinks).toBe(3);
    expect(real.referringDomains).toBe(2);
    expect(real.topTldBreakdown).toEqual([
      { tld: '.org', count: 2, percentage: 67 },
      { tld: '.dev', count: 1, percentage: 33 },
    ]);
  });

  it('functions/api/http-status.js rejects private IPs and traces real redirect hops', async () => {
    const bad = await httpStatusHandler({
      request: new Request('https://toolverse.baby/api/http-status', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://127.0.0.1/secret' }),
      }),
    });
    expect(bad.status).toBe(400);

    let call = 0;
    const mockFetch = async () => {
      call += 1;
      if (call === 1) {
        return new Response(null, {
          status: 301,
          statusText: 'Moved Permanently',
          headers: { location: 'https://example.com/final' },
        });
      }
      return new Response('OK', { status: 200, statusText: 'OK' });
    };

    const ok = await httpStatusHandler({
      request: new Request('https://toolverse.baby/api/http-status', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://example.com/old' }),
      }),
      fetcher: mockFetch,
    });
    expect(ok.status).toBe(200);
    const data = await ok.json();
    expect(data.dataSource).toBe('Live API data');
    expect(data.redirectCount).toBe(1);
    expect(data.finalStatus).toBe(200);
    expect(data.hops).toHaveLength(2);
  });
});

