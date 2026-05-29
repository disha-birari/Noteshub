/**
 * Performs optical character recognition (OCR) on an image file locally inside the browser.
 */
export const extractTextFromImage = async (file: File): Promise<string> => {
  // Dynamically import tesseract.js only inside browser runtime to guarantee SSR compilation safety
  const { default: Tesseract } = await import('tesseract.js');
  
  // Convert File to Object URL for the local browser worker context
  const imageUrl = URL.createObjectURL(file);
  
  try {
    const result = await Tesseract.recognize(imageUrl, 'eng');
    return result.data.text;
  } finally {
    // Revoke object URL immediately to prevent browser memory leaks
    URL.revokeObjectURL(imageUrl);
  }
};
