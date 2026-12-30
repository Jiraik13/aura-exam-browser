import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const UPLOADS_ROOT = process.env.VERCEL
  ? path.join(os.tmpdir(), 'uploads')
  : path.resolve(process.cwd(), 'uploads');
export const QUESTION_UPLOADS_ROOT = path.join(UPLOADS_ROOT, 'questions');
export const AVATAR_UPLOADS_ROOT = path.join(UPLOADS_ROOT, 'avatars');
const MAX_UPLOAD_BYTES = 512 * 1024; // 512 KB cap (images are already resized & compressed client-side)
const MAX_AVATAR_BYTES = 256 * 1024; // 256 KB cap for profile avatars

type AllowedMime = 'image/webp' | 'image/jpeg' | 'image/png';

const EXT_BY_MIME: Record<AllowedMime, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return cleaned || fallback;
}

function detectImageMagic(buf: Buffer): AllowedMime | null {
  if (buf.length < 12) return null;
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  return null;
}

export function ensureUploadsDir(): void {
  fs.mkdirSync(QUESTION_UPLOADS_ROOT, { recursive: true });
  fs.mkdirSync(AVATAR_UPLOADS_ROOT, { recursive: true });
}

export function saveStructuredQuestionImage(params: {
  examId: string;
  slot: string;
  base64Data: string;
}): { url: string; relativePath: string; sizeBytes: number; mimeType: AllowedMime } {
  ensureUploadsDir();

  const rawPayload = params.base64Data.includes(',')
    ? params.base64Data.slice(params.base64Data.indexOf(',') + 1)
    : params.base64Data;

  const buffer = Buffer.from(rawPayload.trim(), 'base64');
  if (buffer.length === 0) {
    throw new Error('Data gambar kosong atau rusak.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Ukuran gambar melebihi batas maksimal server (512 KB setelah kompresi).');
  }

  const detectedMime = detectImageMagic(buffer);
  if (!detectedMime) {
    throw new Error('Format file ditolak. Hanya gambar WebP, JPEG, atau PNG yang diizinkan.');
  }

  const now = new Date();
  const monthFolder = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const examFolder = sanitizeSegment(params.examId, 'general');
  const slotPrefix = sanitizeSegment(params.slot, 'img');
  const ext = EXT_BY_MIME[detectedMime];
  const fileName = `${slotPrefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

  const targetDir = path.join(QUESTION_UPLOADS_ROOT, examFolder, monthFolder);
  fs.mkdirSync(targetDir, { recursive: true });

  const fullPath = path.join(targetDir, fileName);
  fs.writeFileSync(fullPath, buffer);

  const relativePath = `questions/${examFolder}/${monthFolder}/${fileName}`;
  return {
    url: `/uploads/${relativePath}`,
    relativePath,
    sizeBytes: buffer.length,
    mimeType: detectedMime,
  };
}

export function deleteStructuredQuestionImage(imageUrl?: string | null): boolean {
  if (!imageUrl || typeof imageUrl !== 'string') return false;
  if (!imageUrl.startsWith('/uploads/questions/')) return false;

  const relativeFromUploads = imageUrl.slice('/uploads/'.length);
  const resolved = path.resolve(UPLOADS_ROOT, relativeFromUploads);
  const normalizedRoot = `${path.resolve(QUESTION_UPLOADS_ROOT)}${path.sep}`;
  if (!resolved.startsWith(normalizedRoot)) {
    return false;
  }
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function saveStructuredAvatarImage(params: {
  userId: string;
  base64Data: string;
}): { url: string; relativePath: string; sizeBytes: number; mimeType: AllowedMime } {
  ensureUploadsDir();

  const rawPayload = params.base64Data.includes(',')
    ? params.base64Data.slice(params.base64Data.indexOf(',') + 1)
    : params.base64Data;

  const buffer = Buffer.from(rawPayload.trim(), 'base64');
  if (buffer.length === 0) {
    throw new Error('Data foto profil kosong atau rusak.');
  }
  if (buffer.length > MAX_AVATAR_BYTES) {
    throw new Error('Ukuran foto profil melebihi batas server (256 KB setelah kompresi).');
  }

  const detectedMime = detectImageMagic(buffer);
  if (!detectedMime) {
    throw new Error('Format foto profil ditolak. Gunakan JPG, PNG, atau WebP.');
  }

  const userFolder = sanitizeSegment(params.userId, 'user');
  const ext = EXT_BY_MIME[detectedMime];
  const fileName = `avatar-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

  const targetDir = path.join(AVATAR_UPLOADS_ROOT, userFolder);
  fs.mkdirSync(targetDir, { recursive: true });

  const fullPath = path.join(targetDir, fileName);
  fs.writeFileSync(fullPath, buffer);

  const relativePath = `avatars/${userFolder}/${fileName}`;
  return {
    url: `/uploads/${relativePath}`,
    relativePath,
    sizeBytes: buffer.length,
    mimeType: detectedMime,
  };
}

export function deleteStructuredAvatarImage(avatarUrl?: string | null): boolean {
  if (!avatarUrl || typeof avatarUrl !== 'string') return false;
  if (!avatarUrl.startsWith('/uploads/avatars/')) return false;

  const relativeFromUploads = avatarUrl.slice('/uploads/'.length);
  const resolved = path.resolve(UPLOADS_ROOT, relativeFromUploads);
  const normalizedRoot = `${path.resolve(AVATAR_UPLOADS_ROOT)}${path.sep}`;
  if (!resolved.startsWith(normalizedRoot)) {
    return false;
  }
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
