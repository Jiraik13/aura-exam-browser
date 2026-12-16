import { canProcessImageInWorker, processImageViaWorker } from './workerClient';

export interface ProcessedQuestionImage {
  dataUrl: string;
  mimeType: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
  savedPercent: number;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB raw limit before client resize

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File gambar tidak dapat dibaca atau rusak.'));
    };
    img.src = objectUrl;
  });
}

function canvasToDataUrl(
  canvas: HTMLCanvasElement,
  mime: 'image/webp' | 'image/jpeg',
  quality: number,
): string {
  const result = canvas.toDataURL(mime, quality);
  // Some browsers fall back to PNG if WebP encoding isn't supported
  if (mime === 'image/webp' && !result.startsWith('data:image/webp')) {
    return canvas.toDataURL('image/jpeg', quality);
  }
  return result;
}

function estimateBase64Bytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return dataUrl.length;
  const b64 = dataUrl.slice(idx + 1);
  return Math.floor((b64.length * 3) / 4);
}

/**
 * Validates format & raw size, automatically resizes dimensions, and compresses
 * to lightweight WebP/JPEG in the browser before sending to server.
 */
export async function processQuestionImageFile(
  file: File,
  target: 'question' | 'option',
): Promise<ProcessedQuestionImage> {
  const mimeLower = file.type.toLowerCase();
  const hasAllowedExt = /\.(jpe?g|png|webp|gif)$/i.test(file.name);
  if (!ALLOWED_IMAGE_MIMES.has(mimeLower) && !(mimeLower === '' && hasAllowedExt)) {
    throw new Error('Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau GIF.');
  }

  if (file.size === 0) {
    throw new Error('File gambar kosong.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error(
      `Ukuran file terlalu besar (${formatBytesCompact(file.size)}). Maksimal file input 10 MB.`,
    );
  }

  if (canProcessImageInWorker()) {
    try {
      return await processImageViaWorker(file, target);
    } catch {
      // Fallback to main-thread canvas below if OffscreenCanvas fails
    }
  }

  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW === 0 || srcH === 0) {
    throw new Error('Dimensi gambar tidak valid.');
  }

  const maxW = target === 'question' ? 1280 : 640;
  const maxH = target === 'question' ? 960 : 480;
  const targetMaxBytes = target === 'question' ? 180 * 1024 : 90 * 1024;

  const scale = Math.min(1, maxW / srcW, maxH / srcH);
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar Canvas.');
  }

  // Fill white backdrop so transparent PNGs stay clean and readable in exam UI
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, outW, outH);

  const qualities = [0.82, 0.72, 0.62, 0.5];
  let bestDataUrl = '';
  let bestBytes = Infinity;

  for (const q of qualities) {
    const candidate = canvasToDataUrl(canvas, 'image/webp', q);
    const bytes = estimateBase64Bytes(candidate);
    bestDataUrl = candidate;
    bestBytes = bytes;
    if (bytes <= targetMaxBytes) break;
  }

  // Hard cap fallback: scale down 25% more if image is extremely noisy and still > 380 KB
  if (bestBytes > 380 * 1024) {
    const smallerCanvas = document.createElement('canvas');
    smallerCanvas.width = Math.max(1, Math.round(outW * 0.75));
    smallerCanvas.height = Math.max(1, Math.round(outH * 0.75));
    const sCtx = smallerCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#FFFFFF';
      sCtx.fillRect(0, 0, smallerCanvas.width, smallerCanvas.height);
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      sCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
      bestDataUrl = canvasToDataUrl(smallerCanvas, 'image/webp', 0.55);
      bestBytes = estimateBase64Bytes(bestDataUrl);
    }
  }

  const outMime: 'image/webp' | 'image/jpeg' = bestDataUrl.startsWith('data:image/webp')
    ? 'image/webp'
    : 'image/jpeg';

  const savedPercent =
    file.size > 0 ? Math.max(0, Math.round(((file.size - bestBytes) / file.size) * 100)) : 0;

  return {
    dataUrl: bestDataUrl,
    mimeType: outMime,
    width: outW,
    height: outH,
    originalBytes: file.size,
    compressedBytes: bestBytes,
    savedPercent,
  };
}

/**
 * Validates, center-crops to 320x320 square, and compresses user avatar photos
 * in-browser before sending to server.
 */
export async function processAvatarImageFile(file: File): Promise<ProcessedQuestionImage> {
  const mimeLower = file.type.toLowerCase();
  const hasAllowedExt = /\.(jpe?g|png|webp|gif)$/i.test(file.name);
  if (!ALLOWED_IMAGE_MIMES.has(mimeLower) && !(mimeLower === '' && hasAllowedExt)) {
    throw new Error('Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.');
  }

  if (file.size === 0) {
    throw new Error('File foto profil kosong.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error(
      `Ukuran file terlalu besar (${formatBytesCompact(file.size)}). Maksimal file input 10 MB.`,
    );
  }

  if (canProcessImageInWorker()) {
    try {
      return await processImageViaWorker(file, 'avatar');
    } catch {
      // Fallback to main-thread canvas below
    }
  }

  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW === 0 || srcH === 0) {
    throw new Error('Dimensi foto tidak valid.');
  }

  const size = Math.min(320, Math.max(128, Math.min(srcW, srcH)));
  const cropSide = Math.min(srcW, srcH);
  const sx = Math.floor((srcW - cropSide) / 2);
  const sy = Math.floor((srcH - cropSide) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar Canvas.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, size, size);

  const targetMaxBytes = 80 * 1024;
  const qualities = [0.85, 0.74, 0.62, 0.5];
  let bestDataUrl = '';
  let bestBytes = Infinity;

  for (const q of qualities) {
    const candidate = canvasToDataUrl(canvas, 'image/webp', q);
    const bytes = estimateBase64Bytes(candidate);
    bestDataUrl = candidate;
    bestBytes = bytes;
    if (bytes <= targetMaxBytes) break;
  }

  const outMime: 'image/webp' | 'image/jpeg' = bestDataUrl.startsWith('data:image/webp')
    ? 'image/webp'
    : 'image/jpeg';
  const savedPercent =
    file.size > 0 ? Math.max(0, Math.round(((file.size - bestBytes) / file.size) * 100)) : 0;

  return {
    dataUrl: bestDataUrl,
    mimeType: outMime,
    width: size,
    height: size,
    originalBytes: file.size,
    compressedBytes: bestBytes,
    savedPercent,
  };
}
