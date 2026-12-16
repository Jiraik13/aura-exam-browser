import type { ExamAttempt, Question } from '../types';
import { isQuestionAnswerCorrect, parseComplexAnswers } from './questionMeta';

export type DifficultyCategory = 'easy' | 'medium' | 'hard' | 'unrated';
export type DiscriminationCategory =
  | 'very_good'
  | 'good'
  | 'fair'
  | 'poor'
  | 'negative'
  | 'insufficient';

export type DistractorOptionStatus =
  | 'key'
  | 'effective'
  | 'low'
  | 'unused'
  | 'misleading';

export type DistractorQualityCategory =
  | 'effective'
  | 'needs_revision'
  | 'ineffective'
  | 'not_applicable'
  | 'unrated';

export interface OptionDistractorStat {
  optionIndex: number;
  optionLetter: string;
  optionText: string;
  isCorrect: boolean;
  selectedCount: number;
  selectedPct: number;
  upperCount: number;
  lowerCount: number;
  upperPct: number;
  lowerPct: number;
  status: DistractorOptionStatus;
  statusLabel: string;
}

export interface QuestionQualityStat {
  question: Question;
  orderNumber: number;
  totalSubmissions: number;
  correctCount: number;
  correctPercentage: number;
  /** Classical difficulty index P (0..1) */
  difficultyIndex: number;
  difficultyCategory: DifficultyCategory;
  difficultyLabel: string;
  /** Classical upper-lower discrimination index D (-1..1), null if insufficient submissions */
  discriminationIndex: number | null;
  discriminationCategory: DiscriminationCategory;
  discriminationLabel: string;
  /** Distractor analysis for option-based questions */
  distractorCategory: DistractorQualityCategory;
  distractorLabel: string;
  effectiveDistractorCount: number;
  totalDistractorCount: number;
  distractorEffectivenessPct: number | null;
  optionStats: OptionDistractorStat[];
  needsRevision: boolean;
}

export interface ClassItemVisualStat {
  className: string;
  submittedCount: number;
  avgAccuracyPct: number;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  goodDiscriminationCount: number;
  effectiveDistractorCount: number;
}

function getSelectedOptionIndices(question: Question, rawAnswer?: string | null): number[] {
  if (!rawAnswer) return [];
  const trimmed = rawAnswer.trim();
  if (!trimmed) return [];

  if (question.type === 'complex-multiple-choice') {
    const selectedValues = parseComplexAnswers(trimmed);
    const indices: number[] = [];
    for (const val of selectedValues) {
      const idx = question.options.findIndex((opt) => opt === val);
      if (idx >= 0) indices.push(idx);
    }
    return indices;
  }

  if (question.type === 'multiple-choice' || question.type === 'true-false') {
    const idx = question.options.findIndex((opt) => opt === trimmed);
    if (idx >= 0) return [idx];
  }

  return [];
}

function getCorrectOptionIndices(question: Question): Set<number> {
  const result = new Set<number>();
  if (question.type === 'complex-multiple-choice') {
    const expected = parseComplexAnswers(question.correctAnswer);
    for (const val of expected) {
      const idx = question.options.findIndex((opt) => opt === val);
      if (idx >= 0) result.add(idx);
    }
  } else if (question.type === 'multiple-choice' || question.type === 'true-false') {
    const idx = question.options.findIndex((opt) => opt === question.correctAnswer);
    if (idx >= 0) result.add(idx);
  }
  return result;
}

export function classifyDifficulty(
  difficultyIndex: number,
  totalSubmissions: number,
): { category: DifficultyCategory; label: string } {
  if (totalSubmissions === 0) {
    return { category: 'unrated', label: 'Belum Ada Data' };
  }
  if (difficultyIndex > 0.7) {
    return { category: 'easy', label: 'Mudah' };
  }
  if (difficultyIndex >= 0.3) {
    return { category: 'medium', label: 'Sedang' };
  }
  return { category: 'hard', label: 'Sukar' };
}

export function classifyDiscrimination(
  d: number | null,
): { category: DiscriminationCategory; label: string } {
  if (d === null) {
    return { category: 'insufficient', label: 'Belum Cukup Data' };
  }
  if (d >= 0.4) {
    return { category: 'very_good', label: 'Sangat Baik' };
  }
  if (d >= 0.3) {
    return { category: 'good', label: 'Baik' };
  }
  if (d >= 0.2) {
    return { category: 'fair', label: 'Cukup' };
  }
  if (d >= 0) {
    return { category: 'poor', label: 'Jelek' };
  }
  return { category: 'negative', label: 'Negatif' };
}

/**
 * Computes classical item quality metrics:
 * - Correct answer percentage
 * - Difficulty index (P)
 * - Upper/lower 27% discrimination index (D)
 * - Distractor effectiveness per option & overall item
 */
