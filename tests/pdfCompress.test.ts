import { describe, it, expect } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { compressPdfFile, type PdfCompressStage } from '@/lib/pdf/engine';

async function makeTextPdf(pagesCount: number): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.setTitle('Large Metadata Title '.repeat(50));
  doc.setAuthor('ToolVerse QA');
  for (let i = 0; i < pagesCount; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Page ${i + 1} — ToolVerse PDF Compression Test`, { x: 50, y: 780, size: 14, font });
  }
  const bytes = await doc.save();
  return new File([bytes], 'sample-5page.pdf', { type: 'application/pdf' });
}

describe('Phase 3 — Target-Size PDF Compression Engine', () => {
  it('compresses a 5-page text PDF within 100KB target while preserving exact page count and reporting stages', async () => {
    const file = await makeTextPdf(5);
    const stages: PdfCompressStage[] = [];
    const res = await compressPdfFile(file, {
      targetKb: 100,
      onProgress: (s) => stages.push(s),
    });

    expect(res.pageCount).toBe(5);
    expect(res.compressedSize).toBeLessThanOrEqual(100 * 1024);
    expect(res.targetReached).toBe(true);
    expect(stages).toContain('Reading PDF');
    expect(stages).toContain('Rebuilding document');
    expect(stages).toContain('Finalizing');

    const loaded = await PDFDocument.load(res.bytes);
    expect(loaded.getPageCount()).toBe(5);
  });

  it('reports exact smallest achievable size when an unreachable target is requested', async () => {
    const file = await makeTextPdf(5);
    const res = await compressPdfFile(file, { targetKb: 1 });
    expect(res.targetReached).toBe(false);
    expect(res.message).toMatch(/Target 1KB could not be reached\. Smallest possible size: \d+KB\./);
  });

  it('rejects zero-byte and corrupted PDFs with specific error messages', async () => {
    const empty = new File([], 'empty.pdf', { type: 'application/pdf' });
    await expect(compressPdfFile(empty, { targetKb: 200 })).rejects.toThrow(/empty/i);

    const corrupt = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], 'broken.pdf', {
      type: 'application/pdf',
    });
    await expect(compressPdfFile(corrupt, { targetKb: 200 })).rejects.toThrow(/corrupted|Invalid/i);
  });

  it('supports cancellation via AbortSignal', async () => {
    const file = await makeTextPdf(5);
    const controller = new AbortController();
    controller.abort();
    await expect(
      compressPdfFile(file, { targetKb: 200, signal: controller.signal })
    ).rejects.toThrow(/cancelled/i);
  });
});

