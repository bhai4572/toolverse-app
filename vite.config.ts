import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

function siteAuditDevPlugin() {
  return {
    name: 'site-audit-dev-server',
    configureServer(server: any) {
      server.middlewares.use('/api/site-audit', async (req: any, res: any, next: any) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { executeSiteAudit } = await server.ssrLoadModule('/lib/seo/audit/crawlerEngine.ts');
            const parsed = JSON.parse(body || '{}');
            const report = await executeSiteAudit(parsed.url, { maxPages: parsed.maxPages || 10 });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(report));
          } catch (err: any) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Audit failed' }));
          }
        });
      });

      server.middlewares.use('/api/email-finder', async (req: any, res: any, next: any) => {
        const clientIp = req.socket?.remoteAddress || '127.0.0.1';
        if (req.method === 'GET') {
          try {
            const { getAdminDashboardStats, discoverAndVerifyCompanyEmails } = await server.ssrLoadModule('/lib/b2b/serverCrawlerAndDb.ts');
            const urlObj = new URL(req.url || '', 'http://localhost');
            const q = urlObj.searchParams.get('q') || urlObj.searchParams.get('query');
            if (q) {
              const result = await discoverAndVerifyCompanyEmails({ query: q });
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(result));
              return;
            }
            const adminStats = getAdminDashboardStats();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(adminStats));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Admin stats fetch failed' }));
          }
          return;
        }
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', async () => {
          try {
            const {
              checkRateLimit,
              discoverAndVerifyCompanyEmails,
              purchaseCreditPack,
              getAdminDashboardStats,
            } = await server.ssrLoadModule('/lib/b2b/serverCrawlerAndDb.ts');

            const rl = checkRateLimit(clientIp, 25);
            if (!rl.allowed) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` }));
              return;
            }

            const parsed = JSON.parse(body || '{}');
            if (parsed.action === 'purchase_pack' && parsed.packId) {
              const packResult = purchaseCreditPack(parsed.userId || 'default_user', parsed.packId);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(packResult));
              return;
            }
            if (parsed.action === 'admin_stats') {
              const stats = getAdminDashboardStats(parsed.userId || 'default_user');
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(stats));
              return;
            }

            const result = await discoverAndVerifyCompanyEmails({
              query: parsed.query || '',
              filters: parsed.filters || {},
              providerKeys: parsed.providerKeys || {},
              forceRefresh: Boolean(parsed.forceRefresh),
              userId: parsed.userId || 'default_user',
            });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result));
          } catch (err: any) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Email finder lookup failed' }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), siteAuditDevPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
      'next/link': path.resolve(__dirname, './lib/shims/next-link.tsx'),
      'next/navigation': path.resolve(__dirname, './lib/shims/next-navigation.ts'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Tiny runtime helpers (Vite preload + CommonJS interop) must live in an always-loaded
          // chunk. Otherwise Rollup parks them inside vendor-pdf / vendor-media, which forces the
          // homepage to download ~1.3 MB of PDF/image libraries it never uses.
          if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) {
            return 'vendor-react';
          }
          // Split large non-ad data registries out of the main entry bundle
          if (!id.includes('node_modules')) {
            const norm = id.replace(/\\/g, '/');
            if (norm.includes('/lib/payments/')) return 'data-payments';
            if (norm.includes('/lib/products/')) return 'data-products';
            if (norm.includes('/lib/travel/')) return 'data-travel';
            if (norm.includes('/lib/study/')) return 'data-study';
            if (norm.includes('/lib/phones/')) return 'data-phones';
            if (norm.includes('/lib/blog/')) return 'data-blog';
            if (norm.includes('/lib/seo/toolPageContent')) return 'data-tool-content';
            return undefined;
          }
          if (id.includes('jspdf') || id.includes('pdf-lib') || id.includes('html2canvas')) {
            return 'vendor-pdf';
          }
          if (id.includes('xlsx') || id.includes('papaparse') || id.includes('jszip')) {
            return 'vendor-office';
          }
          if (id.includes('heic2any') || id.includes('browser-image-compression') || id.includes('qrcode') || id.includes('jsbarcode')) {
            return 'vendor-media';
          }
          if (id.includes('lucide-react')) {
            return 'vendor-icons';
          }
          if (id.includes('react-dom') || id.includes('react/')) {
            return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
});
