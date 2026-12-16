import { AVAILABLE_CLASSES } from '../constants';
import { Exam, GlobalSecurityConfig, UserAccount } from '../types';

export function normalizeClassName(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeClassList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const clean = normalizeClassName(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export function getAdminManagedClasses(
  globalConfig?: Pick<GlobalSecurityConfig, 'managedClasses'> | null,
): string[] {
  if (globalConfig && Array.isArray(globalConfig.managedClasses)) {
    return normalizeClassList(globalConfig.managedClasses);
  }
  return [...AVAILABLE_CLASSES];
}

export function getUserAllowedExamClasses(
  user?: Pick<UserAccount, 'role' | 'assignedClasses'> | null,
  globalConfig?: Pick<GlobalSecurityConfig, 'managedClasses'> | null,
): string[] {
  if (!user) return [];
  const managed = getAdminManagedClasses(globalConfig);
  if (user.role === 'admin') {
    return managed;
  }
  if (user.role !== 'guru') {
    return [];
  }
  const managedLookup = new Map<string, string>(
    managed.map((cls) => [cls.toLowerCase(), cls]),
  );
  const assigned = normalizeClassList(user.assignedClasses ?? []);
  const filtered: string[] = [];
  for (const cls of assigned) {
    const official = managedLookup.get(cls.toLowerCase());
    if (official && !filtered.includes(official)) {
      filtered.push(official);
    }
  }
  return filtered;
}

export function validateExamTargetClassesForUser(
  targetClasses: unknown,
  user?: Pick<UserAccount, 'role' | 'assignedClasses'> | null,
  globalConfig?: Pick<GlobalSecurityConfig, 'managedClasses'> | null,
): { ok: true; classes: string[] } | { ok: false; error: string } {
  if (!user || (user.role !== 'admin' && user.role !== 'guru')) {
    return {
      ok: false,
      error: 'Hanya Admin atau Guru yang dapat menentukan kelas peserta ujian.',
    };
  }

  const allowed = getUserAllowedExamClasses(user, globalConfig);
  if (user.role === 'guru' && allowed.length === 0) {
    return {
      ok: false,
      error:
        'Anda belum memiliki penugasan kelas dari Admin. Hubungi Administrator untuk mengatur hak akses kelas.',
    };
  }
  if (allowed.length === 0) {
    return {
      ok: false,
      error: 'Daftar kelas resmi belum tersedia dalam pengaturan Admin.',
    };
  }

  const requested = normalizeClassList(targetClasses);
  if (requested.length === 0) {
    return {
      ok: false,
      error: 'Pilih minimal 1 kelas peserta ujian.',
    };
  }

  const allowedLookup = new Map<string, string>(
    allowed.map((cls) => [cls.toLowerCase(), cls]),
  );
  const unauthorized: string[] = [];
  const canonical: string[] = [];
  for (const cls of requested) {
    const match = allowedLookup.get(cls.toLowerCase());
    if (!match) {
      unauthorized.push(cls);
    } else if (!canonical.includes(match)) {
      canonical.push(match);
    }
  }

  if (unauthorized.length > 0) {
    return {
      ok: false,
      error: `Kelas berikut tidak sesuai dengan pengaturan atau penugasan Admin: ${unauthorized.join(', ')}.`,
    };
  }

  return { ok: true, classes: canonical };
}

export function isExamManageableByUser(
  exam?: Pick<Exam, 'createdBy' | 'targetClasses'> | null,
  user?: Pick<UserAccount, 'id' | 'role' | 'assignedClasses'> | null,
  globalConfig?: Pick<GlobalSecurityConfig, 'managedClasses'> | null,
): boolean {
  if (!exam || !user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'guru') return false;
  if (exam.createdBy !== user.id) return false;

  const allowed = getUserAllowedExamClasses(user, globalConfig);
  if (allowed.length === 0) return false;

  const allowedSet = new Set(allowed.map((cls) => cls.toLowerCase()));
  const examClasses = normalizeClassList(exam.targetClasses);
  if (examClasses.length === 0) return false;

  return examClasses.every((cls) => allowedSet.has(cls.toLowerCase()));
}
