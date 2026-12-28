import { SITE_ORIGIN, buildJobCanonicalUrl, stripHtmlToText } from '../../lib/job-board/core.js';

function getDb(env) {
  return env?.JOB_BOARD_DB || env?.SEO_SUITE_DB || null;
}

function xmlEscape(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * GET /jobs/feed.xml
 * RSS 2.0 feed of the latest 50 active published jobs.
 */
export async function onRequestGet(context) {
  const db = getDb(context.env);
  let items = [];

  if (db) {
    const res = await db
      .prepare(
        `SELECT j.id, j.title, j.slug, j.canonical_url, j.description_html, j.date_posted,
                c.name AS company_name, co.slug AS country_slug, ci.slug AS city_slug, ci.name AS city_name
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         JOIN countries co ON co.id = j.country_id
         JOIN cities ci ON ci.id = j.city_id
         WHERE j.status = 'published' AND (j.valid_through IS NULL OR datetime(j.valid_through) >= datetime('now'))
         ORDER BY j.date_posted DESC
         LIMIT 50`
      )
      .all();
    items = res.results || [];
  }

  const itemsXml = items
    .map((j) => {
      const link = j.canonical_url || buildJobCanonicalUrl(j);
      const desc = stripHtmlToText(j.description_html).slice(0, 280);
      return `    <item>
      <title>${xmlEscape(`${j.title} at ${j.company_name} (${j.city_name})`)}</title>
      <link>${xmlEscape(link)}</link>
      <guid isPermaLink="true">${xmlEscape(link)}</guid>
      <pubDate>${new Date(j.date_posted || Date.now()).toUTCString()}</pubDate>
      <description>${xmlEscape(desc)}</description>
    </item>`;
    })
    .join('\n');

  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>ToolVerse Jobs — Latest Verified Job Openings</title>
    <link>${SITE_ORIGIN}/jobs</link>
    <description>Latest active job openings published on ToolVerse Jobs.</description>
${itemsXml}
  </channel>
</rss>`;

  return new Response(rss, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}