export function computeQuestionQualityStats(
  questions: Question[],
  submittedAttempts: ExamAttempt[],
): QuestionQualityStat[] {
  const totalSubmissions = submittedAttempts.length;

  // Sort submitted attempts descending by total score for upper/lower discrimination split
  const sortedAttempts =
    totalSubmissions >= 2
      ? submittedAttempts.slice().sort((a, b) => {
          if (b.percentage !== a.percentage) return b.percentage - a.percentage;
          return b.score - a.score;
        })
      : submittedAttempts;

  const groupSize =
    totalSubmissions >= 10
      ? Math.max(2, Math.round(totalSubmissions * 0.27))
      : totalSubmissions >= 2
        ? Math.max(1, Math.floor(totalSubmissions / 2))
        : 0;

  const upperGroup = groupSize > 0 ? sortedAttempts.slice(0, groupSize) : [];
  const lowerGroup =
    groupSize > 0 ? sortedAttempts.slice(totalSubmissions - groupSize) : [];

  const upperIds = new Set(upperGroup.map((a) => a.id));
  const lowerIds = new Set(lowerGroup.map((a) => a.id));

  return questions.map((question, qIndex) => {
    let correctCount = 0;
    let upperCorrect = 0;
    let lowerCorrect = 0;

    const hasSelectableOptions =
      question.type !== 'essay' && Array.isArray(question.options) && question.options.length > 0;

    const optionTotalCounts = hasSelectableOptions
      ? new Array<number>(question.options.length).fill(0)
      : [];
    const optionUpperCounts = hasSelectableOptions
      ? new Array<number>(question.options.length).fill(0)
      : [];
    const optionLowerCounts = hasSelectableOptions
      ? new Array<number>(question.options.length).fill(0)
      : [];

    for (const att of sortedAttempts) {
      const rawAns = att.answers[question.id];
      const isUpper = upperIds.has(att.id);
      const isLower = lowerIds.has(att.id);

      if (isQuestionAnswerCorrect(question, rawAns)) {
        correctCount += 1;
        if (isUpper) upperCorrect += 1;
        if (isLower) lowerCorrect += 1;
      }

      if (hasSelectableOptions) {
        const pickedIndices = getSelectedOptionIndices(question, rawAns);
        for (const optIdx of pickedIndices) {
          optionTotalCounts[optIdx] += 1;
          if (isUpper) optionUpperCounts[optIdx] += 1;
          if (isLower) optionLowerCounts[optIdx] += 1;
        }
      }
    }

    const difficultyIndex =
      totalSubmissions > 0 ? Number((correctCount / totalSubmissions).toFixed(2)) : 0;
    const correctPercentage =
      totalSubmissions > 0 ? Math.round((correctCount / totalSubmissions) * 100) : 0;
    const difficulty = classifyDifficulty(difficultyIndex, totalSubmissions);

    const discriminationIndex =
      groupSize > 0
        ? Number(((upperCorrect - lowerCorrect) / groupSize).toFixed(2))
        : null;
    const discrimination = classifyDiscrimination(discriminationIndex);

    // Distractor analysis
    if (!hasSelectableOptions) {
      return {
        question,
        orderNumber: qIndex + 1,
        totalSubmissions,
        correctCount,
        correctPercentage,
        difficultyIndex,
        difficultyCategory: difficulty.category,
        difficultyLabel: difficulty.label,
        discriminationIndex,
        discriminationCategory: discrimination.category,
        discriminationLabel: discrimination.label,
        distractorCategory: 'not_applicable',
        distractorLabel: question.type === 'essay' ? 'Soal Esai' : 'Tanpa Opsi',
        effectiveDistractorCount: 0,
        totalDistractorCount: 0,
        distractorEffectivenessPct: null,
        optionStats: [],
        needsRevision:
          totalSubmissions > 0 &&
          (discrimination.category === 'poor' || discrimination.category === 'negative'),
      };
    }

    const correctOptionIndices = getCorrectOptionIndices(question);
    let totalDistractorCount = 0;
    let effectiveDistractorCount = 0;

    const optionStats: OptionDistractorStat[] = question.options.map((optText, optIdx) => {
      const isCorrect = correctOptionIndices.has(optIdx);
      const selectedCount = optionTotalCounts[optIdx] ?? 0;
      const selectedPct =
        totalSubmissions > 0 ? Math.round((selectedCount / totalSubmissions) * 100) : 0;
      const upperCount = optionUpperCounts[optIdx] ?? 0;
      const lowerCount = optionLowerCounts[optIdx] ?? 0;
      const upperPct = groupSize > 0 ? Math.round((upperCount / groupSize) * 100) : 0;
      const lowerPct = groupSize > 0 ? Math.round((lowerCount / groupSize) * 100) : 0;

      let status: DistractorOptionStatus;
      let statusLabel: string;

      if (isCorrect) {
        status = 'key';
        statusLabel = 'Kunci Jawaban';
      } else {
        totalDistractorCount += 1;
        if (totalSubmissions === 0) {
          status = 'unused';
          statusLabel = 'Belum Ada Data';
        } else if (selectedCount === 0) {
          status = 'unused';
          statusLabel = 'Tidak Dipilih (0%)';
        } else if (groupSize > 0 && upperCount > lowerCount && selectedPct >= 5) {
          status = 'misleading';
          statusLabel = 'Dominan Kelompok Atas';
        } else if (selectedPct >= 5) {
          status = 'effective';
          statusLabel = 'Pengecoh Efektif';
          effectiveDistractorCount += 1;
        } else {
          status = 'low';
          statusLabel = 'Kurang Dipilih (<5%)';
        }
      }

      return {
        optionIndex: optIdx,
        optionLetter: String.fromCharCode(65 + optIdx),
        optionText: optText,
        isCorrect,
        selectedCount,
        selectedPct,
        upperCount,
        lowerCount,
        upperPct,
        lowerPct,
        status,
        statusLabel,
      };
    });

    const distractorEffectivenessPct =
      totalSubmissions > 0 && totalDistractorCount > 0
        ? Math.round((effectiveDistractorCount / totalDistractorCount) * 100)
        : null;

    let distractorCategory: DistractorQualityCategory;
    let distractorLabel: string;

    if (totalSubmissions === 0) {
      distractorCategory = 'unrated';
      distractorLabel = 'Belum Ada Data';
    } else if (totalDistractorCount === 0) {
      distractorCategory = 'not_applicable';
      distractorLabel = 'Tanpa Pengecoh';
    } else if ((distractorEffectivenessPct ?? 0) >= 75) {
      distractorCategory = 'effective';
      distractorLabel = `Efektif (${effectiveDistractorCount}/${totalDistractorCount})`;
    } else if (effectiveDistractorCount > 0) {
      distractorCategory = 'needs_revision';
      distractorLabel = `Sebagian (${effectiveDistractorCount}/${totalDistractorCount})`;
    } else {
      distractorCategory = 'ineffective';
      distractorLabel = `Lemah (0/${totalDistractorCount})`;
    }

    const poorDiscrimination =
      discrimination.category === 'poor' || discrimination.category === 'negative';
    const weakDistractors =
      totalSubmissions > 0 &&
      totalDistractorCount > 0 &&
      correctPercentage < 100 &&
      distractorCategory === 'ineffective';

    return {
      question,
      orderNumber: qIndex + 1,
      totalSubmissions,
      correctCount,
      correctPercentage,
      difficultyIndex,
      difficultyCategory: difficulty.category,
      difficultyLabel: difficulty.label,
      discriminationIndex,
      discriminationCategory: discrimination.category,
      discriminationLabel: discrimination.label,
      distractorCategory,
      distractorLabel,
      effectiveDistractorCount,
      totalDistractorCount,
      distractorEffectivenessPct,
      optionStats,
      needsRevision: poorDiscrimination || weakDistractors,
    };
  });
}

