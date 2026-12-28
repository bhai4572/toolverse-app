# ToolVerse — Traffic Recovery Baseline & Rollback Plan

- **Branch:** `fix/traffic-recovery` (branched from `main` at `e25d9d0b`)
- **Date:** `2026-12-28`
- **Ad Guardrail:** Zero changes to any ad code (`components/ads/*`, Adsterra banners/native, ad slots, or ad CSS).

## Baseline Metrics (Before Changes)

| Metric | Baseline Value |
| --- | --- |
| Main JS Bundle (`dist/assets/index-*.js`) | `1,587.72 kB` (gzip `450.12 kB`) |
| Total `dist/assets` Size | `6,741 KB` |
| Total Prerendered HTML (`dist/`) | `1,002` files |
| Indexable HTML Pages (`index, follow`) | `202` |
| Noindex HTML Pages (`noindex, follow`) | `800` |
| Sitemap URL Count (`public/sitemap.xml`) | `202` |
| Live `POST /api/shorten` Response | `HTTP 503` (`KV_NOT_CONFIGURED`) |
| Live `GET /s/nonexistent999` Response | `HTTP 503` |
| Live TTFB (Homepage / Tool Pages) | `373ms` – `2,294ms` (`cf-cache-status: DYNAMIC`) |
| PDF Target-Size (`100/200/300/500 KB`) | `compressPdfFile()` ignores `targetKb` (metadata strip + `useObjectStreams` only) |
| `SoftwareApplication` Schema Count | `12` pages (122 live tools missing it) |
| Indexable Pages `< 250` Words | `46` |
| `hreflang` Tag Count | `0` |
| Baseline Tests (`npm test`) | `25/25` files, `208/208` tests PASS |
| Baseline Build (`npm run build`) | PASS (`2657` modules, `1001` HTML shells) |

## Planned Files to Modify (Rollback Reference)
- Phase 1 (SEO Tools): `lib/seo/seoEngine.ts`, `features/tools/SeoTools.tsx`, `functions/api/http-status.js` (new), `tests/seoToolsHonesty.test.ts` (new)
- Phase 2 (URL Shortener): `functions/api/shorten.js`, `functions/s/[code].js`, `features/tools/UrlShortenerTool.tsx`, `CLOUDFLARE_SETUP.md` (new), `tests/urlShortener.test.ts`
- Phase 3 (PDF Compression): `lib/pdf/engine.ts`, `features/tools/PdfCompressTool.tsx`, `tests/pdfCompress.test.ts` (new)
- Phase 4–6 (Technical SEO, Schema, Thin Content, AIO/GEO): `functions/_middleware.js`, `lib/seo/metaEngine.ts`, `index.html`, `lib/seo/toolPageContent.ts`, `lib/seo/toolPageContentExtra.ts`, `functions/api/email-finder.js`
- Phase 8 (Performance — Non-Ad Code Splitting): `vite.config.ts`, `src/App.tsx` (non-ad dynamic imports only)

## Rollback Instructions
```powershell
git checkout main
git branch -D fix/traffic-recovery
```

