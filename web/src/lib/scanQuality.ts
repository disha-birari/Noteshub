export interface ScanQualityReport {
  score: number;
  status: 'good' | 'warn';
  issues: string[];
}

/**
 * Evaluates an image scan on an offscreen 256x256 canvas using:
 * 1) 3x3 Laplacian variance for blur detection
 * 2) Luminance mean & standard deviation for blank / dark / low-contrast detection
 */
export async function checkScanQuality(file: File): Promise<ScanQualityReport> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    return { score: 95, status: 'good', issues: [] };
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read image'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image'));
      el.src = dataUrl;
    });

    const w = 256;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { score: 90, status: 'good', issues: [] };

    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);

    const gray = new Float32Array(w * h);
    let sum = 0;
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      gray[i] = lum;
      sum += lum;
    }

    const mean = sum / (w * h);
    let sqDiff = 0;
    for (let i = 0; i < gray.length; i++) {
      const d = gray[i] - mean;
      sqDiff += d * d;
    }
    const stdDev = Math.sqrt(sqDiff / gray.length);

    // 3x3 Laplacian variance for sharpness
    let lapSum = 0;
    let lapSq = 0;
    let count = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const lap =
          gray[idx - w] +
          gray[idx + w] +
          gray[idx - 1] +
          gray[idx + 1] -
          4 * gray[idx];
        lapSum += lap;
        lapSq += lap * lap;
        count++;
      }
    }
    const lapMean = lapSum / Math.max(1, count);
    const lapVariance = lapSq / Math.max(1, count) - lapMean * lapMean;

    const issues: string[] = [];
    let score = 100;

    if (stdDev < 14) {
      issues.push('Blank or very low-contrast page detected');
      score -= 40;
    }
    if (mean < 52) {
      issues.push('Scan appears too dark — consider brighter lighting');
      score -= 25;
    }
    if (lapVariance < 65) {
      issues.push('Image looks blurry — text OCR accuracy may be reduced');
      score -= 30;
    }

    return {
      score: Math.max(10, score),
      status: issues.length > 0 ? 'warn' : 'good',
      issues,
    };
  } catch {
    return { score: 90, status: 'good', issues: [] };
  }
}
