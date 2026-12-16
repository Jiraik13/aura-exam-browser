import React, { memo, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  CheckCircle2,
  CircleDashed,
  Clock,
  Lock,
  Monitor,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Exam, ExamAttempt, UserAccount } from '../../types';
import {
  EXAM_LIFECYCLE_META,
  formatExamScheduleLabel,
  getExamLifecycleStatus,
} from '../../utils/examSchedule';
import { getExamQuestionCount } from '../../utils/questionMeta';
import {
  DashboardAnalyticsCharts,
  StatusBreakdownCounts,
} from '../dashboard/DashboardAnalyticsCharts';

type TeacherMonitorFilter =
  | 'all'
  | 'in_progress'
  | 'submitted'
  | 'not_started'
  | 'locked';

interface TeacherActivityRow {
  id: string;
  studentName: string;
  studentIdentifier: string;
  studentClass: string;
  examTitle: string;
  subject: string;
  status: Exclude<TeacherMonitorFilter, 'all'>;
  answeredCount: number;
  totalQuestions: number;
  percentage: number;
  elapsedMinutes: number;
}

interface TeacherOverviewPanelProps {
  currentUser: UserAccount;
  exams: Exam[];
  attempts: ExamAttempt[];
  students?: UserAccount[];
  onNavigateExams: (filter?: 'all' | 'mine' | 'others') => void;
  onNavigateProctoring: () => void;
  onNavigateScoreRecap: () => void;
  onManageQuestions: (examId: string) => void;
}

function DualCodedAttemptBadge({
  status,
  percentage,
}: {
  status: Exclude<TeacherMonitorFilter, 'all'>;
  percentage: number;
}) {
  if (status === 'locked') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80 whitespace-nowrap">
        <Lock className="w-3 h-3 shrink-0" />
        <span>Terkunci</span>
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200/80 whitespace-nowrap">
        <Clock className="w-3 h-3 shrink-0" />
        <span>Mengerjakan</span>
      </span>
    );
  }
  if (status === 'submitted') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>Selesai ({percentage}%)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200/80 whitespace-nowrap">
      <CircleDashed className="w-3 h-3 shrink-0" />
      <span>Belum Mulai</span>
    </span>
  );
}

