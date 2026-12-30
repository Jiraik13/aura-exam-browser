import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { NextFunction, Request, Response } from 'express';

export type UserRole = 'admin' | 'guru' | 'siswa';

export interface AuthContext {
  userId: string;
  role: UserRole;
  iat: number;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

// Di produksi secret wajib stabil dari env; fallback acak hanya untuk pengembangan lokal.
const ENV_AUTH_SECRET = process.env.AUTH_SECRET?.trim();
if (process.env.NODE_ENV === 'production' && !ENV_AUTH_SECRET) {
  throw new Error(
    'AUTH_SECRET wajib diisi di environment production (64 karakter hex acak) agar sesi login tetap valid setelah restart.',
  );
}
const RUNTIME_AUTH_SECRET =
  ENV_AUTH_SECRET || crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const BCRYPT_ROUNDS = 10;

// --- Password Hashing (bcrypt via bcryptjs, backward-compatible with scrypt) ---

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, BCRYPT_ROUNDS);
}

export function isBcryptHash(stored: string): boolean {
  return stored.startsWith('$2a$') || stored.startsWith('$2b$') || stored.startsWith('$2y$');
}

export function isScryptHash(stored: string): boolean {
  return stored.startsWith('scrypt:') && stored.split(':').length === 3;
}

export function verifyPassword(plain: string, stored: string): boolean {
  if (!plain || !stored) return false;
  if (isBcryptHash(stored)) {
    try {
      return bcrypt.compareSync(plain, stored);
    } catch {
      return false;
    }
  }
  if (isScryptHash(stored)) {
    const [, salt, hashHex] = stored.split(':');
    if (!salt || !hashHex) return false;
    try {
      const expected = Buffer.from(hashHex, 'hex');
      const actual = crypto.scryptSync(plain, salt, expected.length);
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }
  return false;
}

export function generateTemporaryPassword(length = 16): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const size = Math.max(12, Math.min(64, Math.floor(length)));
  let out = '';
  for (let i = 0; i < size; i++) {
    out += chars[crypto.randomInt(chars.length)];
  }
  return out;
}

// --- HMAC-SHA256 Signed Bearer Tokens ---

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

