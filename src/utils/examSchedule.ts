import { Exam, ExamLifecycleStatus, GlobalSecurityConfig, UserAccount } from '../types';
import { isExamManageableByUser } from './classAccess';

export function getLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDefaultTodayDate(): string {
  return getLocalDateString(new Date());
}

export function isExamScheduledForFutureDay(
  exam: Pick<Exam, 'scheduledDate'>,
  now: Date = new Date(),
): boolean {
  const dateStr = exam.scheduledDate?.trim();
  if (!dateStr) return false;
  return dateStr > getLocalDateString(now);
}

export function getExamStartDateTime(
  exam: Pick<Exam, 'scheduledDate' | 'scheduledStartTime'>,
): Date | null {
  const dateStr = exam.scheduledDate?.trim();
  const timeStr = exam.scheduledStartTime?.trim();
  if (!dateStr && !timeStr) return null;

  const now = new Date();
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

  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

export function isExamBeforeStartTime(
  exam: Pick<Exam, 'scheduledDate' | 'scheduledStartTime'>,
  now: Date = new Date(),
): boolean {
  const startAt = getExamStartDateTime(exam);
  if (!startAt) return false;
  return now.getTime() < startAt.getTime();
}

export function formatExamScheduleLabel(
  exam: Pick<Exam, 'scheduledDate' | 'scheduledStartTime'>,
): string {
  const dateStr = exam.scheduledDate?.trim();
  const timeStr = exam.scheduledStartTime?.trim();
  if (!dateStr && !timeStr) return 'Tersedia Langsung';

  let datePart = '';
  if (dateStr) {
    const parts = dateStr.split('-').map(Number);
    if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      datePart = d.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } else {
      datePart = dateStr;
    }
  }

  const timePart = timeStr ? `Pukul ${timeStr}` : '';
  return [datePart, timePart].filter(Boolean).join(' · ');
}

export function getExamLifecycleStatus(
  exam: Pick<Exam, 'status' | 'scheduledDate' | 'scheduledStartTime'>,
  now: Date = new Date(),
): ExamLifecycleStatus {
  if (exam.status === 'draft') return 'draft';
  if (exam.status === 'closed') return 'completed';
  if (isExamBeforeStartTime(exam, now)) return 'scheduled';
  return 'ongoing';
}

