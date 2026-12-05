import { computeDHashFromCanvas } from './noteUtils';
import { extractTextFromImage } from './tesseractParser';

/**
 * Parses a PDF file and extracts text from up to the first 10 pages locally in the client browser.
 */
export const extractTextFromPDF = async (file: File): Promise<string> => {
  // Dynamically import pdfjs-dist only inside browser runtime to avoid SSR compilation crashes (DOMMatrix/window references)
  const pdfjsLib = await import('pdfjs-dist');

  // Use bundled worker from /public so pdfjs-dist v5 works reliably without external CDN 404s
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  let fullText = "";
  const maxPages = Math.min(pdf.numPages, 10);

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(" ");
    fullText += `\n--- Page ${pageNum} ---\n` + pageText;
  }

  return fullText.trim();
};

/**
 * Extracts text from a PDF, automatically falling back to client-side Tesseract OCR on rendered pages
 * when the PDF contains only scanned/handwritten images and negligible selectable text.
 */
export const extractTextFromPDFWithOCR = async (file: File, maxOcrPages: number = 3): Promise<string> => {
  const directText = await extractTextFromPDF(file);
  const stripped = directText.replace(/---\s*Page\s*\d+\s*---/gi, '').trim();
  if (stripped.length >= 40) {
    return directText;
  }

  if (typeof window === 'undefined') return directText;

  try {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const pagesToScan = Math.min(pdf.numPages, maxOcrPages);
    let ocrOutput = '';

    for (let pageNum = 1; pageNum <= pagesToScan; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(16, Math.round(viewport.width));
      canvas.height = Math.max(16, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) continue;

      const pageImageFile = new File([blob], `page_${pageNum}.png`, { type: 'image/png' });
      const pageOcr = await extractTextFromImage(pageImageFile);
      if (pageOcr.trim()) {
        ocrOutput += `\n--- Page ${pageNum} (OCR) ---\n${pageOcr.trim()}`;
      }
    }

    return ocrOutput.trim() || directText;
  } catch {
    return directText;
  }
};

/**
 * Renders the first page of a PDF onto a tiny 9x8 offscreen canvas and computes a 64-bit
 * perceptual difference hash so scanned / handwritten image-only PDFs can also be deduplicated.
 */
export const computePDFVisualHash = async (file: File): Promise<string | undefined> => {
  if (typeof window === 'undefined') return undefined;
  try {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 0.4 });

    const renderCanvas = document.createElement('canvas');
    renderCanvas.width = Math.max(16, Math.round(viewport.width));
    renderCanvas.height = Math.max(16, Math.round(viewport.height));
    const renderCtx = renderCanvas.getContext('2d');
    if (!renderCtx) return undefined;

    await page.render({ canvas: renderCanvas, canvasContext: renderCtx, viewport }).promise;

    const hashCanvas = document.createElement('canvas');
    hashCanvas.width = 9;
    hashCanvas.height = 8;
    const hashCtx = hashCanvas.getContext('2d');
    if (!hashCtx) return undefined;
    hashCtx.drawImage(renderCanvas, 0, 0, 9, 8);

    return computeDHashFromCanvas(hashCanvas);
  } catch {
    return undefined;
  }
};