export function signAuthToken(userId: string, role: UserRole, minIat?: number): string {
  const nowSec = Math.max(Math.floor(Date.now() / 1000), minIat ?? 0);
  const payload: AuthContext = {
    userId,
    role,
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };
  const headerPart = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadPart = base64UrlEncode(JSON.stringify(payload));
  const data = `${headerPart}.${payloadPart}`;
  const sig = crypto
    .createHmac('sha256', RUNTIME_AUTH_SECRET)
    .update(data)
    .digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

export function verifyAuthToken(token: string): AuthContext | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerPart, payloadPart, sigPart] = parts;
    const data = `${headerPart}.${payloadPart}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', RUNTIME_AUTH_SECRET).update(data).digest(),
    );
    const a = Buffer.from(sigPart, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(payloadPart)) as AuthContext;
    if (
      !decoded ||
      typeof decoded.userId !== 'string' ||
      !['admin', 'guru', 'siswa'].includes(decoded.role) ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }
    if (Math.floor(Date.now() / 1000) > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

const revokedBeforeByUser = new Map<string, number>();

export function revokeUserTokensBefore(userId: string, epochSec?: number): number {
  const cutoff = epochSec ?? Math.floor(Date.now() / 1000);
  const existing = revokedBeforeByUser.get(userId) ?? 0;
  const next = Math.max(existing, cutoff);
  revokedBeforeByUser.set(userId, next);
  return next;
}

export function syncUserTokenRevocationEpoch(userId: string, tokensInvalidBefore: number): void {
  if (!userId || !Number.isFinite(tokensInvalidBefore) || tokensInvalidBefore <= 0) {
    revokedBeforeByUser.delete(userId);
    return;
  }
  revokedBeforeByUser.set(userId, tokensInvalidBefore);
}

export function isUserTokenRevoked(userId: string, tokenIat: number): boolean {
  const cutoff = revokedBeforeByUser.get(userId);
  if (!cutoff) return false;
  return tokenIat < cutoff;
}

export const AUTH_COOKIE_NAME = 'aura_session';

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || forwardedProto === 'https';
}

export function setAuthCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${TOKEN_TTL_SECONDS}`,
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearAuthCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${AUTH_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function isSameOriginCookieMutation(req: Request): boolean {
  const requestedWith = String(req.headers['x-requested-with'] ?? '').trim();
  if (requestedWith === 'XMLHttpRequest') {
    return true;
  }
  const expectedHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const originHeader = String(req.headers.origin ?? '').trim();
  if (!expectedHost || !originHeader) return false;
  try {
    const parsedOrigin = new URL(originHeader);
    return parsedOrigin.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

export function readAuthContext(req: Request): AuthContext | null {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let authSource: 'bearer' | 'cookie' | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
    authSource = 'bearer';
  } else {
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies[AUTH_COOKIE_NAME]) {
      token = cookies[AUTH_COOKIE_NAME];
      authSource = 'cookie';
    }
  }

  if (!token || !authSource) return null;

  const isMutatingMethod = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  if (authSource === 'cookie' && isMutatingMethod && !isSameOriginCookieMutation(req)) {
    return null;
  }

  const ctx = verifyAuthToken(token);
  if (!ctx) return null;
  if (isUserTokenRevoked(ctx.userId, ctx.iat)) return null;
  return ctx;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let authSource: 'bearer' | 'cookie' | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
    authSource = 'bearer';
  } else {
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies[AUTH_COOKIE_NAME]) {
      token = cookies[AUTH_COOKIE_NAME];
      authSource = 'cookie';
    }
  }

  if (!token || !authSource) {
    res.status(401).json({ ok: false, error: 'Sesi autentikasi tidak ditemukan. Silakan login kembali.' });
    return;
  }

  const isMutatingMethod = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  if (authSource === 'cookie' && isMutatingMethod && !isSameOriginCookieMutation(req)) {
    res.status(403).json({
      ok: false,
      error: 'Permintaan mutasi ditolak: validasi origin sesi tidak cocok.',
    });
    return;
  }

  const ctx = verifyAuthToken(token);
  if (!ctx) {
    res.status(401).json({ ok: false, error: 'Sesi login tidak valid atau telah kedaluwarsa.' });
    return;
  }
  if (isUserTokenRevoked(ctx.userId, ctx.iat)) {
    res.status(401).json({
      ok: false,
      error: 'Sesi login Anda telah direset atau diperbarui. Silakan masuk kembali.',
    });
    return;
  }
  req.auth = ctx;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ ok: false, error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({
        ok: false,
        error: 'Akses ditolak: peran akun Anda tidak memiliki izin untuk tindakan ini.',
      });
      return;
    }
    next();
  };
}

// --- Sliding-Window Rate Limiter & Per-Account Failed Login Lockout (Memory-Safe) ---

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const ACCOUNT_LOCKOUT_MAX_ATTEMPTS = 5;
const ACCOUNT_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

interface AccountLoginBucket {
  failedAttempts: number;
  resetAt: number;
  lockedUntil: number | null;
  lastIp?: string;
}

const accountLoginBuckets = new Map<string, AccountLoginBucket>();

