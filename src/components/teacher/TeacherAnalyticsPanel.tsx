import React, {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  FileSpreadsheet,
  Printer,
  X,
} from 'lucide-react';
import { Exam, ExamAttempt, Question, UserRole } from '../../types';
import {
  computeClassItemVisualStats,
  computeQuestionQualityStats,
  type ClassItemVisualStat,
  type QuestionQualityStat,
} from '../../utils/questionAnalysis';
import { getExamQuestionCount } from '../../utils/questionMeta';
import {
  buildExamRecapExcelHtml,
  buildExamRecapTsv,
  computeExamRecapSummary,
  getSortedExamAttempts,
  groupExamAttemptsByClass,
  slugifyClassFilename,
} from '../../utils/examRecapExport';
import { analyzeQuestionQualityAsync } from '../../utils/workerClient';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PageTransition } from '../ui/PageTransition';
import { ViewSkeleton } from '../ui/ViewSkeleton';

export type TeacherAnalyticsSection = 'recap' | 'analysis';
type PrintOrientation = 'portrait' | 'landscape';

export const loadTeacherScoreRecapPage = () =>
  import('./TeacherScoreRecapPage').then((m) => ({
    default: m.TeacherScoreRecapPage,
  }));

export const loadTeacherQuestionAnalysisPage = () =>
  import('./TeacherQuestionAnalysisPage').then((m) => ({
    default: m.TeacherQuestionAnalysisPage,
  }));

const TeacherScoreRecapPage = lazy(loadTeacherScoreRecapPage);
const TeacherQuestionAnalysisPage = lazy(loadTeacherQuestionAnalysisPage);

const WORKER_ITEM_ANALYSIS_THRESHOLD = 400;

interface TeacherAnalyticsPanelProps {
  currentUserId?: string;
  currentUserRole?: UserRole;
  exams: Exam[];
  attempts: ExamAttempt[];
  isLoading?: boolean;
  activeSection?: TeacherAnalyticsSection;
  onChangeSection?: (section: TeacherAnalyticsSection) => void;
  onEnsureExamQuestions: (examId: string, force?: boolean) => Promise<Question[]>;
  onShowToast: (msg: string) => void;
}

