import { jsPDF } from 'jspdf';
import type { SeoReportPayload } from './types';
import { escapeCsvCell } from './security';

/**
 * Exports tabular data to RFC-4180 CSV with formula-injection neutralization.
 */
export function exportRowsToCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

/**
 * Generates a branded ToolVerse SEO Audit PDF report containing only verified
 * crawl, Search Console, PageSpeed, and user-provided data.
 */
export function generateSeoSuitePdfReport(payload: SeoReportPayload): Uint8Array {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 44;
  const maxWidth = 507;
  let y = 50;

  const ensureSpace = (needed: number) => {
    if (y + needed > 790) {
      doc.addPage();
      y = 50;
    }
  };

  const addHeading = (title: string) => {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin, y);
    y += 18;
  };

  const addParagraph = (text: string, fontSize = 10) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(text, maxWidth) as string[];
    ensureSpace(lines.length * (fontSize + 4) + 8);
    doc.text(lines, margin, y);
    y += lines.length * (fontSize + 4) + 6;
  };

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(37, 99, 235);
  doc.text('ToolVerse Privacy-First SEO Audit Report', margin, y);
  y += 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`Project: ${payload.projectName} | Domain: ${payload.domain}`, margin, y);
  y += 14;
  doc.text(`Generated: ${payload.generatedAt} | Source: https://toolverse.baby/seo`, margin, y);
  y += 24;

  // 1. Executive Summary
  addHeading('1. Executive Summary & Site Health');
  const critCount = payload.issues.filter((i) => i.severity === 'Critical').length;
  const highCount = payload.issues.filter((i) => i.severity === 'High').length;
  const medCount = payload.issues.filter((i) => i.severity === 'Medium').length;
  const lowCount = payload.issues.filter((i) => i.severity === 'Low').length;
  addParagraph(
    `Site Health Score: ${payload.healthScore !== null ? `${payload.healthScore}/100` : 'Unavailable'} ` +
      `(Calculated from page content). Pages Crawled: ${payload.pagesCrawled}. ` +
      `Detected Issues — Critical: ${critCount}, High: ${highCount}, Medium: ${medCount}, Low: ${lowCount}.`
  );

  // 2. Core Web Vitals
  addHeading('2. Core Web Vitals & Performance');
  if (payload.coreWebVitals) {
    const cwv = payload.coreWebVitals;
    addParagraph(
      `Data Source: ${cwv.dataSource}. ` +
        `LCP: ${cwv.lcpMs !== null ? `${Math.round(cwv.lcpMs)} ms` : 'Unavailable'} | ` +
        `INP: ${cwv.inpMs !== null ? `${Math.round(cwv.inpMs)} ms` : 'Unavailable'} | ` +
        `CLS: ${cwv.cls !== null ? cwv.cls.toFixed(3) : 'Unavailable'}.`
    );
  } else {
    addParagraph('Data unavailable for this metric. Run Technical SEO Check to fetch live PageSpeed Insights / CrUX data.');
  }

  // 3. Google Search Console Performance
  addHeading('3. Google Search Console Performance');
  if (payload.gscSummary) {
    const g = payload.gscSummary;
    addParagraph(
      `Data Source: ${g.dataSource}. ` +
        `Clicks: ${g.clicks.toLocaleString()} | Impressions: ${g.impressions.toLocaleString()} | ` +
        `CTR: ${g.ctrPct.toFixed(2)}% | Avg Position: ${g.avgPosition.toFixed(1)}.`
    );
  } else {
    addParagraph('Data unavailable for this metric. Connect Google Search Console or upload a GSC CSV export.');
  }

  // 4. Top Issues by Severity
  addHeading('4. Top Audit Issues by Severity');
  const sortedIssues = [...payload.issues]
    .sort((a, b) => {
      const rank = { Critical: 0, High: 1, Medium: 2, Low: 3 };
      return rank[a.severity] - rank[b.severity];
    })
    .slice(0, 20);

  if (sortedIssues.length === 0) {
    addParagraph('No audit issues detected in the provided crawl snapshot.');
  } else {
    for (const issue of sortedIssues) {
      addParagraph(
        `[${issue.severity}] ${issue.ruleCode} — ${issue.url}\n` +
          `Evidence: ${issue.evidence} (${issue.dataSource})\n` +
          `Fix: ${issue.exactFix} [Effort: ${issue.effort}]`,
        9
      );
    }
  }

  // 5. Keywords, Backlinks & AI Visibility
  addHeading('5. Keywords, Partial Backlink Index & AI Visibility');
  addParagraph(
    `Tracked Keywords: ${payload.trackedKeywordsCount} (Free tier limit: 20). ` +
      `Discovered Backlinks (Common Crawl partial public index): ${payload.discoveredBacklinksCount}. ` +
      `Note: Common Crawl is a partial public-web index, not a commercial backlink index.`
  );
  addParagraph(`AI Visibility / GEO Status: ${payload.aiVisibilitySummary}`);

  // 6. Prioritized 30 / 60 / 90-Day Action Plan
  addHeading('6. Prioritized 30 / 60 / 90-Day Action Plan');
  addParagraph('Days 1-30 (Critical & Technical): Fix 4xx/5xx errors, canonical mismatches, broken internal links, and noindex pages in sitemap.');
  addParagraph('Days 31-60 (On-Page & Internal Links): Resolve duplicate titles/meta descriptions, expand thin pages (<250 words), and add contextual internal links to orphan pages.');
  addParagraph('Days 61-90 (Search Console & GEO): Optimize GSC quick-win queries (positions 4-15), add valid JSON-LD schema, and monitor AI citation readiness.');

  const arrayBuffer = doc.output('arraybuffer');
  return new Uint8Array(arrayBuffer);
}