export const EXAM_LIFECYCLE_META: Record<
  ExamLifecycleStatus,
  {
    label: string;
    description: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  draft: {
    label: 'Draf',
    description:
      'Paket ujian belum dipublikasikan ke peserta. Seluruh pengaturan paket dan soal masih dapat diubah.',
    badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200',
    dotClass: 'bg-amber-500',
  },
  scheduled: {
    label: 'Terjadwal',
    description:
      'Paket ujian sudah dipublikasikan dan menunggu waktu mulai sesuai jadwal.',
    badgeClass: 'bg-sky-50 text-sky-800 border border-sky-200',
    dotClass: 'bg-sky-500',
  },
  ongoing: {
    label: 'Sedang Berlangsung',
    description:
      'Sesi ujian sedang aktif dan dapat dikerjakan oleh peserta sesuai kelas.',
    badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  completed: {
    label: 'Selesai',
    description:
      'Sesi ujian telah ditutup dan diarsipkan dalam mode hanya lihat.',
    badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
    dotClass: 'bg-slate-500',
  },
};

export interface ExamEditPolicy {
  lifecycle: ExamLifecycleStatus;
  isOwner: boolean;
  hasClassAccess: boolean;
  canEditMetadata: boolean;
  canEditStructure: boolean;
  canEditQuestions: boolean;
  canRegenerateToken: boolean;
  canPublish: boolean;
  canRevertToDraft: boolean;
  canClose: boolean;
  lockReason: string | null;
}

export interface ExamDeletePolicy {
  lifecycle: ExamLifecycleStatus;
  canDelete: boolean;
  lockReason: string | null;
}

export function getExamEditPolicy(
  exam?: Pick<
    Exam,
    'createdBy' | 'targetClasses' | 'status' | 'scheduledDate' | 'scheduledStartTime'
  > | null,
  user?: Pick<UserAccount, 'id' | 'role' | 'assignedClasses'> | null,
  attemptCount: number = 0,
  globalConfig?: Pick<GlobalSecurityConfig, 'managedClasses'> | null,
  now: Date = new Date(),
): ExamEditPolicy {
  const lifecycle: ExamLifecycleStatus = exam
    ? getExamLifecycleStatus(exam, now)
    : 'draft';

  if (!exam || !user) {
    return {
      lifecycle,
      isOwner: false,
      hasClassAccess: false,
      canEditMetadata: false,
      canEditStructure: false,
      canEditQuestions: false,
      canRegenerateToken: false,
      canPublish: false,
      canRevertToDraft: false,
      canClose: false,
      lockReason: 'Sesi pengguna atau paket ujian tidak valid.',
    };
  }

  const isAdmin = user.role === 'admin';
  const isOwner = exam.createdBy === user.id;
  if (!isAdmin && (!isOwner || user.role !== 'guru')) {
    return {
      lifecycle,
      isOwner: false,
      hasClassAccess: false,
      canEditMetadata: false,
      canEditStructure: false,
      canEditQuestions: false,
      canRegenerateToken: false,
      canPublish: false,
      canRevertToDraft: false,
      canClose: false,
      lockReason: 'Anda hanya dapat mengubah paket ujian milik sendiri.',
    };
  }

  const hasClassAccess = isExamManageableByUser(exam, user, globalConfig);
  if (!hasClassAccess) {
    return {
      lifecycle,
      isOwner,
      hasClassAccess: false,
      canEditMetadata: false,
      canEditStructure: false,
      canEditQuestions: false,
      canRegenerateToken: false,
      canPublish: false,
      canRevertToDraft: false,
      canClose: false,
      lockReason: 'Kelas peserta paket ini berada di luar penugasan Admin Anda saat ini.',
    };
  }

  if (lifecycle === 'completed') {
    return {
      lifecycle,
      isOwner,
      hasClassAccess: true,
      canEditMetadata: false,
      canEditStructure: false,
      canEditQuestions: false,
      canRegenerateToken: false,
      canPublish: false,
      canRevertToDraft: false,
      canClose: false,
      lockReason:
        'Paket ujian berstatus Selesai bersifat arsip dan tidak dapat diubah lagi.',
    };
  }

  if (lifecycle === 'ongoing') {
    return {
      lifecycle,
      isOwner,
      hasClassAccess: true,
      canEditMetadata: true,
      canEditStructure: false,
      canEditQuestions: false,
      canRegenerateToken: true,
      canPublish: false,
      canRevertToDraft: attemptCount === 0,
      canClose: true,
      lockReason:
        attemptCount > 0
          ? 'Ujian sedang berlangsung dan sudah diikuti peserta. Kelas, jadwal, durasi, dan soal dikunci; Anda masih dapat memperbarui judul, mengganti token, atau menutup ujian.'
          : 'Ujian sedang berlangsung. Ubah status ke Draf terlebih dahulu jika ingin mengubah kelas, jadwal, durasi, atau soal.',
    };
  }

  if (lifecycle === 'scheduled') {
    const used = attemptCount > 0;
    return {
      lifecycle,
      isOwner,
      hasClassAccess: true,
      canEditMetadata: true,
      canEditStructure: !used,
      canEditQuestions: !used,
      canRegenerateToken: true,
      canPublish: false,
      canRevertToDraft: !used,
      canClose: true,
      lockReason: used
        ? 'Paket ujian sudah diikuti peserta sehingga struktur paket dan soal dikunci.'
        : null,
    };
  }

  // lifecycle === 'draft'
  const used = attemptCount > 0;
  return {
    lifecycle,
    isOwner,
    hasClassAccess: true,
    canEditMetadata: true,
    canEditStructure: !used,
    canEditQuestions: !used,
    canRegenerateToken: true,
    canPublish: true,
    canRevertToDraft: false,
    canClose: false,
    lockReason: used
      ? 'Paket ujian memiliki riwayat peserta sehingga struktur paket dan soal dikunci.'
      : null,
  };
}

export function getExamDeletePolicy(
  exam?: Pick<
    Exam,
    'createdBy' | 'targetClasses' | 'status' | 'scheduledDate' | 'scheduledStartTime'
  > | null,
  user?: Pick<UserAccount, 'id' | 'role' | 'assignedClasses'> | null,
  attemptCount: number = 0,
  globalConfig?: Pick<GlobalSecurityConfig, 'managedClasses'> | null,
  now: Date = new Date(),
): ExamDeletePolicy {
  const lifecycle: ExamLifecycleStatus = exam
    ? getExamLifecycleStatus(exam, now)
    : 'draft';

  if (!exam || !user) {
    return {
      lifecycle,
      canDelete: false,
      lockReason: 'Paket ujian atau sesi pengguna tidak valid.',
    };
  }

  if (user.role !== 'admin') {
    if (user.role !== 'guru' || exam.createdBy !== user.id) {
      return {
        lifecycle,
        canDelete: false,
        lockReason: 'Anda hanya dapat menghapus paket ujian milik sendiri.',
      };
    }
    if (!isExamManageableByUser(exam, user, globalConfig)) {
      return {
        lifecycle,
        canDelete: false,
        lockReason: 'Kelas peserta paket ini berada di luar penugasan Admin Anda saat ini.',
      };
    }
  }

  if (attemptCount > 0) {
    return {
      lifecycle,
      canDelete: false,
      lockReason: `Paket tidak dapat dihapus karena sudah diikuti oleh ${attemptCount} peserta.`,
    };
  }

  if (lifecycle === 'ongoing') {
    return {
      lifecycle,
      canDelete: false,
      lockReason:
        'Ujian sedang berlangsung. Tutup ujian atau kembalikan ke Draf terlebih dahulu sebelum menghapus.',
    };
  }

  return {
    lifecycle,
    canDelete: true,
    lockReason: null,
  };
}

export function normalizeSubjectName(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

export function normalizeAdditionalSubjects(
  raw: unknown,
  primarySubject?: string,
): string[] {
  if (!Array.isArray(raw)) return [];
  const primaryKey = normalizeSubjectName(primarySubject).toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const clean = normalizeSubjectName(item);
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if ((primaryKey && key === primaryKey) || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 10) break;
  }
  return result;
}

export function getTeacherSubjects(
  user?: Pick<UserAccount, 'departmentOrClass' | 'additionalSubjects'> | null,
  extraSubject?: string,
): {
  primarySubject: string;
  additionalSubjects: string[];
  allSubjects: string[];
} {
  const primarySubject = normalizeSubjectName(user?.departmentOrClass) || 'Umum';
  const additionalSubjects = normalizeAdditionalSubjects(
    user?.additionalSubjects ?? [],
    primarySubject,
  );
  const allSubjects = [primarySubject, ...additionalSubjects];
  const cleanExtra = normalizeSubjectName(extraSubject);
  if (
    cleanExtra &&
    !allSubjects.some((s) => s.toLowerCase() === cleanExtra.toLowerCase())
  ) {
    allSubjects.push(cleanExtra);
  }
  return { primarySubject, additionalSubjects, allSubjects };
}
