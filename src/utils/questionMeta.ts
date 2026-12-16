import type { Exam, Question, QuestionType } from '../types';

export function getQuestionTypeLabel(type: QuestionType): string {
  switch (type) {
    case 'multiple-choice':
      return 'PG';
    case 'complex-multiple-choice':
      return 'PG Kompleks';
    case 'essay':
      return 'Esai';
    case 'true-false':
      return 'Benar / Salah';
    default:
      return 'PG';
  }
}

export function getQuestionTypeBadgeClass(type: QuestionType): string {
  switch (type) {
    case 'multiple-choice':
      return 'bg-sky-50 text-sky-700 border border-sky-200';
    case 'complex-multiple-choice':
      return 'bg-amber-50 text-amber-800 border border-amber-200';
    case 'essay':
      return 'bg-slate-100 text-slate-700 border border-slate-200';
    case 'true-false':
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
    default:
      return 'bg-slate-100 text-slate-700 border border-slate-200';
  }
}

export function getQuestionStatusBadgeClass(active: boolean): string {
  return active
    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
    : 'bg-slate-100 text-slate-600 border border-slate-200';
}

export function getDefaultQuestionCode(index: number, subject?: string): string {
  const prefixRaw = (subject || 'SL')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 3);
  const prefix = prefixRaw.length >= 2 ? prefixRaw : 'SL';
  return `${prefix}-${String(index + 1).padStart(3, '0')}`;
}

export function getExamQuestionCount(
  exam?: Pick<Exam, 'questions' | 'questionCount'> | null,
): number {
  if (!exam) return 0;
  if (exam.questions && exam.questions.length > 0) return exam.questions.length;
  return typeof exam.questionCount === 'number' ? exam.questionCount : exam.questions?.length ?? 0;
}

export function getExamTotalPoints(
  exam?: Pick<Exam, 'questions' | 'totalPoints'> | null,
): number {
  if (!exam) return 0;
  if (exam.questions && exam.questions.length > 0) {
    return exam.questions.reduce((acc, q) => acc + q.points, 0);
  }
  return typeof exam.totalPoints === 'number' ? exam.totalPoints : 0;
}

export function getEffectiveQuestionCode(
  q: Pick<Question, 'code' | 'subject'>,
  index: number,
  examSubject?: string,
): string {
  const trimmed = q.code?.trim();
  if (trimmed) return trimmed;
  return getDefaultQuestionCode(index, q.subject || examSubject);
}

export function getEffectiveQuestionSubject(
  q: Pick<Question, 'subject'>,
  exam?: Pick<Exam, 'subject'>,
): string {
  const trimmed = q.subject?.trim();
  if (trimmed) return trimmed;
  return exam?.subject?.trim() || '-';
}

export function getEffectiveQuestionClass(
  q: Pick<Question, 'classLevel'>,
  exam?: Pick<Exam, 'targetClasses'>,
): string {
  const trimmed = q.classLevel?.trim();
  if (trimmed) return trimmed;
  if (exam?.targetClasses?.length) {
    return exam.targetClasses.join(', ');
  }
  return '-';
}

export function getEffectiveQuestionTopic(q: Pick<Question, 'topic'>): string {
  return q.topic?.trim() || '-';
}

export function isQuestionActive(q: Pick<Question, 'active'>): boolean {
  return q.active !== false;
}

export function parseComplexAnswers(raw?: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item)).filter(Boolean);
      }
    } catch {
      // fall through to delimiter split
    }
  }
  if (trimmed.includes('||')) {
    return trimmed
      .split('||')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [trimmed];
}

export function serializeComplexAnswers(answers: string[]): string {
  const unique = Array.from(new Set(answers.map((a) => a.trim()).filter(Boolean)));
  unique.sort((a, b) => a.localeCompare(b));
  return JSON.stringify(unique);
}

export function isQuestionAnswered(
  q: Pick<Question, 'type'>,
  userAnswer?: string | null,
): boolean {
  if (typeof userAnswer !== 'string') return false;
  if (q.type === 'complex-multiple-choice') {
    return parseComplexAnswers(userAnswer).length > 0;
  }
  return userAnswer.trim().length > 0;
}

export function isQuestionAnswerCorrect(
  q: Pick<Question, 'type' | 'correctAnswer'>,
  userAnswer?: string | null,
): boolean {
  if (!userAnswer) return false;
  if (q.type === 'complex-multiple-choice') {
    const expected = parseComplexAnswers(q.correctAnswer);
    const actual = parseComplexAnswers(userAnswer);
    if (expected.length === 0 || expected.length !== actual.length) return false;
    return expected.every((val, i) => val === actual[i]);
  }
  if (q.type === 'essay') {
    const expected = q.correctAnswer.trim().toLowerCase();
    const actual = userAnswer.trim().toLowerCase();
    if (!expected) return false;
    return actual === expected;
  }
  return userAnswer === q.correctAnswer;
}

export function formatCorrectAnswerLabel(q: Question): string {
  if (q.type === 'complex-multiple-choice') {
    const selected = parseComplexAnswers(q.correctAnswer);
    if (selected.length === 0) return '-';
    const letters = selected.map((val) => {
      const idx = q.options.findIndex((o) => o === val);
      return idx >= 0 ? String.fromCharCode(65 + idx) : val;
    });
    return letters.join(', ');
  }
  if (q.type === 'multiple-choice') {
    const idx = q.options.findIndex((o) => o === q.correctAnswer);
    if (idx >= 0) return `${String.fromCharCode(65 + idx)}. ${q.correctAnswer}`;
    return q.correctAnswer || '-';
  }
  if (q.type === 'essay') {
    return q.correctAnswer?.trim() || 'Jawaban Uraian';
  }
  return q.correctAnswer || '-';
}