export const TeacherAnalyticsPanel = memo(function TeacherAnalyticsPanel({
  currentUserId,
  currentUserRole,
  exams,
  attempts,
  isLoading = false,
  activeSection,
  onChangeSection,
  onEnsureExamQuestions,
  onShowToast,
}: TeacherAnalyticsPanelProps) {
  const [internalSection, setInternalSection] = useState<TeacherAnalyticsSection>('recap');
  const section: TeacherAnalyticsSection = activeSection ?? internalSection;

  const handleSelectSection = useCallback(
    (next: TeacherAnalyticsSection) => {
      if (onChangeSection) {
        onChangeSection(next);
      } else {
        setInternalSection(next);
      }
    },
    [onChangeSection],
  );

  // Quietly prefetch the sibling analytics subpage during idle time for instant switches
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const prefetch = () => {
      void loadTeacherScoreRecapPage();
      void loadTeacherQuestionAnalysisPage();
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 1200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 600);
    return () => window.clearTimeout(timer);
  }, []);

  const scopedExams = useMemo(() => {
    if (currentUserRole === 'guru' && currentUserId) {
      return exams.filter((e) => e.createdBy === currentUserId);
    }
    return exams;
  }, [exams, currentUserId, currentUserRole]);

  const [analyticsExamId, setAnalyticsExamId] = useState<string>(() => scopedExams[0]?.id ?? '');
  const [analyticsClassFilter, setAnalyticsClassFilter] = useState<string>('all');
  const [expandedClasses, setExpandedClasses] = useState<Record<string, boolean>>({});
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [workerAnalysis, setWorkerAnalysis] = useState<{
    key: string;
    questionStats: QuestionQualityStat[];
    classVisualStats: ClassItemVisualStat[];
  } | null>(null);
  const [isAnalyzingWorker, setIsAnalyzingWorker] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const moreActionsRef = useRef<HTMLDivElement | null>(null);

  // Print Options & Official Document Kop/Signature Config
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printOrientation, setPrintOrientation] = useState<PrintOrientation>('portrait');
  const [printSchoolName, setPrintSchoolName] = useState('SMA Negeri 1 Nusantara');
  const [printCity, setPrintCity] = useState('Jakarta');
  const [printPrincipalName, setPrintPrincipalName] = useState('Drs. H. Ahmad Fauzan, M.Pd.');
  const [printPrincipalNip, setPrintPrincipalNip] = useState('NIP 197205141998021002');
  const [printTeacherNameOverride, setPrintTeacherNameOverride] = useState('');

  const CLASS_PREVIEW_ROWS = 25;

  const analyticsExam = useMemo(
    () => scopedExams.find((e) => e.id === analyticsExamId) ?? scopedExams[0] ?? null,
    [scopedExams, analyticsExamId],
  );

  // Sync teacher signatory default whenever exam switches
  useEffect(() => {
    setExpandedClasses({});
    setPrintTeacherNameOverride(analyticsExam?.teacherName ?? '');
  }, [analyticsExam?.id, analyticsExam?.teacherName]);

  useEffect(() => {
    setExpandedClasses({});
  }, [analyticsClassFilter]);

  // Click-outside & Escape handler for "Aksi Lain" dropdown
  useEffect(() => {
    if (!moreActionsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreActionsRef.current && !moreActionsRef.current.contains(e.target as Node)) {
        setMoreActionsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreActionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [moreActionsOpen]);

  // Inject reactive @page A4 portrait / landscape print rule
  useEffect(() => {
    const styleId = 'aura-print-page-rule';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: A4 ${printOrientation}; margin: 12mm; } }`;
    return () => {
      const existing = document.getElementById(styleId);
      if (existing) existing.remove();
    };
  }, [printOrientation]);

  // Lazy-fetch exam questions ONLY when the user opens Analisis Soal
  useEffect(() => {
    if (section !== 'analysis' || !analyticsExam) {
      setIsLoadingQuestions(false);
      return;
    }
    if (analyticsExam.questions.length > 0 || getExamQuestionCount(analyticsExam) === 0) {
      setIsLoadingQuestions(false);
      return;
    }
    let cancelled = false;
    setIsLoadingQuestions(true);
    void onEnsureExamQuestions(analyticsExam.id).finally(() => {
      if (!cancelled) setIsLoadingQuestions(false);
    });
    return () => {
      cancelled = true;
    };
  }, [section, analyticsExam, onEnsureExamQuestions]);

  const analyticsExamOptions: DropdownOption<string>[] = useMemo(
    () =>
      scopedExams.map((ex) => ({
        value: ex.id,
        label: ex.title,
        description: `${ex.subject} · Token ${ex.token}`,
      })),
    [scopedExams],
  );

  const analyticsData = useMemo(() => {
    if (!analyticsExam) return null;
    const allClassGroups = groupExamAttemptsByClass(analyticsExam, attempts, 'all');
    const classOptions = allClassGroups.map((g) => g.className);
    const activeClassFilter =
      analyticsClassFilter === 'all' || classOptions.includes(analyticsClassFilter)
        ? analyticsClassFilter
        : 'all';

    const classGroups =
      activeClassFilter === 'all'
        ? allClassGroups
        : allClassGroups.filter((g) => g.className === activeClassFilter);

    const scopedAllAttempts = getSortedExamAttempts(attempts, analyticsExam.id, activeClassFilter);
    const examAttempts = scopedAllAttempts.filter((a) => a.status === 'submitted');
    const allExamSubmittedAttempts = attempts.filter(
      (a) => a.examId === analyticsExam.id && a.status === 'submitted',
    );
    const summary = computeExamRecapSummary(scopedAllAttempts);

    return {
      classOptions,
      activeClassFilter,
      classGroups,
      allAttempts: scopedAllAttempts,
      examAttempts,
      allExamSubmittedAttempts,
      totalParticipants: summary.totalParticipants,
      avg: summary.averagePercentage,
      highest: summary.highestPercentage,
      lowest: summary.lowestPercentage,
      passedCount: summary.passedCount,
      passRate: summary.passRate,
    };
  }, [analyticsExam, attempts, analyticsClassFilter]);

  const analysisWorkUnits = useMemo(() => {
    if (section !== 'analysis' || !analyticsExam || !analyticsData) return 0;
    return (
      analyticsExam.questions.length *
      Math.max(
        analyticsData.examAttempts.length,
        analyticsData.allExamSubmittedAttempts.length,
      )
    );
  }, [section, analyticsExam, analyticsData]);

  const analysisDataSignature = useMemo(() => {
    if (!analyticsExam || !analyticsData) return '';
    const qSig = analyticsExam.questions
      .map((q) => `${q.id}:${q.active === false ? 0 : 1}:${q.correctAnswer ?? ''}`)
      .join(';');
    const aSig = analyticsData.allExamSubmittedAttempts
      .map((a) => `${a.id}:${a.score}:${a.percentage}:${Object.keys(a.answers ?? {}).length}`)
      .join(';');
    return `${analyticsData.avg}:${analyticsData.passedCount}:${qSig}:${aSig}`;
  }, [analyticsExam, analyticsData]);

  const analysisCacheKey =
    analyticsExam && analyticsData
      ? `${analyticsExam.id}:${analyticsData.activeClassFilter}:${analyticsExam.questions.length}:${analyticsData.allExamSubmittedAttempts.length}:${analysisDataSignature}`
      : '';

  // Immediate synchronous calculation for standard sizes so switching is instant with zero flicker
  const syncAnalysis = useMemo(() => {
    if (
      section !== 'analysis' ||
      !analyticsExam ||
      !analyticsData ||
      analysisWorkUnits > WORKER_ITEM_ANALYSIS_THRESHOLD
    ) {
      return null;
    }
    return {
      questionStats: computeQuestionQualityStats(
        analyticsExam.questions,
        analyticsData.examAttempts,
      ),
      classVisualStats: computeClassItemVisualStats(
        analyticsExam.questions,
        analyticsData.allExamSubmittedAttempts,
        analyticsExam.targetClasses,
      ),
    };
  }, [section, analyticsExam, analyticsData, analysisWorkUnits]);

  // Offload large item-analysis workloads to Web Worker
  useEffect(() => {
    if (
      section !== 'analysis' ||
      !analyticsExam ||
      !analyticsData ||
      analysisWorkUnits <= WORKER_ITEM_ANALYSIS_THRESHOLD
    ) {
      setIsAnalyzingWorker(false);
      return;
    }
    let cancelled = false;
    setIsAnalyzingWorker(true);
    void analyzeQuestionQualityAsync(
      analyticsExam.questions,
      analyticsData.examAttempts,
      analyticsData.allExamSubmittedAttempts,
      analyticsExam.targetClasses,
    )
      .then((res) => {
        if (!cancelled) {
          setWorkerAnalysis({
            key: analysisCacheKey,
            questionStats: res.questionStats,
            classVisualStats: res.classVisualStats,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsAnalyzingWorker(false);
      });
    return () => {
      cancelled = true;
    };
  }, [section, analyticsExam, analyticsData, analysisWorkUnits, analysisCacheKey]);

  const effectiveQuestionStats =
    syncAnalysis?.questionStats ??
    (workerAnalysis?.key === analysisCacheKey ? workerAnalysis.questionStats : []);
  const effectiveClassVisualStats =
    syncAnalysis?.classVisualStats ??
    (workerAnalysis?.key === analysisCacheKey ? workerAnalysis.classVisualStats : []);

  const analyticsClassOptions: DropdownOption<string>[] = useMemo(() => {
    if (!analyticsData) return [];
    return [
      {
        value: 'all',
        label: `Semua Kelas (${analyticsData.classOptions.length})`,
        description: 'Tampilkan seluruh kelas peserta',
      },
      ...analyticsData.classOptions.map((cls) => ({
        value: cls,
        label: `Kelas ${cls}`,
      })),
    ];
  }, [analyticsData]);

  const handleExportExcelTable = useCallback(
    (targetClass?: string) => {
      if (!analyticsExam || !analyticsData) return;
      const scope = targetClass ?? analyticsData.activeClassFilter;
      const htmlTable = buildExamRecapExcelHtml(analyticsExam, attempts, scope);
      const blob = new Blob(['\ufeff' + htmlTable], {
        type: 'application/vnd.ms-excel;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const suffix = scope === 'all' ? 'per-kelas' : slugifyClassFilename(scope);
      link.download = `rekap-${analyticsExam.token.toLowerCase()}-${suffix}.xls`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onShowToast(
        scope === 'all'
          ? `Rekap terstruktur per kelas "${analyticsExam.title}" (.xls) berhasil diunduh.`
          : `Rekap kelas ${scope} (${analyticsExam.title}) berhasil diunduh.`,
      );
    },
    [analyticsExam, analyticsData, attempts, onShowToast],
  );

  const handleCopyRecapTable = useCallback(
    (targetClass?: string) => {
      if (!analyticsExam || !analyticsData) return;
      const scope = targetClass ?? analyticsData.activeClassFilter;
      const tsv = buildExamRecapTsv(analyticsExam, attempts, scope);
      navigator.clipboard?.writeText(tsv).catch(() => {});
      setMoreActionsOpen(false);
      onShowToast(
        scope === 'all'
          ? 'Tabel rekap per kelas disalin — siap ditempel ke Excel / Google Sheets.'
          : `Tabel rekap kelas ${scope} disalin — siap ditempel ke Excel.`,
      );
    },
    [analyticsExam, analyticsData, attempts, onShowToast],
  );

  const handleOpenPrintModal = useCallback(() => {
    setMoreActionsOpen(false);
    setIsPrintModalOpen(true);
  }, []);

  const handleExecutePrint = useCallback(() => {
    setIsPrintModalOpen(false);
    window.setTimeout(() => {
      window.print();
    }, 200);
  }, []);

  const handleToggleExpandClass = useCallback((className: string) => {
    setExpandedClasses((prev) => ({
      ...prev,
      [className]: !prev[className],
    }));
  }, []);

  const questionCount = analyticsExam ? getExamQuestionCount(analyticsExam) : 0;
  const classScopeLabel =
    analyticsData?.activeClassFilter === 'all'
      ? `Semua Kelas (${analyticsData.classOptions.length} Kelas)`
      : `Kelas ${analyticsData?.activeClassFilter ?? '-'}`;
  const formattedPrintDate = useMemo(
    () =>
      new Date().toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    [],
  );
  const effectiveSignatoryTeacher =
    printTeacherNameOverride.trim() || analyticsExam?.teacherName || '-';

  return (
    <div className="space-y-4 sm:space-y-5 print:space-y-4">
      {/* Screen Header & Unified Toolbar (Hidden on Print) */}
      <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4 print:hidden">
        {/* Baris 1: Judul + Deskripsi 1 baris (kiri) & Aksi Ekspor + Aksi Lain (kanan) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
              {section === 'recap' ? 'Rekap Nilai Ujian' : 'Analisis Kualitas Butir Soal'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {section === 'recap'
                ? 'Pantau nilai peserta didik per kelas, ketuntasan KKM, serta ekspor dan cetak laporan resmi.'
                : 'Evaluasi tingkat kesukaran, daya pembeda, dan efektivitas pengecoh tiap butir soal.'}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => handleExportExcelTable()}
              disabled={!analyticsExam}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap min-h-[42px] sm:min-h-[40px] transition-colors disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>Ekspor (.xls)</span>
            </button>

            <div ref={moreActionsRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreActionsOpen((prev) => !prev)}
                disabled={!analyticsExam}
                aria-haspopup="menu"
                aria-expanded={moreActionsOpen}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap min-h-[42px] sm:min-h-[40px] transition-colors disabled:opacity-40"
              >
                <span>Aksi Lain</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${
                    moreActionsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {moreActionsOpen && (
                  <motion.div
                    role="menu"
                    aria-label="Aksi tambahan laporan"
                    initial={{ opacity: 0, y: -6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute right-0 mt-1.5 w-60 rounded-xl bg-white border border-slate-200 shadow-lg shadow-slate-900/10 py-1.5 z-40 origin-top-right"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleCopyRecapTable()}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors min-h-[40px]"
                    >
                      <Copy className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        {analyticsData?.activeClassFilter === 'all'
                          ? 'Salin Tabel Per Kelas'
                          : `Salin Tabel ${analyticsData?.activeClassFilter}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleOpenPrintModal}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-emerald-50/60 hover:text-emerald-800 flex items-center gap-2.5 transition-colors min-h-[40px]"
                    >
                      <Printer className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>Cetak Laporan (Print / PDF)</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Baris 2: Unified Toolbar — Segmented Control (kiri) + Paket Ujian & Filter Kelas (kanan) */}
        <div className="pt-3.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Halaman Penilaian"
            className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200 w-full lg:w-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === 'recap'}
              onClick={() => handleSelectSection('recap')}
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold whitespace-nowrap min-h-[40px] sm:min-h-[34px] transition-colors ${
                section === 'recap'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Rekap Nilai</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'analysis'}
              onClick={() => handleSelectSection('analysis')}
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold whitespace-nowrap min-h-[40px] sm:min-h-[34px] transition-colors ${
                section === 'analysis'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900 border border-transparent'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Analisis Soal</span>
            </button>
          </div>

          {scopedExams.length > 0 && (
            <div className="grid grid-cols-1 sm:flex sm:items-center gap-2.5 w-full lg:w-auto">
              <div className="w-full sm:w-auto">
                <AnimatedDropdown<string>
                  fullWidth
                  value={analyticsExam?.id ?? ''}
                  options={analyticsExamOptions}
                  ariaLabel="Pilih paket ujian"
                  buttonClassName="min-h-[42px] sm:min-h-[40px] sm:min-w-[230px] lg:max-w-[300px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
                  onChange={(val) => {
                    setAnalyticsExamId(val);
                    setAnalyticsClassFilter('all');
                  }}
                />
              </div>

              {analyticsData && (
                <div className="w-full sm:w-auto">
                  <AnimatedDropdown<string>
                    fullWidth
                    align="right"
                    value={analyticsData.activeClassFilter}
                    options={analyticsClassOptions}
                    ariaLabel="Filter kelas peserta"
                    buttonClassName="min-h-[42px] sm:min-h-[40px] sm:min-w-[180px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800"
                    onChange={(val) => setAnalyticsClassFilter(val)}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Baris 3: Metadata Chip Ringkas (Token, KKM, Jumlah Soal) tepat di atas tabel/laporan */}
      {analyticsExam && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs text-slate-600 font-medium tabular-nums">
              <span className="text-slate-400">Token:</span>
              <strong className="font-mono font-bold text-slate-900">{analyticsExam.token}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs text-slate-600 font-medium tabular-nums">
              <span className="text-slate-400">KKM:</span>
              <strong className="font-mono font-bold text-emerald-700">
                {analyticsExam.passingScore}%
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs text-slate-600 font-medium tabular-nums">
              <strong className="font-mono font-bold text-slate-900">{questionCount}</strong>
              <span>butir soal</span>
            </span>
          </div>

          <p className="text-xs text-slate-500 truncate">
            {analyticsExam.subject} · {classScopeLabel}
          </p>
        </div>
      )}

      {/* Official Document Kop Header (Print-Only) */}
      {analyticsExam && (
        <header className="hidden print:block border-b-2 border-black pb-3 mb-4 text-black">
          <div className="text-center space-y-0.5 pb-2.5 border-b border-slate-400">
            <p className="text-[11px] font-bold uppercase tracking-wider text-black">
              {printSchoolName || 'SMA Negeri 1 Nusantara'}
            </p>
            <h1 className="text-base font-extrabold uppercase tracking-wide text-black">
              {section === 'recap'
                ? 'LAPORAN HASIL REKAPITULASI NILAI UJIAN'
                : 'LAPORAN ANALISIS KUALITAS BUTIR SOAL'}
            </h1>
            <p className="text-[11px] text-slate-700">
              Dokumen Evaluasi Hasil Belajar Berbasis Komputer (CBT)
            </p>
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-1 pt-2.5 text-[11px] text-black">
            <div className="space-y-0.5">
              <div className="flex gap-2">
                <span className="w-28 shrink-0 font-semibold">Mata Pelajaran</span>
                <span>: {analyticsExam.subject}</span>
              </div>
              <div className="flex gap-2">
                <span className="w-28 shrink-0 font-semibold">Paket Ujian</span>
                <span className="font-bold">: {analyticsExam.title}</span>
              </div>
              <div className="flex gap-2">
                <span className="w-28 shrink-0 font-semibold">Guru Pengampu</span>
                <span>: {effectiveSignatoryTeacher}</span>
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="flex gap-2">
                <span className="w-28 shrink-0 font-semibold">Cakupan Kelas</span>
                <span className="font-bold">: {classScopeLabel}</span>
              </div>
              <div className="flex gap-2 tabular-nums">
                <span className="w-28 shrink-0 font-semibold">Token / KKM / Soal</span>
                <span>
                  : {analyticsExam.token} · KKM {analyticsExam.passingScore}% · {questionCount} Butir
                </span>
              </div>
              <div className="flex gap-2">
                <span className="w-28 shrink-0 font-semibold">Tanggal Cetak</span>
                <span>: {formattedPrintDate}</span>
              </div>
            </div>
          </div>
        </header>
      )}

      {isLoading && exams.length === 0 && (
        <ViewSkeleton
          fullScreen={false}
          variant={section === 'analysis' ? 'questions' : 'table'}
          immediate
          label={section === 'analysis' ? 'Memuat analisis soal...' : 'Memuat rekap nilai...'}
        />
      )}

      {!isLoading && scopedExams.length === 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800">Belum ada paket ujian tersedia</p>
          <p className="text-xs text-slate-500">
            Buat paket ujian terlebih dahulu pada menu Paket Ujian untuk melihat{' '}
            {section === 'recap' ? 'rekap nilai peserta' : 'analisis butir soal'}.
          </p>
        </div>
      )}

      {analyticsData && analyticsExam && (
        <PageTransition
          transitionKey={`${section}-${analyticsExam.id}`}
          managedScroll
          className="min-w-0"
        >
          <Suspense
            fallback={
              <ViewSkeleton
                fullScreen={false}
                variant={section === 'analysis' ? 'questions' : 'table'}
                immediate
              />
            }
          >
            {section === 'recap' ? (
              <TeacherScoreRecapPage
                analyticsExam={analyticsExam}
                activeClassFilter={analyticsData.activeClassFilter}
                classGroups={analyticsData.classGroups}
                totalParticipants={analyticsData.totalParticipants}
                submittedCount={analyticsData.examAttempts.length}
                avg={analyticsData.avg}
                highest={analyticsData.highest}
                lowest={analyticsData.lowest}
                passedCount={analyticsData.passedCount}
                passRate={analyticsData.passRate}
                expandedClasses={expandedClasses}
                classPreviewRows={CLASS_PREVIEW_ROWS}
                onToggleExpandClass={handleToggleExpandClass}
                onCopyRecapTable={handleCopyRecapTable}
                onExportExcelTable={handleExportExcelTable}
              />
            ) : (
              <TeacherQuestionAnalysisPage
                analyticsExam={analyticsExam}
                activeClassFilter={analyticsData.activeClassFilter}
                submittedCount={analyticsData.examAttempts.length}
                questionStats={effectiveQuestionStats}
                classVisualStats={effectiveClassVisualStats}
                isLoadingQuestions={isLoadingQuestions}
                isAnalyzingQuality={isAnalyzingWorker}
                onSelectClassFilter={setAnalyticsClassFilter}
              />
            )}
          </Suspense>
        </PageTransition>
      )}

      {/* Official Document Signature Block (Print-Only, Protected from Page Split) */}
      {analyticsExam && (
        <footer className="hidden print:grid grid-cols-2 gap-12 pt-6 mt-6 text-[11px] text-black print-avoid-break">
          <div className="text-center flex flex-col items-center">
            <p>Mengetahui,</p>
            <p className="font-semibold">Kepala Sekolah</p>
            <div className="h-16" />
            <p className="font-bold underline underline-offset-2">
              {printPrincipalName || 'Drs. H. Ahmad Fauzan, M.Pd.'}
            </p>
            <p className="font-mono text-[10px] mt-0.5">
              {printPrincipalNip || 'NIP 197205141998021002'}
            </p>
          </div>

          <div className="text-center flex flex-col items-center">
            <p>
              {printCity || 'Jakarta'}, {formattedPrintDate}
            </p>
            <p className="font-semibold">Guru Mata Pelajaran</p>
            <div className="h-16" />
            <p className="font-bold underline underline-offset-2">{effectiveSignatoryTeacher}</p>
            <p className="text-[10px] mt-0.5">Pengampu {analyticsExam.subject}</p>
          </div>
        </footer>
      )}

      {/* Print Options & Preview Modal */}
      <AnimatedModal
        open={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        maxWidthClass="max-w-xl"
        ariaLabel="Pengaturan Cetak Laporan A4"
      >
        {analyticsExam && analyticsData && (
          <div className="flex flex-col max-h-[90dvh]">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Printer className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    Cetak Laporan Resmi (A4 / PDF)
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    Atur orientasi kertas, kop sekolah, dan kolom pengesahan sebelum mencetak.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPrintModalOpen(false)}
                aria-label="Tutup dialog cetak"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Paper Orientation Selector */}
              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700">Orientasi Kertas A4</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        value: 'portrait',
                        title: 'Portrait (Tegak)',
                        desc: 'Ideal untuk 1–2 kelas ringkas',
                      },
                      {
                        value: 'landscape',
                        title: 'Landscape (Mendatar)',
                        desc: 'Kolom tabel lebih lega & rapi',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = printOrientation === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setPrintOrientation(opt.value)}
                        className={`p-3 rounded-lg border text-left transition-colors min-h-[44px] flex items-start justify-between gap-2 ${
                          active
                            ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className={`mt-0.5 shrink-0 border-2 rounded-[3px] ${
                              opt.value === 'portrait' ? 'w-3.5 h-5' : 'w-5 h-3.5'
                            } ${active ? 'border-emerald-700 bg-emerald-200/50' : 'border-slate-400'}`}
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-xs">{opt.title}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</p>
                          </div>
                        </div>
                        {active && <Check className="w-4 h-4 text-emerald-700 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Kop & Signatory Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">Nama Sekolah / Lembaga</span>
                  <input
                    type="text"
                    value={printSchoolName}
                    onChange={(e) => setPrintSchoolName(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">Kota / Tempat Cetak</span>
                  <input
                    type="text"
                    value={printCity}
                    onChange={(e) => setPrintCity(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">Nama Kepala Sekolah</span>
                  <input
                    type="text"
                    value={printPrincipalName}
                    onChange={(e) => setPrintPrincipalName(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">NIP Kepala Sekolah</span>
                  <input
                    type="text"
                    value={printPrincipalNip}
                    onChange={(e) => setPrintPrincipalNip(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                  />
                </label>
                <label className="space-y-1 block sm:col-span-2">
                  <span className="font-semibold text-slate-600">Nama Guru Mata Pelajaran</span>
                  <input
                    type="text"
                    value={printTeacherNameOverride}
                    onChange={(e) => setPrintTeacherNameOverride(e.target.value)}
                    placeholder={analyticsExam.teacherName}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                  />
                </label>
              </div>

              {/* Mini Preview of Print Sheet */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-bold text-slate-700">Pratinjau Kop Dokumen A4</span>
                  <span className="font-mono tabular-nums uppercase">
                    A4 {printOrientation}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-300 bg-white p-3.5 space-y-2 text-[11px] text-slate-900">
                  <div className="text-center border-b border-slate-300 pb-2">
                    <p className="font-bold uppercase tracking-wide text-[10px]">
                      {printSchoolName || 'SMA Negeri 1 Nusantara'}
                    </p>
                    <p className="font-extrabold text-xs uppercase">
                      {section === 'recap'
                        ? 'LAPORAN HASIL REKAPITULASI NILAI UJIAN'
                        : 'LAPORAN ANALISIS KUALITAS BUTIR SOAL'}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-700 tabular-nums">
                    <div>
                      <p className="truncate">
                        <strong>Mapel:</strong> {analyticsExam.subject}
                      </p>
                      <p className="truncate">
                        <strong>Paket:</strong> {analyticsExam.title}
                      </p>
                    </div>
                    <div>
                      <p className="truncate">
                        <strong>Cakupan:</strong> {classScopeLabel}
                      </p>
                      <p className="truncate">
                        <strong>Token / KKM:</strong> {analyticsExam.token} ·{' '}
                        {analyticsExam.passingScore}% ({analyticsData.totalParticipants} peserta)
                      </p>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-dashed border-slate-200 grid grid-cols-2 gap-4 text-center text-[10px] text-slate-600">
                    <div>
                      <p>Mengetahui, Kepala Sekolah</p>
                      <p className="font-bold text-slate-900 mt-2 underline">
                        {printPrincipalName || 'Drs. H. Ahmad Fauzan, M.Pd.'}
                      </p>
                    </div>
                    <div>
                      <p>
                        {printCity || 'Jakarta'}, {formattedPrintDate}
                      </p>
                      <p className="font-bold text-slate-900 mt-2 underline">
                        {effectiveSignatoryTeacher}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPrintModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200/70 min-h-[40px]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleExecutePrint}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold min-h-[40px] transition-colors"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>Cetak / Simpan PDF</span>
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
});

export default TeacherAnalyticsPanel;
