/**
 * Cloudflare Queue Consumer Worker for asynchronous 50–500 page ToolVerse SEO Suite crawls.
 * Bindings required in Worker config:
 *   - SEO_SUITE_DB (D1 Database)
 *   - SEO_SNAPSHOTS_R2 (Optional R2 Bucket)
 *   - Queue consumer: toolverse-seo-crawls
 */

import { executeCrawlJob } from '../lib/seo-suite/crawlRunner.js';

export default {
  async queue(batch, env) {
    for (const message of batch.messages) {
      const { crawlId, projectId, startUrl, pageLimit } = message.body || {};
      if (!crawlId || !startUrl) {
        message.ack();
        continue;
      }
      try {
        await executeCrawlJob({ crawlId, projectId, startUrl, pageLimit, env });
        message.ack();
      } catch {
        message.retry();
      }
    }
  },
};

