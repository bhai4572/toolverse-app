import { PDFDocument, degrees } from 'pdf-lib';

export async function mergePdfFiles(files: File[]): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.create();

  for (const file of files) {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await PDFDocument.load(arrayBuffer);
    const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
    copiedPages.forEach((page) => mergedPdf.addPage(page));
  }

  return await mergedPdf.save();
}

export async function splitPdfFile(
  file: File,
  pageIndicesToExtract: number[]
): Promise<Uint8Array> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const newPdf = await PDFDocument.create();

  const validIndices = pageIndicesToExtract.filter(
    (idx) => idx >= 0 && idx < pdf.getPageCount()
  );

  const copiedPages = await newPdf.copyPages(pdf, validIndices);
  copiedPages.forEach((page) => newPdf.addPage(page));

  return await newPdf.save();
}

export async function rotatePdfPages(
  file: File,
  rotationAngle: 90 | 180 | 270,
  targetPages?: number[]
): Promise<Uint8Array> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await PDFDocument.load(arrayBuffer);
  const totalPages = pdf.getPageCount();

  const pagesToRotate = targetPages
    ? targetPages.filter((idx) => idx >= 0 && idx < totalPages)
    : pdf.getPageIndices();

  pagesToRotate.forEach((pageIdx) => {
    const page = pdf.getPage(pageIdx);
    const currentRotation = page.getRotation().angle;
    page.setRotation(degrees((currentRotation + rotationAngle) % 360));
  });

  return await pdf.save();
}

export async function imagesToPdfFile(
  imageFiles: File[],
  pageSize: 'A4' | 'Letter' | 'Fit' = 'A4'
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();

  for (const file of imageFiles) {
    const arrayBuffer = await file.arrayBuffer();
    let embeddedImage;

    if (file.type.includes('png')) {
      embeddedImage = await pdfDoc.embedPng(arrayBuffer);
    } else {
      embeddedImage = await pdfDoc.embedJpg(arrayBuffer);
    }

    let width = embeddedImage.width;
    let height = embeddedImage.height;

    if (pageSize === 'A4') {
      width = 595.28;
      height = 841.89;
    } else if (pageSize === 'Letter') {
      width = 612.0;
      height = 792.0;
    }

    const page = pdfDoc.addPage([width, height]);

    // Scale image to fit within page dimensions with 20px padding
    const padding = 20;
    const availableW = width - padding * 2;
    const availableH = height - padding * 2;

    const imgAspect = embeddedImage.width / embeddedImage.height;
    const pageAspect = availableW / availableH;

    let drawW = availableW;
    let drawH = availableH;

    if (imgAspect > pageAspect) {
      drawH = availableW / imgAspect;
    } else {
      drawW = availableH * imgAspect;
    }

    const x = (width - drawW) / 2;
    const y = (height - drawH) / 2;

    page.drawImage(embeddedImage, {
      x,
      y,
      width: drawW,
      height: drawH,
    });
  }

  return await pdfDoc.save();
}

export async function reorderPdfPages(
  file: File,
  newOrderIndices: number[]
): Promise<Uint8Array> {
  const arrayBuffer = await file.arrayBuffer();
  const originalPdf = await PDFDocument.load(arrayBuffer);
  const newPdf = await PDFDocument.create();

  const copiedPages = await newPdf.copyPages(originalPdf, newOrderIndices);
  copiedPages.forEach((page) => newPdf.addPage(page));

  return await newPdf.save();
}

export type PdfCompressStage =
  | 'Reading PDF'
  | 'Optimizing images'
  | 'Rebuilding document'
  | 'Finalizing';

export interface CompressPdfOptions {
  targetKb?: number;
  profile?: 'balanced' | 'maximum';
  maxAttempts?: number;
  onProgress?: (stage: PdfCompressStage) => void;
  signal?: AbortSignal;
}

export interface CompressPdfResult {
  bytes: Uint8Array;
  originalSize: number;
  compressedSize: number;
  pageCount: number;
  targetKb: number | null;
  targetReached: boolean;
  attempts: number;
  message?: string;
}

async function recompressJpegBytesInBrowser(
  jpegBytes: Uint8Array,
  scale: number,
  quality: number
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return null;
  }
  try {
    const blob = new Blob([jpegBytes as BlobPart], { type: 'image/jpeg' });
    const bitmap = await createImageBitmap(blob);
    const w = Math.max(32, Math.round(bitmap.width * scale));
    const h = Math.max(32, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const outBlob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (!outBlob) return null;
    return new Uint8Array(await outBlob.arrayBuffer());
  } catch {
    return null;
  }
}

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new Error('Compression cancelled by user.');
  }
}

/**
 * Target-aware client-side PDF compressor.
 * Preserves text, links, and page count; strips metadata, enables object streams,
 * and progressively downsamples/recompresses embedded JPEG XObjects when needed to hit targetKb.
 */
