/**
 * Parses a PDF file and extracts text from up to the first 10 pages locally in the client browser.
 */
export const extractTextFromPDF = async (file: File): Promise<string> => {
  // Dynamically import pdfjs-dist only inside browser runtime to avoid SSR compilation crashes (DOMMatrix/window references)
  const pdfjsLib = await import('pdfjs-dist');

  // Set the worker URL dynamically based on the exact matching pdfjs version installed
  pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  
  let fullText = "";
  const maxPages = Math.min(pdf.numPages, 10);
  
  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item: any) => item.str)
      .join(" ");
    fullText += `\n--- Page ${pageNum} ---\n` + pageText;
  }
  
  return fullText.trim();
};