export const TeacherOverviewPanel = memo(function TeacherOverviewPanel({
  currentUser,
  exams,
  attempts,
  students = [],
  onNavigateExams,
  onNavigateProctoring,
  onNavigateScoreRecap,
  onManageQuestions,
}: TeacherOverviewPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<TeacherMonitorFilter>('all');

  const stats = useMemo(() => {
    let myExams = 0;
    let activeExams = 0;
    let totalQuestions = 0;
    let myQuestions = 0;

    for (const ex of exams) {
      const qCount = getExamQuestionCount(ex);
      totalQuestions += qCount;
      if (ex.createdBy === currentUser.id) {
        myExams += 1;
        myQuestions += qCount;
      }
      if (getExamLifecycleStatus(ex) === 'ongoing') activeExams += 1;
    }

    let inProgress = 0;
    let submitted = 0;
    let locked = 0;
    let gradedSum = 0;
    let passedCount = 0;
    const uniqueStudents = new Set<string>();

    for (const att of attempts) {
      uniqueStudents.add(att.studentId);
      if (att.status === 'in_progress') inProgress += 1;
      else if (att.status === 'submitted') {
        submitted += 1;
        gradedSum += att.percentage;
        if (att.passed) passedCount += 1;
      } else if (att.status === 'locked') {
        locked += 1;
      }
    }

    const totalParticipants = Math.max(uniqueStudents.size, students.length);
    const avgScore = submitted > 0 ? Number((gradedSum / submitted).toFixed(1)) : 0;
    const passRate = submitted > 0 ? Math.round((passedCount / submitted) * 100) : 0;

    return {
      totalExams: exams.length,
      myExams,
      activeExams,
      totalQuestions,
      myQuestions,
      totalParticipants,
      totalAttempts: attempts.length,
      inProgress,
      submitted,
      locked,
      avgScore,
      passRate,
    };
  }, [attempts, currentUser.id, exams, students.length]);

  const activityRows = useMemo<TeacherActivityRow[]>(() => {
    const examById = new Map(exams.map((e) => [e.id, e]));
    const rows: TeacherActivityRow[] = [];
    const seenStudentIds = new Set<string>();

    for (const att of attempts) {
      seenStudentIds.add(att.studentId);
      const ex = examById.get(att.examId);
      const status: Exclude<TeacherMonitorFilter, 'all'> =
        att.status === 'locked'
          ? 'locked'
          : att.status === 'in_progress'
            ? 'in_progress'
            : 'submitted';

      rows.push({
        id: att.id,
        studentName: att.studentName,
        studentIdentifier: att.studentIdentifier,
        studentClass: att.studentClass,
        examTitle: att.examTitle,
        subject: ex?.subject || 'Ujian',
        status,
        answeredCount: Object.keys(att.answers).length,
        totalQuestions: getExamQuestionCount(ex),
        percentage: att.percentage,
        elapsedMinutes: Math.floor(att.elapsedSeconds / 60),
      });
    }

    for (const st of students) {
      if (st.role !== 'siswa' || seenStudentIds.has(st.id)) continue;
      rows.push({
        id: `not-started-${st.id}`,
        studentName: st.name,
        studentIdentifier: st.identifier,
        studentClass: st.departmentOrClass,
        examTitle: 'Menunggu peserta memulai sesi ujian',
        subject: 'Terjadwal',
        status: 'not_started',
        answeredCount: 0,
        totalQuestions: 0,
        percentage: 0,
        elapsedMinutes: 0,
      });
    }

    const priority: Record<Exclude<TeacherMonitorFilter, 'all'>, number> = {
      locked: 0,
      in_progress: 1,
      not_started: 2,
      submitted: 3,
    };

    return rows.sort((a, b) => {
      if (priority[a.status] !== priority[b.status]) {
        return priority[a.status] - priority[b.status];
      }
      return a.studentName.localeCompare(b.studentName);
    });
  }, [attempts, exams, students]);

  const statusBreakdown = useMemo<StatusBreakdownCounts>(() => {
    let submitted = 0;
    let inProgress = 0;
    let notStarted = 0;
    let locked = 0;
    for (const row of activityRows) {
      if (row.status === 'submitted') submitted += 1;
      else if (row.status === 'in_progress') inProgress += 1;
      else if (row.status === 'locked') locked += 1;
      else notStarted += 1;
    }
    return { submitted, inProgress, notStarted, locked };
  }, [activityRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activityRows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = `${row.studentName} ${row.studentIdentifier} ${row.studentClass} ${row.examTitle} ${row.subject}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [activityRows, searchQuery, statusFilter]);

  const visibleMonitoringRows = useMemo(() => filteredRows.slice(0, 6), [filteredRows]);
  const recentExams = useMemo(() => exams.slice(0, 5), [exams]);

  const formattedDate = useMemo(
    () =>
      new Date().toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    [],
  );

  const filterTabs: Array<{
    id: TeacherMonitorFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Semua', count: activityRows.length },
    { id: 'in_progress', label: 'Mengerjakan', count: statusBreakdown.inProgress },
    { id: 'submitted', label: 'Selesai', count: statusBreakdown.submitted },
    { id: 'not_started', label: 'Belum Mulai', count: statusBreakdown.notStarted },
    { id: 'locked', label: 'Terkunci', count: statusBreakdown.locked },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Clean Monitoring-Focused Welcome Header (Emerald Guru Theme) */}
      <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-semibold">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Mode Guru / Pengawas</span>
          </span>
          <span className="text-slate-500 truncate">{currentUser.departmentOrClass}</span>
          {currentUser.assignedClasses && currentUser.assignedClasses.length > 0 && (
            <>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-500 font-mono tabular-nums hidden sm:inline">
                {currentUser.assignedClasses.length} kelas binaan
              </span>
            </>
          )}
        </div>

        <div className="min-w-0">
          <h1 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight break-words">
            Selamat datang, {currentUser.name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {formattedDate} · Pantau sesi ujian berlangsung, progres peserta kelas binaan, dan rekap hasil evaluasi.
          </p>
        </div>
      </section>

      {/* 4 KPI Summary Cards (1 col mobile, 2 cols tablet, 4 cols desktop) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={onNavigateProctoring}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-emerald-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Total Peserta Aktif
            </span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 inline-flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.totalParticipants}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {stats.totalAttempts} sesi
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate tabular-nums">
              {stats.submitted} selesai · {stats.locked} terkunci
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-600 transition-colors shrink-0" />
          </p>
        </button>

        <button
          type="button"
          onClick={onNavigateProctoring}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-emerald-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Sesi Ujian Berlangsung
            </span>
            <span className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 inline-flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.inProgress}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {stats.activeExams} paket aktif
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate">
              {stats.locked > 0
                ? `${stats.locked} sesi butuh tinjauan`
                : 'Semua sesi berlangsung lancar'}
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-600 transition-colors shrink-0" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateExams('mine')}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-emerald-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Bank Soal Tersedia
            </span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 inline-flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.totalQuestions}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {stats.myExams} ujian saya
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate tabular-nums">
              {stats.myQuestions} soal milik Anda · {stats.totalExams} total paket
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-600 transition-colors shrink-0" />
          </p>
        </button>

        <button
          type="button"
          onClick={onNavigateScoreRecap}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-emerald-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Rata-Rata Nilai
            </span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 inline-flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.submitted > 0 ? stats.avgScore : '—'}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {stats.passRate}% lulus
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate tabular-nums">
              Ketuntasan dari {stats.submitted} sesi selesai
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-600 transition-colors shrink-0" />
          </p>
        </button>
      </div>

      {/* Interactive Recharts Analytics Visualizations */}
      <DashboardAnalyticsCharts
        role="guru"
        exams={exams}
        attempts={attempts}
        statusBreakdown={statusBreakdown}
        onSelectStatusFilter={(status) => setStatusFilter(status)}
      />

      {/* Interactive Monitoring & Recent Activity Table */}
      <section className="min-w-0 bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Monitor className="w-4 h-4 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  Monitoring &amp; Aktivitas Peserta Terbaru
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  Menampilkan {visibleMonitoringRows.length} dari {filteredRows.length} catatan aktivitas
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onNavigateProctoring}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <span>Lihat Semua</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama siswa, kelas, atau mata ujian..."
                aria-label="Cari aktivitas peserta ujian"
                className="w-full min-h-[40px] pl-9 pr-9 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-emerald-600 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filter status pengerjaan"
              className="flex flex-wrap items-center gap-1.5"
            >
              {filterTabs.map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`cursor-pointer min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[10px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-white text-slate-600 border border-slate-200/80'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {visibleMonitoringRows.length === 0 ? (
          <div className="py-10 px-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              Tidak ada aktivitas peserta yang cocok dengan filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
            >
              Reset Filter &amp; Pencarian
            </button>
          </div>
        ) : (
          <>
            {/* Mobile (< 640px) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {visibleMonitoringRows.map((row) => (
                <div key={`t-mob-${row.id}`} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {row.studentName}
                      </p>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {row.studentClass} · {row.studentIdentifier}
                      </p>
                    </div>
                    <DualCodedAttemptBadge
                      status={row.status}
                      percentage={row.percentage}
                    />
                  </div>
                  <p className="text-xs text-slate-600 truncate">{row.examTitle}</p>
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {row.status === 'not_started'
                        ? 'Menunggu masuk ujian'
                        : `${row.answeredCount}/${row.totalQuestions} soal · ${row.elapsedMinutes}m`}
                    </span>
                    <button
                      type="button"
                      onClick={onNavigateProctoring}
                      className="cursor-pointer min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>Monitoring</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Tablet & Desktop (>= 640px) */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="bg-slate-50/90 border-b border-slate-200">
                  <tr>
                    <th
                      scope="col"
                      className="py-3 px-4 lg:px-6 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                    >
                      Peserta
                    </th>
                    <th
                      scope="col"
                      className="py-3 px-4 lg:px-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                    >
                      Paket Ujian
                    </th>
                    <th
                      scope="col"
                      className="py-3 px-4 lg:px-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="py-3 px-4 lg:px-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                    >
                      Progres
                    </th>
                    <th
                      scope="col"
                      className="py-3 px-4 lg:px-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                    >
                      Durasi
                    </th>
                    <th
                      scope="col"
                      className="py-3 px-4 lg:px-6 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                    >
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/75">
                  {visibleMonitoringRows.map((row) => (
                    <tr
                      key={`t-tbl-${row.id}`}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-4 lg:px-6 align-middle max-w-[220px]">
                        <p className="text-xs lg:text-[13px] font-semibold text-slate-900 truncate">
                          {row.studentName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {row.studentClass} · {row.studentIdentifier}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 lg:px-5 align-middle max-w-[240px]">
                        <p className="text-xs text-slate-700 truncate">{row.examTitle}</p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {row.subject}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 lg:px-5 align-middle whitespace-nowrap">
                        <DualCodedAttemptBadge
                          status={row.status}
                          percentage={row.percentage}
                        />
                      </td>
                      <td className="py-3.5 px-4 lg:px-5 align-middle text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {row.status === 'not_started'
                          ? '—'
                          : `${row.answeredCount}/${row.totalQuestions} soal`}
                      </td>
                      <td className="py-3.5 px-4 lg:px-5 align-middle text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {row.status === 'not_started' ? '—' : `${row.elapsedMinutes} mnt`}
                      </td>
                      <td className="py-3.5 px-4 lg:px-6 align-middle text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={onNavigateProctoring}
                          className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 hover:bg-emerald-50 transition-colors"
                        >
                          <Monitor className="w-3.5 h-3.5" />
                          <span>Pantau</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Quick Exam Packages Overview */}
      <section className="min-w-0 bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              Paket Ujian Terbaru
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              Akses cepat pengelolaan bank soal dan jadwal ujian Anda
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateExams('all')}
            className="cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
          >
            <span>Lihat Semua</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentExams.length === 0 ? (
          <div className="py-10 px-6 text-center text-sm text-slate-500">
            Belum ada paket ujian yang tersedia. Buka menu Paket Ujian untuk membuat paket dan bank soal baru.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentExams.map((exam) => {
              const lifecycle = getExamLifecycleStatus(exam);
              const meta = EXAM_LIFECYCLE_META[lifecycle];
              const qCount = getExamQuestionCount(exam);
              return (
                <div
                  key={exam.id}
                  className="px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {exam.title}
                      </p>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 break-words">
                      {exam.subject} · {exam.targetClasses.join(', ')} ·{' '}
                      <span className="font-mono tabular-nums">{qCount} soal</span> ·{' '}
                      {formatExamScheduleLabel(exam)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onManageQuestions(exam.id)}
                    className="cursor-pointer min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-700 text-xs font-semibold text-slate-700 transition-colors shrink-0 self-start sm:self-center"
                  >
                    Kelola Soal
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
});

export default TeacherOverviewPanel;