function normalizeRateKeys(keys: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    const clean = String(k ?? '').trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function pruneAccountLoginBuckets(now: number): void {
  if (accountLoginBuckets.size <= 2000) return;
  for (const [k, v] of accountLoginBuckets.entries()) {
    if (now >= v.resetAt && (!v.lockedUntil || now >= v.lockedUntil)) {
      accountLoginBuckets.delete(k);
    }
  }
}

export function getAccountRateLimitStatus(keys: Array<string | undefined | null>): {
  locked: boolean;
  failedAttempts: number;
  remainingSeconds: number;
  lockedUntil: string | null;
} {
  const normalized = normalizeRateKeys(keys);
  const now = Date.now();
  let locked = false;
  let maxFailed = 0;
  let maxRemainingMs = 0;
  let latestLockUntil: number | null = null;

  for (const key of normalized) {
    const bucket = accountLoginBuckets.get(key);
    if (!bucket) continue;
    if (now >= bucket.resetAt && (!bucket.lockedUntil || now >= bucket.lockedUntil)) {
      accountLoginBuckets.delete(key);
      continue;
    }
    maxFailed = Math.max(maxFailed, bucket.failedAttempts);
    if (bucket.lockedUntil && bucket.lockedUntil > now) {
      locked = true;
      const rem = bucket.lockedUntil - now;
      if (rem > maxRemainingMs) {
        maxRemainingMs = rem;
        latestLockUntil = bucket.lockedUntil;
      }
    }
  }

  return {
    locked,
    failedAttempts: maxFailed,
    remainingSeconds: locked ? Math.max(1, Math.ceil(maxRemainingMs / 1000)) : 0,
    lockedUntil: latestLockUntil ? new Date(latestLockUntil).toISOString() : null,
  };
}

export function recordFailedLoginAttempt(
  keys: Array<string | undefined | null>,
  ip?: string,
): {
  locked: boolean;
  failedAttempts: number;
  remainingSeconds: number;
} {
  const normalized = normalizeRateKeys(keys);
  if (normalized.length === 0) {
    return { locked: false, failedAttempts: 0, remainingSeconds: 0 };
  }
  const now = Date.now();
  pruneAccountLoginBuckets(now);

  let highestFailed = 0;
  for (const key of normalized) {
    const existing = accountLoginBuckets.get(key);
    if (existing && now < existing.resetAt) {
      highestFailed = Math.max(highestFailed, existing.failedAttempts);
    }
  }

  const nextFailed = highestFailed + 1;
  const shouldLock = nextFailed >= ACCOUNT_LOCKOUT_MAX_ATTEMPTS;
  const nextResetAt = now + ACCOUNT_LOCKOUT_WINDOW_MS;
  const nextLockedUntil = shouldLock ? nextResetAt : null;

  for (const key of normalized) {
    accountLoginBuckets.set(key, {
      failedAttempts: nextFailed,
      resetAt: nextResetAt,
      lockedUntil: nextLockedUntil,
      lastIp: ip || accountLoginBuckets.get(key)?.lastIp,
    });
  }

  return {
    locked: shouldLock,
    failedAttempts: nextFailed,
    remainingSeconds: shouldLock ? Math.ceil(ACCOUNT_LOCKOUT_WINDOW_MS / 1000) : 0,
  };
}

export function clearAccountRateLimit(keys: Array<string | undefined | null>): {
  clearedKeys: number;
  clearedIpBuckets: number;
} {
  const normalized = normalizeRateKeys(keys);
  let clearedKeys = 0;
  let clearedIpBuckets = 0;
  const ipsToClear = new Set<string>();

  for (const key of normalized) {
    const bucket = accountLoginBuckets.get(key);
    if (bucket) {
      if (bucket.lastIp) ipsToClear.add(bucket.lastIp);
      accountLoginBuckets.delete(key);
      clearedKeys += 1;
    }
  }

  for (const ip of ipsToClear) {
    const loginIpKey = `/api/auth/login:${ip}`;
    if (rateBuckets.delete(loginIpKey)) {
      clearedIpBuckets += 1;
    }
  }

  return { clearedKeys, clearedIpBuckets };
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number | (() => number);
  message: string;
  onBlocked?: () => void;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    const limit =
      typeof options.maxRequests === 'function' ? options.maxRequests() : options.maxRequests;

    if (!bucket || now >= bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
      // Prune stale buckets occasionally to prevent unbounded memory growth
      if (rateBuckets.size > 2000) {
        for (const [k, v] of rateBuckets.entries()) {
          if (now >= v.resetAt) rateBuckets.delete(k);
        }
      }
      next();
      return;
    }

    if (bucket.count >= limit) {
      options.onBlocked?.();
      res.status(429).json({ ok: false, error: options.message });
      return;
    }

    bucket.count += 1;
    next();
  };
}

// --- Server-Side Exam Start Schedule Validation ---

export function isServerExamBeforeStart(
  scheduledDate?: string | null,
  scheduledStartTime?: string | null,
  now: Date = new Date(),
): boolean {
  const dateStr = scheduledDate?.trim();
  const timeStr = scheduledStartTime?.trim();
  if (!dateStr && !timeStr) return false;

  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  let day = now.getDate();

  if (dateStr) {
    const parts = dateStr.split('-').map(Number);
    if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
      [year, month, day] = parts;
    }
  }

  let hour = 0;
  let minute = 0;
  if (timeStr) {
    const tParts = timeStr.split(':').map(Number);
    if (tParts.length >= 2 && !Number.isNaN(tParts[0]) && !Number.isNaN(tParts[1])) {
      hour = tParts[0];
      minute = tParts[1];
    }
  }

  const startAt = new Date(year, month - 1, day, hour, minute, 0, 0);
  return now.getTime() < startAt.getTime();
}