export async function compressPdfFile(
  file: File,
  options: CompressPdfOptions = {}
): Promise<CompressPdfResult> {
  const { targetKb, profile = 'balanced', maxAttempts = 5, onProgress, signal } = options;

  if (!file || file.size === 0) {
    throw new Error('The selected PDF file is empty (0 bytes). Please choose a valid PDF.');
  }

  checkAborted(signal);
  onProgress?.('Reading PDF');

  const arrayBuffer = await file.arrayBuffer();
  const originalSize = arrayBuffer.byteLength;
  const header = new TextDecoder('ascii').decode(new Uint8Array(arrayBuffer.slice(0, 8)));
  if (!header.includes('%PDF-')) {
    throw new Error('Invalid or corrupted PDF file (missing %PDF header).');
  }

  let src: PDFDocument;
  try {
    src = await PDFDocument.load(arrayBuffer, { ignoreEncryption: false });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (/encrypt|password/i.test(msg)) {
      throw new Error('This PDF is password-protected or encrypted. Unlock it before compressing.');
    }
    throw new Error('Could not read this PDF. The file appears corrupted or unsupported.');
  }

  const pageCount = src.getPageCount();
  const targetBytes = targetKb && targetKb > 0 ? targetKb * 1024 : null;

  // Attempt 1: lossless structural repack (preserves text, links, page count, images)
  checkAborted(signal);
  onProgress?.('Rebuilding document');

  const buildStructural = async (doc: PDFDocument): Promise<Uint8Array> => {
    const out = await PDFDocument.create();
    const copied = await out.copyPages(doc, doc.getPageIndices());
    copied.forEach((p) => out.addPage(p));
    out.setTitle('');
    out.setAuthor('');
    out.setSubject('');
    out.setKeywords([]);
    out.setProducer('ToolVerse');
    out.setCreator('ToolVerse');
    return await out.save({ useObjectStreams: true });
  };

  let bestBytes = await buildStructural(src);
  if (bestBytes.byteLength >= originalSize) {
    bestBytes = new Uint8Array(arrayBuffer);
  }
  let attempts = 1;

  // Progressive embedded-image optimization if target not yet reached
  const steps =
    profile === 'maximum'
      ? [
          { scale: 0.8, quality: 0.72 },
          { scale: 0.65, quality: 0.56 },
          { scale: 0.5, quality: 0.42 },
          { scale: 0.38, quality: 0.3 },
        ]
      : [
          { scale: 0.9, quality: 0.8 },
          { scale: 0.75, quality: 0.65 },
          { scale: 0.6, quality: 0.5 },
          { scale: 0.48, quality: 0.38 },
        ];

  if (
    (!targetBytes || bestBytes.byteLength > targetBytes) &&
    typeof document !== 'undefined' &&
    typeof createImageBitmap !== 'undefined'
  ) {
    onProgress?.('Optimizing images');
    const limit = Math.min(steps.length, Math.max(0, maxAttempts - 1));

    for (let i = 0; i < limit; i++) {
      checkAborted(signal);
      if (targetBytes && bestBytes.byteLength <= targetBytes) break;

      const step = steps[i];
      const working = await PDFDocument.load(arrayBuffer, { ignoreEncryption: false });
      const ctx = working.context;
      let modifiedAny = false;

      for (const [, obj] of ctx.enumerateIndirectObjects()) {
        checkAborted(signal);
        const maybeStream = obj as { dict?: { lookup?: (k: unknown) => unknown; get?: (k: unknown) => unknown }; contents?: Uint8Array };
        if (!maybeStream?.dict || !(maybeStream.contents instanceof Uint8Array)) continue;
        const dictStr = String(maybeStream.dict);
        if (!dictStr.includes('/Subtype /Image') || !dictStr.includes('/DCTDecode')) continue;
        if (maybeStream.contents.byteLength < 8192) continue;

        const smaller = await recompressJpegBytesInBrowser(maybeStream.contents, step.scale, step.quality);
        if (smaller && smaller.byteLength < maybeStream.contents.byteLength) {
          maybeStream.contents = smaller;
          modifiedAny = true;
        }
      }

      if (!modifiedAny) break;
      onProgress?.('Rebuilding document');
      const candidate = await working.save({ useObjectStreams: true });
      attempts += 1;
      if (candidate.byteLength < bestBytes.byteLength) {
        bestBytes = candidate;
      }
      if (targetBytes && bestBytes.byteLength <= targetBytes) break;
    }
  }

  checkAborted(signal);
  onProgress?.('Finalizing');

  const compressedSize = bestBytes.byteLength;
  const targetReached = targetBytes ? compressedSize <= targetBytes : true;
  const actualKb = Math.ceil(compressedSize / 1024);
  const message =
    targetKb && !targetReached
      ? `Target ${targetKb}KB could not be reached. Smallest possible size: ${actualKb}KB.`
      : undefined;

  return {
    bytes: bestBytes,
    originalSize,
    compressedSize,
    pageCount,
    targetKb: targetKb ?? null,
    targetReached,
    attempts,
    message,
  };
}
