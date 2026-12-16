import type { PlatformState } from '../store/useExamStore';
import type { ExamAttempt, Question, UserAccount } from '../types';
import {
  buildClientBackupJson,
  buildClientBackupSql,
  parseBackupJsonFile,
} from '../utils/backupData';
import {
  computeClassItemVisualStats,
  computeQuestionQualityStats,
} from '../utils/questionAnalysis';
import { parseQuestionsFromText, serializeQuestionsToText } from '../utils/questionText';
import {
  parseTableInputToEditableRows,
  UserImportMode,
  validateUserImportRows,
} from '../utils/userImport';

type ImageTarget = 'question' | 'option' | 'avatar';

interface ProcessImagePayload {
  file: File;
  target: ImageTarget;
}

interface WorkerRequest {
  id: number;
  type:
    | 'PROCESS_IMAGE'
    | 'PARSE_QUESTIONS'
    | 'SERIALIZE_QUESTIONS'
    | 'PARSE_VALIDATE_USERS'
    | 'BUILD_BACKUP_JSON'
    | 'BUILD_BACKUP_SQL'
    | 'PARSE_BACKUP_JSON'
    | 'ANALYZE_QUESTION_QUALITY';
  payload: unknown;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca hasil kompresi gambar.'));
    reader.readAsDataURL(blob);
  });
}

async function encodeOffscreen(
  canvas: OffscreenCanvas,
  preferredMime: 'image/webp' | 'image/jpeg',
  quality: number,
): Promise<{ blob: Blob; mimeType: 'image/webp' | 'image/jpeg' }> {
  try {
    const blob = await canvas.convertToBlob({ type: preferredMime, quality });
    if (blob.type === 'image/webp' || preferredMime === 'image/jpeg') {
      return {
        blob,
        mimeType: blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg',
      };
    }
  } catch {
    // Fallback to JPEG below
  }
  const jpegBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return { blob: jpegBlob, mimeType: 'image/jpeg' };
}

