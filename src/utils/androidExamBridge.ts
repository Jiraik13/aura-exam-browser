export interface ExamDraftSnapshot {
  attemptId: string;
  studentId: string;
  examId: string;
  answers: Record<string, string>;
  flaggedQuestions: string[];
  elapsedSeconds: number;
  savedAt: string;
  dirty: boolean;
}

export interface AndroidBridgeWindow extends Window {
  Android?: {
    onExamEvent?: (jsonPayload: string) => void;
  };
  ExamBrowser?: {
    onExamEvent?: (jsonPayload: string) => void;
  };
}

export function isAndroidWebViewEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const win = window as AndroidBridgeWindow;
  if (win.Android || win.ExamBrowser) return true;
  if (/; wv\)/i.test(ua) || /ExamBrowser/i.test(ua)) return true;
  if (/Android/i.test(ua) && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(display-mode: standalone)').matches) return true;
    } catch {
      // ignore matchMedia errors
    }
  }
  return false;
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function notifyAndroidExamBridge(
  event: 'exam_started' | 'exam_locked' | 'exam_submitted' | 'exam_exited',
  payload: Record<string, unknown>,
): void {
  if (typeof window === 'undefined') return;
  const envelope = {
    event,
    timestamp: new Date().toISOString(),
    ...payload,
  };
  try {
    window.dispatchEvent(new CustomEvent('aura:exam_lifecycle', { detail: envelope }));
  } catch {
    // ignore CustomEvent errors
  }
  const serialized = JSON.stringify(envelope);
  const win = window as AndroidBridgeWindow;
  try {
    win.Android?.onExamEvent?.(serialized);
  } catch {
    // ignore native bridge callback errors
  }
  try {
    win.ExamBrowser?.onExamEvent?.(serialized);
  } catch {
    // ignore native bridge callback errors
  }
}

function getDraftStorageKey(attemptId: string): string {
  return `aura_exam_draft_${attemptId}`;
}

export function saveAttemptDraft(draft: ExamDraftSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getDraftStorageKey(draft.attemptId), JSON.stringify(draft));
  } catch {
    // ignore quota errors in restricted storage
  }
}

export function loadAttemptDraft(attemptId: string, studentId: string): ExamDraftSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(attemptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExamDraftSnapshot>;
    if (
      parsed.attemptId !== attemptId ||
      parsed.studentId !== studentId ||
      !parsed.answers ||
      typeof parsed.answers !== 'object'
    ) {
      return null;
    }
    return {
      attemptId,
      studentId,
      examId: String(parsed.examId || ''),
      answers: parsed.answers,
      flaggedQuestions: Array.isArray(parsed.flaggedQuestions)
        ? parsed.flaggedQuestions.map(String)
        : [],
      elapsedSeconds: Math.max(0, Number(parsed.elapsedSeconds) || 0),
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      dirty: Boolean(parsed.dirty),
    };
  } catch {
    return null;
  }
}

export function markAttemptDraftSynced(attemptId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getDraftStorageKey(attemptId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as ExamDraftSnapshot;
    window.localStorage.setItem(key, JSON.stringify({ ...parsed, dirty: false }));
  } catch {
    // ignore
  }
}

export function clearAttemptDraft(attemptId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getDraftStorageKey(attemptId));
  } catch {
    // ignore
  }
}
