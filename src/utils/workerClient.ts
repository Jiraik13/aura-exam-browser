import type { PlatformState } from '../store/useExamStore';
import type { ExamAttempt, Question, UserAccount } from '../types';
import type { BackupArchive } from './backupData';
import type { ClassItemVisualStat, QuestionQualityStat } from './questionAnalysis';
import type { ProcessedQuestionImage } from './questionImage';
import type { EditableImportRow, UserImportMode, ValidatedImportRow } from './userImport';

let workerInstance: Worker | null = null;
let workerDisabled = false;
let nextRequestId = 1;

const pendingMap = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (reason?: unknown) => void }
>();

function getComputeWorker(): Worker | null {
  if (workerDisabled || typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/computeWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
        const { id, ok, result, error } = event.data;
        const pending = pendingMap.get(id);
        if (!pending) return;
        pendingMap.delete(id);
        if (ok) pending.resolve(result);
        else pending.reject(new Error(error || 'Worker error'));
      };
      workerInstance.onerror = () => {
        workerDisabled = true;
        for (const pending of pendingMap.values()) {
          pending.reject(new Error('WORKER_UNAVAILABLE'));
        }
        pendingMap.clear();
        workerInstance?.terminate();
        workerInstance = null;
      };
    } catch {
      workerDisabled = true;
      return null;
    }
  }
  return workerInstance;
}

export function runInComputeWorker<T>(type: string, payload: unknown): Promise<T> {
  const worker = getComputeWorker();
  if (!worker) {
    return Promise.reject(new Error('WORKER_UNAVAILABLE'));
  }
  return new Promise<T>((resolve, reject) => {
    const id = nextRequestId++;
    pendingMap.set(id, {
      resolve: resolve as (val: unknown) => void,
      reject,
    });
    try {
      worker.postMessage({ id, type, payload });
    } catch (err) {
      pendingMap.delete(id);
      reject(err);
    }
  });
}

export function canProcessImageInWorker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function' &&
    !workerDisabled
  );
}

export async function processImageViaWorker(
  file: File,
  target: 'question' | 'option' | 'avatar',
): Promise<ProcessedQuestionImage> {
  return runInComputeWorker<ProcessedQuestionImage>('PROCESS_IMAGE', { file, target });
}

export async function parseQuestionsTextAsync(rawText: string): Promise<Omit<Question, 'id'>[]> {
  try {
    if (rawText.length > 600) {
      return await runInComputeWorker<Omit<Question, 'id'>[]>('PARSE_QUESTIONS', { rawText });
    }
  } catch {
    // Fallback to main thread below
  }
  const { parseQuestionsFromText } = await import('./questionText');
  return parseQuestionsFromText(rawText);
}

export async function serializeQuestionsTextAsync(questions: Question[]): Promise<string> {
  try {
    if (questions.length > 25) {
      return await runInComputeWorker<string>('SERIALIZE_QUESTIONS', { questions });
    }
  } catch {
    // Fallback below
  }
  const { serializeQuestionsToText } = await import('./questionText');
  return serializeQuestionsToText(questions);
}

export async function parseAndValidateUsersAsync(
  rawText: string,
  mode: UserImportMode,
  existingUsers: UserAccount[],
): Promise<{
  rows: EditableImportRow[];
  validated: ValidatedImportRow[];
  error?: string;
}> {
  // HTML tables pasted from Excel need DOMParser on main thread; plain TSV/CSV runs in Web Worker
  const hasHtmlTable = /<table[\s>]/i.test(rawText);
  if (!hasHtmlTable && rawText.length > 500) {
    try {
      return await runInComputeWorker('PARSE_VALIDATE_USERS', { rawText, mode, existingUsers });
    } catch {
      // Fallback below
    }
  }
  const { parseTableInputToEditableRows, validateUserImportRows } = await import('./userImport');
  const parsed = parseTableInputToEditableRows(rawText, mode);
  const validated =
    parsed.rows.length > 0 ? validateUserImportRows(parsed.rows, existingUsers) : [];
  return { rows: parsed.rows, validated, error: parsed.error };
}

export async function buildBackupJsonAsync(
  state: PlatformState,
  exportedBy: string,
  sourceMode: 'mysql' | 'local',
): Promise<{ archive: BackupArchive; jsonText: string }> {
  try {
    return await runInComputeWorker('BUILD_BACKUP_JSON', { state, exportedBy, sourceMode });
  } catch {
    const { buildClientBackupJson } = await import('./backupData');
    const archive = buildClientBackupJson(state, exportedBy, sourceMode);
    return { archive, jsonText: JSON.stringify(archive, null, 2) };
  }
}

export async function buildBackupSqlAsync(
  state: PlatformState,
  exportedBy: string,
): Promise<string> {
  try {
    return await runInComputeWorker<string>('BUILD_BACKUP_SQL', { state, exportedBy });
  } catch {
    const { buildClientBackupSql } = await import('./backupData');
    return buildClientBackupSql(state, exportedBy);
  }
}

export async function parseBackupJsonAsync(
  rawText: string,
): Promise<{ archive?: BackupArchive; error?: string }> {
  try {
    if (rawText.length > 20_000) {
      return await runInComputeWorker('PARSE_BACKUP_JSON', { rawText });
    }
  } catch {
    // Fallback below
  }
  const { parseBackupJsonFile } = await import('./backupData');
  return parseBackupJsonFile(rawText);
}

export async function analyzeQuestionQualityAsync(
  questions: Question[],
  scopedSubmittedAttempts: ExamAttempt[],
  allSubmittedAttempts: ExamAttempt[],
  targetClasses: string[],
): Promise<{
  questionStats: QuestionQualityStat[];
  classVisualStats: ClassItemVisualStat[];
}> {
  const workUnits =
    questions.length * Math.max(scopedSubmittedAttempts.length, allSubmittedAttempts.length);
  if (workUnits > 400) {
    try {
      return await runInComputeWorker('ANALYZE_QUESTION_QUALITY', {
        questions,
        scopedSubmittedAttempts,
        allSubmittedAttempts,
        targetClasses,
      });
    } catch {
      // Fallback below
    }
  }
  const { computeClassItemVisualStats, computeQuestionQualityStats } = await import(
    './questionAnalysis'
  );
  return {
    questionStats: computeQuestionQualityStats(questions, scopedSubmittedAttempts),
    classVisualStats: computeClassItemVisualStats(
      questions,
      allSubmittedAttempts,
      targetClasses,
    ),
  };
}
