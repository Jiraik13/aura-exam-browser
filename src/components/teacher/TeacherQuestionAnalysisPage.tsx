import React, { memo, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { Exam } from '../../types';
import type {
  ClassItemVisualStat,
  QuestionQualityStat,
} from '../../utils/questionAnalysis';
import {
  getExamQuestionCount,
  getQuestionTypeLabel,
  isQuestionActive,
} from '../../utils/questionMeta';
import { stripMarkupForPlainSnippet } from '../../utils/richQuestionContent';
import { RichInlineText } from '../RichQuestionContent';
import { LoadingIndicator } from '../ui/LoadingIndicator';
import { PaginationBar } from '../ui/PaginationBar';
import { ClassItemComparisonChart } from './ClassItemComparisonChart';

type QualityFilter = 'all' | 'easy' | 'medium' | 'hard' | 'needs_revision';

interface TeacherQuestionAnalysisPageProps {
  analyticsExam: Exam;
  activeClassFilter: string;
  submittedCount: number;
  questionStats: QuestionQualityStat[];
  classVisualStats: ClassItemVisualStat[];
  isLoadingQuestions: boolean;
  isAnalyzingQuality?: boolean;
  onSelectClassFilter?: (className: string) => void;
}

export const TeacherQuestionAnalysisPage = memo(function TeacherQuestionAnalysisPage({
  analyticsExam,
  activeClassFilter,
  submittedCount,
  questionStats,
  classVisualStats,
  isLoadingQuestions,
  isAnalyzingQuality = false,
  onSelectClassFilter,
}: TeacherQuestionAnalysisPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 200);
  const [qualityFilter, setQualityFilter] = useState<QualityFilter>('all');
  const [questionPage, setQuestionPage] = useState(1);
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<Record<string, boolean>>({});
  const QUESTION_PAGE_SIZE = 15;

  useEffect(() => {
    setQuestionPage(1);
  }, [analyticsExam.id, activeClassFilter, debouncedSearch, qualityFilter]);

  useEffect(() => {
    setExpandedQuestionIds({});
  }, [analyticsExam.id]);

  const summary = useMemo(() => {
    const totalItems =
      questionStats.length > 0 ? questionStats.length : getExamQuestionCount(analyticsExam);
    const ratedStats = questionStats.filter((item) => item.totalSubmissions > 0);
    if (ratedStats.length === 0) {
      return {
        totalItems,
        evaluatedCount: 0,
        avgCorrectPct: 0,
        avgDifficulty: 0,
        goodDiscriminationCount: 0,
        poorDiscriminationCount: 0,
        discriminationEligibleCount: 0,
        effectiveDistractorQuestions: 0,
        weakDistractorQuestions: 0,
        distractorEligibleCount: 0,
      };
    }

    const avgCorrectPct = Math.round(
      ratedStats.reduce((sum, item) => sum + item.correctPercentage, 0) / ratedStats.length,
    );
    const avgDifficulty = Number(
      (
        ratedStats.reduce((sum, item) => sum + item.difficultyIndex, 0) / ratedStats.length
      ).toFixed(2),
    );

    const discriminationEligible = ratedStats.filter(
      (item) => item.discriminationIndex !== null,
    );
    const goodDiscriminationCount = discriminationEligible.filter(
      (item) =>
        item.discriminationCategory === 'very_good' ||
        item.discriminationCategory === 'good',
    ).length;
    const poorDiscriminationCount = discriminationEligible.filter(
      (item) =>
        item.discriminationCategory === 'poor' ||
        item.discriminationCategory === 'negative',
    ).length;

    const distractorEligible = ratedStats.filter(
      (item) => item.totalDistractorCount > 0,
    );
    const effectiveDistractorQuestions = distractorEligible.filter(
      (item) => item.distractorCategory === 'effective',
    ).length;
    const weakDistractorQuestions = distractorEligible.filter(
      (item) => item.distractorCategory === 'ineffective',
    ).length;

    return {
      totalItems,
      evaluatedCount: ratedStats.length,
      avgCorrectPct,
      avgDifficulty,
      goodDiscriminationCount,
      poorDiscriminationCount,
      discriminationEligibleCount: discriminationEligible.length,
      effectiveDistractorQuestions,
      weakDistractorQuestions,
      distractorEligibleCount: distractorEligible.length,
    };
  }, [questionStats, analyticsExam]);

  const filteredStats = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return questionStats.filter((item) => {
      if (qualityFilter === 'easy' && item.difficultyCategory !== 'easy') return false;
      if (qualityFilter === 'medium' && item.difficultyCategory !== 'medium') return false;
      if (qualityFilter === 'hard' && item.difficultyCategory !== 'hard') return false;
      if (qualityFilter === 'needs_revision' && !item.needsRevision) return false;
      if (!q) return true;
      return (
        item.question.text.toLowerCase().includes(q) ||
        (item.question.code ?? '').toLowerCase().includes(q) ||
        (item.question.topic ?? '').toLowerCase().includes(q)
      );
    });
  }, [questionStats, debouncedSearch, qualityFilter]);

  const totalQ = filteredStats.length;
  const safeQPage = Math.min(questionPage, Math.max(1, Math.ceil(totalQ / QUESTION_PAGE_SIZE)));
  const startIdx = (safeQPage - 1) * QUESTION_PAGE_SIZE;
  const visibleStats = filteredStats.slice(startIdx, startIdx + QUESTION_PAGE_SIZE);

  const toggleExpand = (questionId: string) => {
    setExpandedQuestionIds((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

  const isBusy = (isLoadingQuestions || isAnalyzingQuality) && questionStats.length === 0;

  return (
    <div className="space-y-6">
      {/* Item Psychometric Quality KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-3 sm:gap-4 print:gap-2 print-avoid-break">
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Total Butir Soal</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {summary.totalItems}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums print:text-[10px] print:text-slate-700">
            {submittedCount} respons selesai
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Rata-Rata Kesukaran (P)</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-sky-700 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {summary.evaluatedCount > 0 ? summary.avgDifficulty.toFixed(2) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums print:text-[10px] print:text-slate-700">
            {summary.evaluatedCount > 0
              ? `${summary.avgCorrectPct}% rata-rata jawaban benar`
              : 'Belum ada jawaban selesai'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Daya Pembeda Layak (D ≥ 0.30)</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {summary.discriminationEligibleCount > 0 ? summary.goodDiscriminationCount : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums print:text-[10px] print:text-slate-700">
            {summary.discriminationEligibleCount > 0
              ? `${summary.poorDiscriminationCount} butir perlu revisi (D < 0.20)`
              : 'Minimal 2 peserta selesai'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Pengecoh Efektif</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {summary.distractorEligibleCount > 0
              ? `${summary.effectiveDistractorQuestions}/${summary.distractorEligibleCount}`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums print:text-[10px] print:text-slate-700">
            {summary.distractorEligibleCount > 0
              ? `${summary.weakDistractorQuestions} soal pengecoh lemah`
              : 'Khusus soal pilihan'}
          </p>
        </div>
      </div>

      {/* Dedicated Visual Inter-Class Comparison (Non-table, distinct from Rekap Nilai) */}
      <ClassItemComparisonChart
        classStats={classVisualStats}
        activeClassFilter={activeClassFilter}
        totalQuestions={summary.totalItems}
        onSelectClass={onSelectClassFilter}
      />

      {/* Per-Item Quality Evaluation List */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden print:rounded-none print:border-slate-400">
        <div className="p-4 sm:p-6 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-base font-bold text-slate-900">
                Evaluasi Kualitas Butir Soal
              </h3>
              {(isLoadingQuestions || isAnalyzingQuality) && (
                <LoadingIndicator
                  label={isLoadingQuestions ? 'Memuat butir soal...' : 'Menghitung psikometri...'}
                  size="xs"
                  tone="emerald"
                />
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {analyticsExam.title} ·{' '}
              {activeClassFilter === 'all' ? 'Semua Kelas' : `Kelas ${activeClassFilter}`} ·{' '}
              <span className="font-mono tabular-nums">{submittedCount}</span> jawaban selesai ·
              Tingkat kesukaran, daya pembeda (27% atas-bawah), &amp; efektivitas pengecoh
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3 print:hidden">
            <div className="relative w-full sm:w-60">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode, materi, teks soal..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs outline-none focus:border-emerald-600 transition-colors"
              />
            </div>

            <div
              role="group"
              aria-label="Filter kualitas butir soal"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 overflow-x-auto max-w-full"
            >
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'easy', label: 'Mudah' },
                  { id: 'medium', label: 'Sedang' },
                  { id: 'hard', label: 'Sukar' },
                  { id: 'needs_revision', label: 'Perlu Revisi' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setQualityFilter(opt.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                    qualityFilter === opt.id
                      ? 'bg-white text-slate-900 border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {isBusy ? (
            <div className="space-y-4 py-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="space-y-2.5 p-4 rounded-xl border border-slate-200/80">
                  <div className="skeleton-shimmer h-4 w-2/3 rounded-md" />
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="skeleton-shimmer h-12 rounded-lg" />
                    <div className="skeleton-shimmer h-12 rounded-lg" />
                    <div className="skeleton-shimmer h-12 rounded-lg" />
                    <div className="skeleton-shimmer h-12 rounded-lg" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleStats.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {questionStats.length === 0
                ? 'Belum ada butir soal pada paket ujian ini.'
                : 'Tidak ada butir soal yang cocok dengan filter kualitas atau pencarian saat ini.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {visibleStats.map((item) => {
                const q = item.question;
                const active = isQuestionActive(q);
                const isExpanded = Boolean(expandedQuestionIds[q.id]);

                const diffTone =
                  item.difficultyCategory === 'easy'
                    ? 'text-emerald-700'
                    : item.difficultyCategory === 'medium'
                      ? 'text-sky-700'
                      : item.difficultyCategory === 'hard'
                        ? 'text-red-700'
                        : 'text-slate-500';

                const discTone =
                  item.discriminationCategory === 'very_good' ||
                  item.discriminationCategory === 'good'
                    ? 'text-emerald-700'
                    : item.discriminationCategory === 'fair'
                      ? 'text-sky-700'
                      : item.discriminationCategory === 'poor' ||
                          item.discriminationCategory === 'negative'
                        ? 'text-red-700'
                        : 'text-slate-500';

                const distractorTone =
                  item.distractorCategory === 'effective'
                    ? 'text-emerald-700'
                    : item.distractorCategory === 'needs_revision'
                      ? 'text-amber-700'
                      : item.distractorCategory === 'ineffective'
                        ? 'text-red-700'
                        : 'text-slate-500';

                return (
                  <div key={q.id} className="py-5 first:pt-0 last:pb-0 space-y-3 print-avoid-break">
                    {/* Metadata & Question Prompt */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            Soal #{item.orderNumber}
                          </span>
                          {q.code && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{q.code}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{getQuestionTypeLabel(q.type)}</span>
                          {q.topic && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[240px]">{q.topic}</span>
                            </>
                          )}
                          {!active && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-400 font-semibold">Nonaktif</span>
                            </>
                          )}
                          {item.needsRevision && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-700 font-bold">Perlu Evaluasi</span>
                            </>
                          )}
                        </div>
                        <div className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-2">
                          <RichInlineText content={stripMarkupForPlainSnippet(q.text)} />
                        </div>
                      </div>

                      {item.optionStats.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleExpand(q.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 whitespace-nowrap shrink-0 self-start print:hidden"
                        >
                          <span>
                            {isExpanded
                              ? 'Tutup Pengecoh'
                              : `Analisis Pengecoh (${item.optionStats.length})`}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* 4-Metric Psychometric Summary Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                      {/* 1. Persentase Jawaban Benar */}
                      <div className="rounded-lg bg-slate-50/80 border border-slate-200/80 p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="font-semibold">Jawaban Benar</span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {item.totalSubmissions > 0
                              ? `${item.correctPercentage}% (${item.correctCount}/${item.totalSubmissions})`
                              : '—'}
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 ${
                              item.totalSubmissions === 0
                                ? 'bg-slate-300'
                                : item.correctPercentage >= 70
                                  ? 'bg-emerald-500'
                                  : item.correctPercentage >= 30
                                    ? 'bg-sky-600'
                                    : 'bg-red-500'
                            }`}
                            style={{ width: `${item.correctPercentage}%` }}
                          />
                        </div>
                      </div>

                      {/* 2. Tingkat Kesukaran */}
                      <div className="rounded-lg bg-slate-50/80 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-semibold text-slate-500">
                            Tingkat Kesukaran
                          </p>
                          <p className={`text-xs font-bold mt-0.5 ${diffTone}`}>
                            {item.difficultyLabel}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-extrabold text-slate-900">
                          {item.totalSubmissions > 0 ? `P ${item.difficultyIndex.toFixed(2)}` : '—'}
                        </span>
                      </div>

                      {/* 3. Daya Pembeda */}
                      <div className="rounded-lg bg-slate-50/80 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-semibold text-slate-500">Daya Pembeda</p>
                          <p className={`text-xs font-bold mt-0.5 ${discTone}`}>
                            {item.discriminationLabel}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-extrabold text-slate-900">
                          {item.discriminationIndex !== null
                            ? `D ${item.discriminationIndex >= 0 ? '+' : ''}${item.discriminationIndex.toFixed(2)}`
                            : '—'}
                        </span>
                      </div>

                      {/* 4. Efektivitas Pengecoh */}
                      <div className="rounded-lg bg-slate-50/80 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-slate-500">
                            Efektivitas Pengecoh
                          </p>
                          <p className={`text-xs font-bold mt-0.5 truncate ${distractorTone}`}>
                            {item.distractorLabel}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-extrabold text-slate-900 shrink-0">
                          {item.distractorEffectivenessPct !== null
                            ? `${item.distractorEffectivenessPct}%`
                            : '—'}
                        </span>
                      </div>
                    </div>

                    {/* Expandable Distractor Option Distribution */}
                    {isExpanded && item.optionStats.length > 0 && (
                      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pb-2 border-b border-slate-100">
                          <span className="font-bold text-slate-700">
                            Distribusi Jawaban &amp; Efektivitas Pengecoh Per Pilihan
                          </span>
                          <span>Pengecoh efektif dipilih ≥5% peserta (dominan kelompok bawah)</span>
                        </div>

                        <div className="space-y-2">
                          {item.optionStats.map((opt) => {
                            const statusTextTone =
                              opt.status === 'key'
                                ? 'text-emerald-700'
                                : opt.status === 'effective'
                                  ? 'text-sky-700'
                                  : opt.status === 'misleading'
                                    ? 'text-red-700'
                                    : opt.status === 'low'
                                      ? 'text-amber-700'
                                      : 'text-slate-400';

                            const barTone =
                              opt.status === 'key'
                                ? 'bg-emerald-500'
                                : opt.status === 'effective'
                                  ? 'bg-sky-600'
                                  : opt.status === 'misleading'
                                    ? 'bg-red-500'
                                    : 'bg-slate-400';

                            return (
                              <div
                                key={`${q.id}-opt-${opt.optionIndex}`}
                                className={`p-2.5 rounded-lg border ${
                                  opt.isCorrect
                                    ? 'border-emerald-200 bg-emerald-50/40'
                                    : 'border-slate-100 bg-slate-50/50'
                                } space-y-1.5`}
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
                                  <div className="flex items-baseline gap-2 min-w-0">
                                    <span className="font-mono font-extrabold text-slate-900 shrink-0">
                                      {opt.optionLetter}.
                                    </span>
                                    <span className="text-slate-800 truncate">
                                      <RichInlineText content={opt.optionText} />
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0 text-[11px] font-mono tabular-nums">
                                    <span className={`font-bold font-sans ${statusTextTone}`}>
                                      {opt.statusLabel}
                                    </span>
                                    <span className="text-slate-500">
                                      Atas {opt.upperPct}% · Bawah {opt.lowerPct}%
                                    </span>
                                    <span className="font-extrabold text-slate-900">
                                      {opt.selectedPct}% ({opt.selectedCount})
                                    </span>
                                  </div>
                                </div>

                                <div className="h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-[width] duration-300 ${barTone}`}
                                    style={{ width: `${opt.selectedPct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {totalQ > QUESTION_PAGE_SIZE && (
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 print:hidden">
            <PaginationBar
              currentPage={safeQPage}
              totalItems={totalQ}
              pageSize={QUESTION_PAGE_SIZE}
              onPageChange={setQuestionPage}
              itemLabel="butir soal"
            />
          </div>
        )}
      </div>
    </div>
  );
});

export default TeacherQuestionAnalysisPage;
