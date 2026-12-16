import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck2,
  History,
  House,
  KeyRound,
  Lock,
  LogOut,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Exam, ExamAttempt, UserAccount } from '../types';
import {
  formatExamScheduleLabel,
  isExamBeforeStartTime,
  isExamScheduledForFutureDay,
} from '../utils/examSchedule';
import {
  formatCorrectAnswerLabel,
  getExamQuestionCount,
  isQuestionActive,
  isQuestionAnswerCorrect,
  parseComplexAnswers,
} from '../utils/questionMeta';
import { AppHeader } from './AppHeader';
import { RichInlineText, RichQuestionContent } from './RichQuestionContent';
import { AnimatedModal } from './ui/AnimatedModal';
import { PageTransition } from './ui/PageTransition';
import { PaginationBar } from './ui/PaginationBar';
import { MobileBottomNav } from './ui/MobileBottomNav';
import {
  PastelStatusPill,
  ResponsiveDataTable,
  TableStatusBadge,
} from './ui/ResponsiveDataTable';
import { CardGridSkeleton } from './ui/ViewSkeleton';

interface StudentDashboardProps {
  currentUser: UserAccount;
  exams: Exam[];
  attempts: ExamAttempt[];
  isLoadingData?: boolean;
  onLogout: () => void;
  onLaunchExam: (exam: Exam) => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

type StudentExamFilter = 'all' | 'ready' | 'submitted';

interface StudentExamCardProps {
  exam: Exam;
  attempt: ExamAttempt | undefined;
  studentClass: string;
  isBeforeStart: boolean;
  onOpenPreflight: (exam: Exam) => void;
  onOpenReview: (attempt: ExamAttempt, exam: Exam) => void;
}

const StudentExamCard = memo(function StudentExamCard({
  exam,
  attempt,
  studentClass,
  isBeforeStart,
  onOpenPreflight,
  onOpenReview,
}: StudentExamCardProps) {
  const isLocked = attempt?.status === 'locked';
  const isSubmitted = attempt?.status === 'submitted';
  const isInProgress = attempt?.status === 'in_progress';
  const scheduleLabel = formatExamScheduleLabel(exam);

  return (
    <div
      className={`cv-card bg-white rounded-xl border p-5 sm:p-6 flex flex-col justify-between gap-5 ${
        isBeforeStart && !isSubmitted && !isLocked
          ? 'border-amber-200/90 bg-amber-50/20'
          : 'border-slate-200'
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2.5 py-1 rounded-md bg-teal-50 text-teal-800 border border-teal-200/80 text-[11px] font-bold">
              {exam.subject}
            </span>
            {exam.targetClasses.map((cls) => (
              <span
                key={`${exam.id}-${cls}`}
                className={`px-2 py-1 rounded-md text-[11px] font-bold ${
                  cls === studentClass
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {cls}
              </span>
            ))}
          </div>
          <span className="font-mono text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md shrink-0">
            Token: {exam.token}
          </span>
        </div>

        <h3 className="text-base font-bold text-slate-900 leading-snug">
          {exam.title}
        </h3>
        <p className="text-xs text-slate-500 mt-1">Pengampu: {exam.teacherName}</p>

        <div
          className={`mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold ${
            isBeforeStart
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
          }`}
        >
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span>
            {isBeforeStart ? `Dibuka: ${scheduleLabel}` : `Jadwal: ${scheduleLabel}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 mt-3.5 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            {exam.durationMinutes} Menit
          </span>
          <span className="inline-flex items-center gap-1">
            <FileCheck2 className="w-3.5 h-3.5 text-slate-400" />
            {exam.questions.length > 0
              ? exam.questions.filter((q) => isQuestionActive(q)).length
              : getExamQuestionCount(exam)}{' '}
            Soal
          </span>
          <span className="inline-flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            Maks {exam.security.maxViolations}x Pelanggaran
          </span>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
        {isLocked ? (
          <div className="w-full p-3 rounded-lg bg-red-50 border border-red-200 flex items-center gap-2 text-red-700 text-xs font-bold">
            <Lock className="w-4 h-4 shrink-0" />
            <span>Sesi Terkunci — Hubungi Administrator untuk reset ujian (jawaban aman)</span>
          </div>
        ) : isSubmitted && attempt ? (
          <>
            <div>
              {exam.security.showResultToStudent ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-mono font-extrabold text-emerald-700">
                  <Award className="w-4 h-4" />
                  Nilai: {attempt.percentage}%
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Sudah Dikumpulkan
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onOpenReview(attempt, exam)}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-800 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Detail Hasil</span>
            </button>
          </>
        ) : isBeforeStart ? (
          <>
            <span className="text-xs font-semibold text-amber-700">
              Menunggu jam mulai ujian
            </span>
            <button
              type="button"
              disabled
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-200 text-slate-500 text-xs font-bold cursor-not-allowed"
              title={`Ujian baru dibuka pada ${scheduleLabel}`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Belum Jam Mulai</span>
            </button>
          </>
        ) : (
          <>
            <span className="text-xs font-semibold text-slate-500">
              KKM: {exam.passingScore}%
            </span>
            <button
              type="button"
              onClick={() => onOpenPreflight(exam)}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isInProgress ? 'Lanjutkan Ujian' : 'Mulai Ujian'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
});

export const StudentDashboard = memo(function StudentDashboard({
  currentUser,
  exams,
  attempts,
  isLoadingData = false,
  onLogout,
  onLaunchExam,
}: StudentDashboardProps) {
  const [examStatusFilter, setExamStatusFilter] = useState<StudentExamFilter>('all');
  const [tokenInput, setTokenInput] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [preflightExam, setPreflightExam] = useState<Exam | null>(null);
  const [preflightToken, setPreflightToken] = useState('');
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [reviewAttempt, setReviewAttempt] = useState<{
    attempt: ExamAttempt;
    exam: Exam | undefined;
  } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [activeSection, setActiveSection] = useState<'home' | 'exams' | 'history'>('home');
  const examsSectionRef = useRef<HTMLElement | null>(null);
  const historySectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY + 140;
      const historyTop = historySectionRef.current?.offsetTop ?? Number.POSITIVE_INFINITY;
      const examsTop = examsSectionRef.current?.offsetTop ?? Number.POSITIVE_INFINITY;

      if (historySectionRef.current && y >= historyTop - 40) {
        setActiveSection('history');
      } else if (examsSectionRef.current && y >= examsTop - 40) {
        setActiveSection('exams');
      } else {
        setActiveSection('home');
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const publishedExams = useMemo(
    () => exams.filter((e) => e.status === 'published'),
    [exams],
  );

  const eligibleExams = useMemo(
    () =>
      publishedExams.filter(
        (exam) =>
          exam.targetClasses.length === 0 ||
          exam.targetClasses.includes(currentUser.departmentOrClass),
      ),
    [publishedExams, currentUser.departmentOrClass],
  );

  // Tampilkan hanya ujian hari ini atau ujian yang sudah dibuka; sembunyikan ujian terjadwal untuk hari berikutnya
  const visibleExams = useMemo(
    () => eligibleExams.filter((exam) => !isExamScheduledForFutureDay(exam, now)),
    [eligibleExams, now],
  );

  const hasUpcomingScheduledExam = useMemo(
    () => visibleExams.some((exam) => isExamBeforeStartTime(exam, now)),
    [visibleExams, now],
  );

  const [examPage, setExamPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const PAGE_SIZE_EXAMS = 10;
  const PAGE_SIZE_HISTORY = 10;

  useEffect(() => {
    setExamPage(1);
  }, [examStatusFilter]);

  useEffect(() => {
    if (!hasUpcomingScheduledExam) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setNow(new Date());
      }
    }, 10000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNow(new Date());
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hasUpcomingScheduledExam]);

  const examById = useMemo(() => {
    const map = new Map<string, Exam>();
    exams.forEach((e) => map.set(e.id, e));
    return map;
  }, [exams]);

  const myAttempts = useMemo(
    () => attempts.filter((a) => a.studentId === currentUser.id),
    [attempts, currentUser.id],
  );

  const attemptByExamId = useMemo(() => {
    const map = new Map<string, ExamAttempt>();
    myAttempts.forEach((a) => {
      if (!map.has(a.examId)) map.set(a.examId, a);
    });
    return map;
  }, [myAttempts]);

  const { submittedAttemptCount, lockedAttemptCount } = useMemo(() => {
    let submitted = 0;
    let locked = 0;
    for (const a of myAttempts) {
      if (a.status === 'submitted') submitted += 1;
      else if (a.status === 'locked') locked += 1;
    }
    return { submittedAttemptCount: submitted, lockedAttemptCount: locked };
  }, [myAttempts]);

  const handleOpenPreflight = useCallback((exam: Exam) => {
    setPreflightExam(exam);
    setPreflightToken(exam.token);
    setPreflightError(null);
  }, []);

  const handleOpenReview = useCallback((attempt: ExamAttempt, exam: Exam) => {
    setReviewAttempt({ attempt, exam });
  }, []);

  const handleTokenSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setTokenError(null);
    const cleaned = tokenInput.trim().toUpperCase();
    if (!cleaned) return;

    const matched = publishedExams.find((ex) => ex.token.toUpperCase() === cleaned);
    if (!matched) {
      setTokenError('Token ujian tidak ditemukan atau ujian belum dipublikasikan.');
      return;
    }

    const isClassEligible =
      matched.targetClasses.length === 0 ||
      matched.targetClasses.includes(currentUser.departmentOrClass);
    if (!isClassEligible) {
      setTokenError(
        `Tidak ada mata ujian dengan token tersebut untuk kelas ${currentUser.departmentOrClass}.`,
      );
      return;
    }

    if (isExamBeforeStartTime(matched, new Date())) {
      setTokenError(
        `Ujian belum dimulai. Jadwal buka: ${formatExamScheduleLabel(matched)}.`,
      );
      return;
    }

    const existing = attemptByExamId.get(matched.id);
    if (existing?.status === 'locked') {
      setTokenError(
        'Sesi Anda untuk ujian ini sedang dikunci. Hubungi Administrator untuk mereset ujian (jawaban tersimpan aman).',
      );
      return;
    }
    if (existing?.status === 'submitted') {
      setTokenError('Anda sudah menyelesaikan ujian ini.');
      return;
    }

    setPreflightExam(matched);
    setPreflightToken(cleaned);
    setPreflightError(null);
  };

  const handleConfirmPreflight = () => {
    if (!preflightExam) return;
    if (isExamBeforeStartTime(preflightExam, new Date())) {
      setPreflightError(
        `Ujian belum dimulai. Jadwal buka: ${formatExamScheduleLabel(preflightExam)}.`,
      );
      return;
    }
    if (preflightToken.trim().toUpperCase() !== preflightExam.token.toUpperCase()) {
      setPreflightError('Token akses tidak sesuai. Periksa kembali token dari pengawas.');
      return;
    }

    const target = preflightExam;
    setPreflightExam(null);
    setPreflightToken('');
    setPreflightError(null);
    onLaunchExam(target);
  };

  const filteredVisibleExams = useMemo(() => {
    if (examStatusFilter === 'all') return visibleExams;
    return visibleExams.filter((exam) => {
      const att = attemptByExamId.get(exam.id);
      if (examStatusFilter === 'submitted') return att?.status === 'submitted';
      return att?.status !== 'submitted' && att?.status !== 'locked';
    });
  }, [visibleExams, attemptByExamId, examStatusFilter]);

  const safeExamPage = Math.min(
    examPage,
    Math.max(1, Math.ceil(filteredVisibleExams.length / PAGE_SIZE_EXAMS)),
  );
  const paginatedVisibleExams = useMemo(() => {
    const start = (safeExamPage - 1) * PAGE_SIZE_EXAMS;
    return filteredVisibleExams.slice(start, start + PAGE_SIZE_EXAMS);
  }, [filteredVisibleExams, safeExamPage]);

  const safeHistoryPage = Math.min(
    historyPage,
    Math.max(1, Math.ceil(myAttempts.length / PAGE_SIZE_HISTORY)),
  );
  const paginatedMyAttempts = useMemo(() => {
    const start = (safeHistoryPage - 1) * PAGE_SIZE_HISTORY;
    return myAttempts.slice(start, start + PAGE_SIZE_HISTORY);
  }, [myAttempts, safeHistoryPage]);

  const submittedExamsCount = useMemo(
    () =>
      visibleExams.filter(
        (exam) => attemptByExamId.get(exam.id)?.status === 'submitted',
      ).length,
    [visibleExams, attemptByExamId],
  );
  const readyExamsCount = visibleExams.length - submittedExamsCount;

  const scrollToSection = useCallback((section: 'home' | 'exams' | 'history') => {
    setActiveSection(section);
    if (section === 'home') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const target = section === 'exams' ? examsSectionRef.current : historySectionRef.current;
    if (target) {
      const top = target.getBoundingClientRect().top + window.scrollY - 88;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  }, []);

  const mobileNavItems = useMemo(
    () => [
      {
        id: 'home',
        label: 'Beranda',
        icon: House,
        active: activeSection === 'home',
        onClick: () => scrollToSection('home'),
      },
      {
        id: 'exams',
        label: 'Ujian',
        icon: FileCheck2,
        active: activeSection === 'exams',
        onClick: () => scrollToSection('exams'),
      },
      {
        id: 'history',
        label: 'Riwayat',
        icon: History,
        active: activeSection === 'history',
        onClick: () => scrollToSection('history'),
      },
      {
        id: 'logout',
        label: 'Keluar',
        icon: LogOut,
        active: false,
        onClick: onLogout,
      },
    ],
    [activeSection, onLogout, scrollToSection],
  );

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip bg-slate-50 flex flex-col">
      <AppHeader
        user={currentUser}
        subtitle="Beranda Peserta Ujian — Akses Token & Jadwal Ujian Hari Ini"
        activeMenuLabel="Beranda Ujian"
        onLogout={onLogout}
      />

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-3.5 sm:p-6 lg:p-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6 lg:pb-8">
        <PageTransition
          transitionKey={`siswa-beranda-${currentUser.id}`}
          scrollKey={`siswa_${currentUser.id}_beranda`}
          restoreScroll
          restoreOnMount
          className="space-y-6 sm:space-y-8"
        >
        {/* Top Token Verification & Profile Banner */}
        <section className="grid lg:grid-cols-12 gap-4 sm:gap-6 items-stretch">
          <div className="lg:col-span-7 min-w-0 bg-slate-900 text-white rounded-2xl p-5 sm:p-7 flex flex-col justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-[11px] font-mono text-teal-300 mb-4">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>BROWSER TERPROTEKSI SIAP</span>
              </span>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                Selamat datang, {currentUser.name}
              </h1>
              <p className="text-sm text-slate-400 mt-1">
                {currentUser.identifier} • Kelas {currentUser.departmentOrClass}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-6 pt-5 border-t border-slate-800">
              <div>
                <p className="text-[10px] sm:text-[11px] text-slate-400 uppercase font-bold">Ujian Hari Ini</p>
                <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums mt-0.5">{visibleExams.length}</p>
              </div>
              <div>
                <p className="text-[10px] sm:text-[11px] text-slate-400 uppercase font-bold">Selesai</p>
                <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-emerald-400 mt-0.5">
                  {submittedAttemptCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] sm:text-[11px] text-slate-400 uppercase font-bold">Terkunci</p>
                <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-red-400 mt-0.5">
                  {lockedAttemptCount}
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 min-w-0 bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-teal-700 mb-2">
                <KeyRound className="w-5 h-5" />
                <h2 className="text-base font-bold text-slate-900">Masuk dengan Token Ujian</h2>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Masukkan 6 karakter token yang dibagikan guru pengawas (contoh:{' '}
                <span className="font-mono font-bold text-slate-700">INF2026</span>).
              </p>
            </div>

            <form onSubmit={handleTokenSearch} className="space-y-3">
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                placeholder="MASUKKAN TOKEN (CONTOH: INF2026)"
                className="w-full px-4 py-3 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 outline-none font-mono font-bold tracking-widest text-sm uppercase"
              />
              {tokenError && (
                <p className="text-xs font-semibold text-red-600">{tokenError}</p>
              )}
              <button
                type="submit"
                className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold py-3 rounded-lg text-xs transition-colors"
              >
                Verifikasi & Buka Ujian
              </button>
            </form>
          </div>
        </section>

        {/* Published Exams List (Filtered by Student Class & Today/Active Only) */}
        <section ref={examsSectionRef} id="siswa-section-exams" className="space-y-4 scroll-mt-20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Daftar Ujian Kelas {currentUser.departmentOrClass}
              </h2>
              <p className="text-xs text-slate-500">
                Menampilkan ujian hari ini dan ujian yang sedang aktif. Ujian yang dijadwalkan untuk hari berikutnya belum ditampilkan.
              </p>
            </div>
            <div className="flex flex-wrap p-1 rounded-lg bg-white border border-slate-200 self-start gap-1">
              {(
                [
                  { id: 'all', label: `Semua (${visibleExams.length})` },
                  { id: 'ready', label: `Tersedia (${readyExamsCount})` },
                  { id: 'submitted', label: `Selesai (${submittedExamsCount})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setExamStatusFilter(item.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
                    examStatusFilter === item.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {isLoadingData && exams.length === 0 ? (
            <CardGridSkeleton count={4} />
          ) : filteredVisibleExams.length === 0 ? (
            <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center space-y-1">
              <p className="text-sm font-semibold text-slate-600">
                Tidak ada ujian yang dijadwalkan untuk hari ini pada filter ini.
              </p>
              <p className="text-xs text-slate-400">
                Ujian yang dijadwalkan untuk hari berikutnya akan tampil otomatis saat hari pelaksanaan tiba.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-5">
                {paginatedVisibleExams.map((exam) => (
                  <StudentExamCard
                    key={exam.id}
                    exam={exam}
                    attempt={attemptByExamId.get(exam.id)}
                    studentClass={currentUser.departmentOrClass}
                    isBeforeStart={isExamBeforeStartTime(exam, now)}
                    onOpenPreflight={handleOpenPreflight}
                    onOpenReview={handleOpenReview}
                  />
                ))}
              </div>
              {filteredVisibleExams.length > PAGE_SIZE_EXAMS && (
                <PaginationBar
                  currentPage={safeExamPage}
                  totalItems={filteredVisibleExams.length}
                  pageSize={PAGE_SIZE_EXAMS}
                  onPageChange={setExamPage}
                  itemLabel="ujian"
                />
              )}
            </div>
          )}
        </section>

        {/* Attempt History */}
        {myAttempts.length > 0 && (
          <section ref={historySectionRef} id="siswa-section-history" className="bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden scroll-mt-20">
            <div className="px-5 py-4 border-b border-slate-200 rounded-t-xl">
              <h2 className="text-base font-bold text-slate-900">Riwayat Pengerjaan Saya</h2>
            </div>
            {myAttempts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Belum ada riwayat pengerjaan ujian. Silakan mulai ujian melalui menu Daftar Ujian Kelas atau Token Ujian.
              </div>
            ) : (
                <ResponsiveDataTable<ExamAttempt>
                  embedded
                  data={paginatedMyAttempts}
                  getRowKey={(att) => att.id}
                  ariaLabel="Tabel Riwayat Pengerjaan Ujian Saya"
                  mobilePrimaryTitle={(att) => att.examTitle}
                  mobilePrimarySubtitle={(att) =>
                    examById.get(att.examId)?.subject || 'Paket Ujian'
                  }
                  mobileStatus={(att): TableStatusBadge =>
                    att.status === 'submitted'
                      ? { label: 'Selesai', tone: 'emerald' }
                      : att.status === 'locked'
                        ? { label: 'Terkunci', tone: 'rose' }
                        : { label: 'Berjalan', tone: 'sky' }
                  }
                  mobileSecondaryFields={[
                    {
                      label: 'Durasi',
                      numeric: true,
                      value: (att) => formatDuration(att.elapsedSeconds),
                    },
                    {
                      label: 'Pelanggaran',
                      numeric: true,
                      value: (att) => (
                        <span
                          className={
                            att.violations.length > 0
                              ? 'text-rose-600 font-semibold'
                              : 'text-slate-600'
                          }
                        >
                          {att.violations.length}x
                        </span>
                      ),
                    },
                  ]}
                  mobileMetricLabel="Nilai Akhir"
                  mobileMetricValue={(att) => {
                    const matchedExam = examById.get(att.examId);
                    const canShowScore =
                      att.status === 'submitted' &&
                      (matchedExam?.security.showResultToStudent ?? true);
                    return canShowScore ? `${att.percentage}%` : 'Disembunyikan';
                  }}
                  tabletStickyHeader="Ujian"
                  tabletStickyCell={(att) => (
                    <div className="min-w-[175px] max-w-[230px]">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {att.examTitle}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {examById.get(att.examId)?.subject || 'Paket Ujian'}
                      </p>
                    </div>
                  )}
                  tabletColumns={[
                    {
                      id: 'status',
                      header: 'Status',
                      render: (att) => (
                        <PastelStatusPill
                          badge={
                            att.status === 'submitted'
                              ? { label: 'Selesai', tone: 'emerald' }
                              : att.status === 'locked'
                                ? { label: 'Terkunci', tone: 'rose' }
                                : { label: 'Berjalan', tone: 'sky' }
                          }
                        />
                      ),
                    },
                    {
                      id: 'duration',
                      header: 'Durasi',
                      numeric: true,
                      render: (att) => formatDuration(att.elapsedSeconds),
                    },
                    {
                      id: 'violations',
                      header: 'Pelanggaran',
                      align: 'right',
                      numeric: true,
                      render: (att) => (
                        <span
                          className={
                            att.violations.length > 0
                              ? 'text-rose-600 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {att.violations.length}x
                        </span>
                      ),
                    },
                    {
                      id: 'score',
                      header: 'Nilai',
                      align: 'right',
                      numeric: true,
                      render: (att) => {
                        const matchedExam = examById.get(att.examId);
                        const canShowScore =
                          att.status === 'submitted' &&
                          (matchedExam?.security.showResultToStudent ?? true);
                        return canShowScore ? (
                          <span className="font-semibold text-slate-900">
                            {att.percentage}%
                          </span>
                        ) : (
                          <span className="text-slate-400">Disembunyikan</span>
                        );
                      },
                    },
                  ]}
                  desktopColumns={[
                    {
                      id: 'exam',
                      header: 'Ujian',
                      render: (att) => (
                        <div>
                          <p className="font-semibold text-slate-900">{att.examTitle}</p>
                          {examById.get(att.examId)?.subject && (
                            <p className="text-xs text-slate-500">
                              {examById.get(att.examId)?.subject}
                            </p>
                          )}
                        </div>
                      ),
                    },
                    {
                      id: 'status',
                      header: 'Status',
                      render: (att) => (
                        <PastelStatusPill
                          badge={
                            att.status === 'submitted'
                              ? { label: 'Selesai', tone: 'emerald' }
                              : att.status === 'locked'
                                ? { label: 'Terkunci', tone: 'rose' }
                                : { label: 'Berjalan', tone: 'sky' }
                          }
                        />
                      ),
                    },
                    {
                      id: 'duration',
                      header: 'Durasi',
                      align: 'right',
                      numeric: true,
                      render: (att) => formatDuration(att.elapsedSeconds),
                    },
                    {
                      id: 'violations',
                      header: 'Pelanggaran',
                      align: 'right',
                      numeric: true,
                      render: (att) => (
                        <span
                          className={
                            att.violations.length > 0
                              ? 'text-rose-600 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {att.violations.length}x
                        </span>
                      ),
                    },
                    {
                      id: 'score',
                      header: 'Nilai',
                      align: 'right',
                      numeric: true,
                      render: (att) => {
                        const matchedExam = examById.get(att.examId);
                        const canShowScore =
                          att.status === 'submitted' &&
                          (matchedExam?.security.showResultToStudent ?? true);
                        return canShowScore ? (
                          <span className="font-semibold text-slate-900">
                            {att.percentage}%
                          </span>
                        ) : (
                          <span className="text-slate-400">Disembunyikan</span>
                        );
                      },
                    },
                  ]}
                  actions={[
                    {
                      id: 'review',
                      label: 'Detail Hasil',
                      tooltip: 'Lihat rincian hasil pengerjaan ujian',
                      icon: Eye,
                      hidden: (att) =>
                        att.status !== 'submitted' || !examById.get(att.examId),
                      onClick: (att) => {
                        const matchedExam = examById.get(att.examId);
                        if (matchedExam) handleOpenReview(att, matchedExam);
                      },
                    },
                  ]}
                />
            )}
            {myAttempts.length > PAGE_SIZE_HISTORY && (
              <PaginationBar
                embedded
                currentPage={safeHistoryPage}
                totalItems={myAttempts.length}
                pageSize={PAGE_SIZE_HISTORY}
                onPageChange={setHistoryPage}
                itemLabel="riwayat"
              />
            )}
          </section>
        )}
        </PageTransition>
      </main>

      {/* Pre-flight Verification Modal */}
      <AnimatedModal
        open={Boolean(preflightExam)}
        onClose={() => setPreflightExam(null)}
        maxWidthClass="max-w-md"
        panelClassName="bg-white rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/10 overflow-hidden"
        ariaLabel="Konfirmasi Masuk Ruang Ujian"
      >
        {preflightExam && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-slate-900">Konfirmasi Masuk Ruang Ujian</h3>
              <button
                type="button"
                onClick={() => setPreflightExam(null)}
                aria-label="Tutup modal konfirmasi ujian"
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
              <div>
                <p className="text-xs font-bold text-teal-700 uppercase">{preflightExam.subject}</p>
                <h4 className="text-base font-bold text-slate-900 mt-0.5">{preflightExam.title}</h4>
                <p className="text-[11px] font-semibold text-slate-500 mt-1 inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>Jadwal: {formatExamScheduleLabel(preflightExam)}</span>
                </p>
              </div>

              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5 text-xs text-amber-900">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Pakta Integritas Exam Browser
                </p>
                <ul className="list-disc pl-4 space-y-1 text-amber-800">
                  {preflightExam.security.requireFullscreen && (
                    <li>Mode layar penuh wajib aktif selama ujian berlangsung.</li>
                  )}
                  <li>
                    Kamera pengawas wajib aktif selama ujian; jika kamera mati atau lensa tertutup, ujian terkunci otomatis dan hanya Admin yang dapat meresetnya.
                  </li>
                  <li>Dilarang berpindah tab/aplikasi atau membuka DevTools.</li>
                  <li>
                    Mencapai {preflightExam.security.maxViolations}x pelanggaran akan mengunci sesi secara otomatis.
                  </li>
                </ul>
              </div>

              {/* Camera activation notice — requested only when entering exam */}
              <div className="p-3.5 rounded-xl border bg-teal-50/70 border-teal-200 flex items-start gap-3">
                <Camera className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-teal-950">
                    Kamera Aktif Saat Ujian Dimulai
                  </p>
                  <p className="text-[11px] text-teal-800 mt-0.5 leading-snug">
                    Izin kamera hanya diminta saat Anda menekan tombol{' '}
                    <span className="font-bold">Mulai Sekarang</span> dan masuk ke halaman soal ujian. Pastikan kamera siap dan izinkan akses saat diminta.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Token Akses Ujian
                </label>
                <input
                  type="text"
                  value={preflightToken}
                  onChange={(e) => setPreflightToken(e.target.value.toUpperCase())}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 outline-none font-mono font-bold tracking-widest text-sm uppercase"
                />
                {preflightError && (
                  <p className="text-xs font-semibold text-red-600 mt-1">{preflightError}</p>
                )}
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPreflightExam(null)}
                  className="min-h-[42px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPreflight}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Mulai Sekarang</span>
                </button>
              </div>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* Result Review Modal */}
      <AnimatedModal
        open={Boolean(reviewAttempt)}
        onClose={() => setReviewAttempt(null)}
        maxWidthClass="max-w-2xl"
        panelClassName="bg-white rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/10 overflow-hidden"
        ariaLabel="Laporan Hasil Ujian"
      >
        {reviewAttempt && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-slate-900">Laporan Hasil Ujian</h3>
                <p className="text-xs text-slate-500">{reviewAttempt.attempt.examTitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setReviewAttempt(null)}
                aria-label="Tutup laporan hasil ujian"
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
                <div className="p-4 rounded-xl bg-slate-900 text-white">
                  <p className="text-[10px] uppercase text-teal-300 font-bold">Nilai Akhir</p>
                  <p className="text-3xl font-black font-mono tabular-nums mt-1">
                    {reviewAttempt.exam?.security.showResultToStudent ?? true
                      ? `${reviewAttempt.attempt.percentage}%`
                      : '—'}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] uppercase text-slate-400 font-bold">Status Kelulusan</p>
                  <p
                    className={`text-sm font-extrabold mt-2 ${
                      reviewAttempt.attempt.passed ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    {reviewAttempt.attempt.passed ? 'LULUS KKM' : 'PERLU REMEDIAL'}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] uppercase text-slate-400 font-bold">Integritas</p>
                  <p className="text-sm font-mono font-bold tabular-nums text-slate-800 mt-2">
                    {reviewAttempt.attempt.violations.length} Pelanggaran
                  </p>
                </div>
              </div>

              {reviewAttempt.exam && reviewAttempt.exam.security.showResultToStudent && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Ringkasan Jawaban
                  </h4>
                  {reviewAttempt.exam.questions
                    .filter((q) => isQuestionActive(q))
                    .map((q, idx) => {
                      const rawAnswer = reviewAttempt.attempt.answers[q.id];
                      const userAnswerDisplay =
                        q.type === 'complex-multiple-choice' && rawAnswer
                          ? parseComplexAnswers(rawAnswer).join(', ') || 'Tidak dijawab'
                          : rawAnswer || 'Tidak dijawab';
                      const isCorrect = isQuestionAnswerCorrect(q, rawAnswer);
                      return (
                        <div
                          key={q.id}
                          className={`p-4 rounded-xl border text-xs space-y-1.5 ${
                            isCorrect
                              ? 'bg-emerald-50/60 border-emerald-200'
                              : 'bg-red-50/50 border-red-200'
                          }`}
                        >
                          <div className="font-bold text-slate-900 flex items-start gap-1.5">
                            <span className="shrink-0">{idx + 1}.</span>
                            <div className="flex-1 min-w-0">
                              <RichQuestionContent content={q.text} compact />
                            </div>
                          </div>
                          <div className="text-slate-700 flex flex-wrap items-center gap-1.5">
                            <span>Jawaban Anda:</span>
                            <span className="font-bold">
                              <RichInlineText content={userAnswerDisplay} />
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Kunci:</span>
                            <span className="font-bold text-emerald-700">
                              <RichInlineText content={formatCorrectAnswerLabel(q)} />
                            </span>
                          </div>
                          {q.explanation && (
                            <div className="text-slate-500 pt-1 border-t border-slate-200/60">
                              <RichQuestionContent content={q.explanation} compact />
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </>
        )}
      </AnimatedModal>

      <MobileBottomNav
        items={mobileNavItems}
        accent="indigo"
        ariaLabel="Navigasi utama siswa"
      />
    </div>
  );
});