/**
 * Computes per-class item quality comparison metrics for visual charts
 * (distinct from score recap tables).
 */
export function computeClassItemVisualStats(
  questions: Question[],
  allSubmittedAttempts: ExamAttempt[],
  targetClasses: string[],
): ClassItemVisualStat[] {
  if (questions.length === 0) return [];

  const classMap = new Map<string, ExamAttempt[]>();
  for (const cls of targetClasses) {
    const trimmed = cls.trim();
    if (trimmed && !classMap.has(trimmed)) {
      classMap.set(trimmed, []);
    }
  }
  for (const att of allSubmittedAttempts) {
    const cls = att.studentClass.trim() || 'Umum';
    const bucket = classMap.get(cls);
    if (bucket) bucket.push(att);
    else classMap.set(cls, [att]);
  }

  const classNames = Array.from(classMap.keys()).sort((a, b) => a.localeCompare(b, 'id'));

  return classNames.map((className) => {
    const classAttempts = classMap.get(className) ?? [];
    if (classAttempts.length === 0) {
      return {
        className,
        submittedCount: 0,
        avgAccuracyPct: 0,
        easyCount: 0,
        mediumCount: 0,
        hardCount: 0,
        goodDiscriminationCount: 0,
        effectiveDistractorCount: 0,
      };
    }

    const stats = computeQuestionQualityStats(questions, classAttempts);
    const avgAccuracyPct = Math.round(
      stats.reduce((sum, s) => sum + s.correctPercentage, 0) / stats.length,
    );
    const easyCount = stats.filter((s) => s.difficultyCategory === 'easy').length;
    const mediumCount = stats.filter((s) => s.difficultyCategory === 'medium').length;
    const hardCount = stats.filter((s) => s.difficultyCategory === 'hard').length;
    const goodDiscriminationCount = stats.filter(
      (s) =>
        s.discriminationCategory === 'very_good' || s.discriminationCategory === 'good',
    ).length;
    const effectiveDistractorCount = stats.filter(
      (s) => s.distractorCategory === 'effective',
    ).length;

    return {
      className,
      submittedCount: classAttempts.length,
      avgAccuracyPct,
      easyCount,
      mediumCount,
      hardCount,
      goodDiscriminationCount,
      effectiveDistractorCount,
    };
  });
}