async function processImageInWorker({ file, target }: ProcessImagePayload) {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    throw new Error('OFFSCREEN_UNSUPPORTED');
  }

  const bitmap = await createImageBitmap(file);
  try {
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (srcW <= 0 || srcH <= 0) {
      throw new Error('Dimensi gambar tidak valid.');
    }

    if (target === 'avatar') {
      const size = Math.min(320, Math.max(128, Math.min(srcW, srcH)));
      const cropSide = Math.min(srcW, srcH);
      const sx = Math.floor((srcW - cropSide) / 2);
      const sy = Math.floor((srcH - cropSide) / 2);

      const canvas = new OffscreenCanvas(size, size);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('OFFSCREEN_UNSUPPORTED');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, sx, sy, cropSide, cropSide, 0, 0, size, size);

      const targetMaxBytes = 80 * 1024;
      const qualities = [0.85, 0.74, 0.62, 0.5];
      let chosen: { blob: Blob; mimeType: 'image/webp' | 'image/jpeg' } | null = null;

      for (const q of qualities) {
        chosen = await encodeOffscreen(canvas, 'image/webp', q);
        if (chosen.blob.size <= targetMaxBytes) break;
      }

      const finalResult = chosen!;
      const dataUrl = await blobToDataUrl(finalResult.blob);
      const compressedBytes = finalResult.blob.size;
      const savedPercent =
        file.size > 0 ? Math.max(0, Math.round(((file.size - compressedBytes) / file.size) * 100)) : 0;

      return {
        dataUrl,
        mimeType: finalResult.mimeType,
        width: size,
        height: size,
        originalBytes: file.size,
        compressedBytes,
        savedPercent,
      };
    }

    const maxW = target === 'question' ? 1280 : 640;
    const maxH = target === 'question' ? 960 : 480;
    const targetMaxBytes = target === 'question' ? 180 * 1024 : 90 * 1024;

    const scale = Math.min(1, maxW / srcW, maxH / srcH);
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));

    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('OFFSCREEN_UNSUPPORTED');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, outW, outH);

    const qualities = [0.82, 0.72, 0.62, 0.5];
    let chosen: { blob: Blob; mimeType: 'image/webp' | 'image/jpeg' } | null = null;

    for (const q of qualities) {
      chosen = await encodeOffscreen(canvas, 'image/webp', q);
      if (chosen.blob.size <= targetMaxBytes) break;
    }

    if (chosen && chosen.blob.size > 380 * 1024) {
      const smallW = Math.max(1, Math.round(outW * 0.75));
      const smallH = Math.max(1, Math.round(outH * 0.75));
      const smallCanvas = new OffscreenCanvas(smallW, smallH);
      const sCtx = smallCanvas.getContext('2d');
      if (sCtx) {
        sCtx.fillStyle = '#FFFFFF';
        sCtx.fillRect(0, 0, smallW, smallH);
        sCtx.imageSmoothingEnabled = true;
        sCtx.imageSmoothingQuality = 'high';
        sCtx.drawImage(canvas, 0, 0, smallW, smallH);
        chosen = await encodeOffscreen(smallCanvas, 'image/webp', 0.55);
      }
    }

    const finalResult = chosen!;
    const dataUrl = await blobToDataUrl(finalResult.blob);
    const compressedBytes = finalResult.blob.size;
    const savedPercent =
      file.size > 0 ? Math.max(0, Math.round(((file.size - compressedBytes) / file.size) * 100)) : 0;

    return {
      dataUrl,
      mimeType: finalResult.mimeType,
      width: outW,
      height: outH,
      originalBytes: file.size,
      compressedBytes,
      savedPercent,
    };
  } finally {
    bitmap.close();
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, payload } = event.data;
  try {
    let result: unknown;
    switch (type) {
      case 'PROCESS_IMAGE':
        result = await processImageInWorker(payload as ProcessImagePayload);
        break;
      case 'PARSE_QUESTIONS':
        result = parseQuestionsFromText((payload as { rawText: string }).rawText);
        break;
      case 'SERIALIZE_QUESTIONS':
        result = serializeQuestionsToText((payload as { questions: Question[] }).questions);
        break;
      case 'PARSE_VALIDATE_USERS': {
        const p = payload as {
          rawText: string;
          mode: UserImportMode;
          existingUsers: UserAccount[];
        };
        const parsed = parseTableInputToEditableRows(p.rawText, p.mode);
        const validated =
          parsed.rows.length > 0 ? validateUserImportRows(parsed.rows, p.existingUsers) : [];
        result = { rows: parsed.rows, validated, error: parsed.error };
        break;
      }
      case 'BUILD_BACKUP_JSON': {
        const p = payload as {
          state: PlatformState;
          exportedBy: string;
          sourceMode: 'mysql' | 'local';
        };
        const archive = buildClientBackupJson(p.state, p.exportedBy, p.sourceMode);
        result = {
          archive,
          jsonText: JSON.stringify(archive, null, 2),
        };
        break;
      }
      case 'BUILD_BACKUP_SQL': {
        const p = payload as { state: PlatformState; exportedBy: string };
        result = buildClientBackupSql(p.state, p.exportedBy);
        break;
      }
      case 'PARSE_BACKUP_JSON':
        result = parseBackupJsonFile((payload as { rawText: string }).rawText);
        break;
      case 'ANALYZE_QUESTION_QUALITY': {
        const p = payload as {
          questions: Question[];
          scopedSubmittedAttempts: ExamAttempt[];
          allSubmittedAttempts: ExamAttempt[];
          targetClasses: string[];
        };
        result = {
          questionStats: computeQuestionQualityStats(p.questions, p.scopedSubmittedAttempts),
          classVisualStats: computeClassItemVisualStats(
            p.questions,
            p.allSubmittedAttempts,
            p.targetClasses,
          ),
        };
        break;
      }
      default:
        throw new Error(`Unknown worker task: ${String(type)}`);
    }
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker processing failed',
    });
  }
};
