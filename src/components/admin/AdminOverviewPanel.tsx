import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  Camera,
  CheckCircle2,
  CircleDashed,
  Clock,
  Lock,
  Monitor,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { DatabaseStatus } from '../../store/useExamStore';
import {
  AuditLogEntry,
  Exam,
  ExamAttempt,
  GlobalSecurityConfig,
  ServerTrafficTelemetry,
  UserAccount,
} from '../../types';
import { getExamQuestionCount } from '../../utils/questionMeta';
import {
  DashboardAnalyticsCharts,
  StatusBreakdownCounts,
} from '../dashboard/DashboardAnalyticsCharts';
import { AdminStatsSummary, AdminTab, StudentActivityItem } from './adminTypes';

type OverviewStatusFilter =
  | 'all'
  | 'in_progress'
  | 'submitted'
  | 'not_started'
  | 'locked';

interface AdminOverviewPanelProps {
  currentUser: UserAccount;
  usersCount: number;
  exams: Exam[];
  attempts: ExamAttempt[];
  studentActivities: StudentActivityItem[];
  stats: AdminStatsSummary;
  auditLogs: AuditLogEntry[];
  globalConfig: GlobalSecurityConfig;
  dbStatus: DatabaseStatus;
  isRefreshing?: boolean;
  onSyncMysql: () => Promise<void>;
  onFetchTrafficTelemetry: (force?: boolean) => Promise<{
    ok: boolean;
    mode: 'mysql';
    telemetry?: ServerTrafficTelemetry;
    error?: string;
  }>;
  onNavigateTab: (tab: AdminTab) => void;
  onOpenActiveExamMonitor: () => void;
  onOpenAllStudentsMonitor: () => void;
}

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}j ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function getParticipantFilterStatus(
  item: StudentActivityItem,
): Exclude<OverviewStatusFilter, 'all'> {
  if (item.attempt?.status === 'locked') return 'locked';
  if (item.isInExam) return 'in_progress';
  if (item.attempt?.status === 'submitted') return 'submitted';
  return 'not_started';
}

function DualCodedSessionBadge({ item }: { item: StudentActivityItem }) {
  const status = getParticipantFilterStatus(item);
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
        <span>Selesai ({item.attempt?.percentage ?? 0}%)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200/80 whitespace-nowrap">
      <CircleDashed className="w-3 h-3 shrink-0" />
      <span>{item.isOnline ? 'Online · Belum Mulai' : 'Belum Mulai'}</span>
    </span>
  );
}

export const AdminOverviewPanel = memo(function AdminOverviewPanel({
  currentUser,
  usersCount,
  exams,
  attempts,
  studentActivities,
  stats,
  auditLogs,
  globalConfig,
  dbStatus,
  isRefreshing = false,
  onSyncMysql,
  onFetchTrafficTelemetry,
  onNavigateTab,
  onOpenActiveExamMonitor,
  onOpenAllStudentsMonitor,
}: AdminOverviewPanelProps) {
  const [telemetry, setTelemetry] = useState<ServerTrafficTelemetry | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(() => new Date().toISOString());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<OverviewStatusFilter>('all');

  const loadSnapshot = useCallback(
    async (force = false) => {
      setTelemetryLoading(true);
      try {
        const res = await onFetchTrafficTelemetry(force);
        if (res.ok && res.telemetry) {
          setTelemetry(res.telemetry);
        }
        setLastSyncedAt(new Date().toISOString());
      } finally {
        setTelemetryLoading(false);
      }
    },
    [onFetchTrafficTelemetry],
  );

  useEffect(() => {
    void loadSnapshot(false);
  }, [loadSnapshot]);

  const handleManualRefresh = useCallback(async () => {
    await Promise.all([loadSnapshot(true), onSyncMysql()]);
  }, [loadSnapshot, onSyncMysql]);

  const isBusy = telemetryLoading || isRefreshing;
  const maxConcurrent = globalConfig.maxConcurrentExamSessions ?? 500;
  const liveOnlineCount = telemetry ? telemetry.onlineUsers : stats.onlineStudentsCount;
  const liveInExamCount = telemetry ? telemetry.inProgressExams : stats.inProgressAttemptsCount;
  const capacityPct = Math.min(
    100,
    Math.round((liveInExamCount / Math.max(1, maxConcurrent)) * 100),
  );

  const loadMeta =
    telemetry?.loadLevel === 'high'
      ? { label: 'Beban Tinggi', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' }
      : telemetry?.loadLevel === 'elevated'
        ? { label: 'Beban Meningkat', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' }
        : { label: 'Sistem Normal', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };

  const scoreMetrics = useMemo(() => {
    const graded = attempts.filter((a) => a.status === 'submitted');
    if (graded.length === 0) {
      return { avgScore: 0, passRate: 0, gradedCount: 0 };
    }
    let total = 0;
    let passed = 0;
    for (const att of graded) {
      total += att.percentage;
      if (att.passed) passed += 1;
    }
    return {
      avgScore: Number((total / graded.length).toFixed(1)),
      passRate: Math.round((passed / graded.length) * 100),
      gradedCount: graded.length,
    };
  }, [attempts]);

  const statusBreakdown = useMemo<StatusBreakdownCounts>(() => {
    let submitted = 0;
    let inProgress = 0;
    let notStarted = 0;
    let locked = 0;
    for (const item of studentActivities) {
      const kind = getParticipantFilterStatus(item);
      if (kind === 'submitted') submitted += 1;
      else if (kind === 'in_progress') inProgress += 1;
      else if (kind === 'locked') locked += 1;
      else notStarted += 1;
    }
    return { submitted, inProgress, notStarted, locked };
  }, [studentActivities]);

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studentActivities.filter((item) => {
      const status = getParticipantFilterStatus(item);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        item.student.name,
        item.student.identifier,
        item.student.departmentOrClass,
        item.exam?.title ?? '',
        item.exam?.subject ?? '',
        item.attempt?.examTitle ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, statusFilter, studentActivities]);

  const visibleMonitoringRows = useMemo(
    () => filteredActivities.slice(0, 6),
    [filteredActivities],
  );
  const visibleLogs = useMemo(() => auditLogs.slice(0, 5), [auditLogs]);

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
    id: OverviewStatusFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Semua', count: studentActivities.length },
    { id: 'in_progress', label: 'Mengerjakan', count: statusBreakdown.inProgress },
    { id: 'submitted', label: 'Selesai', count: statusBreakdown.submitted },
    { id: 'not_started', label: 'Belum Mulai', count: statusBreakdown.notStarted },
    { id: 'locked', label: 'Terkunci', count: statusBreakdown.locked },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Clean Monitoring-Focused Welcome Header (Indigo Admin Theme) */}
      <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/80 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Mode Admin</span>
            </span>
            <span
              className={`font-semibold ${
                telemetry?.loadLevel === 'high'
                  ? 'text-rose-600'
                  : telemetry?.loadLevel === 'elevated'
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              {loadMeta.label}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-500">
              {dbStatus.mode === 'mysql'
                ? 'Basis Data MySQL'
                : dbStatus.mode === 'checking'
                  ? 'Memeriksa MySQL...'
                  : 'MySQL Tidak Terhubung'}
            </span>
            <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-500 font-mono tabular-nums hidden sm:inline">
              Sinkron{' '}
              {new Date(telemetry?.capturedAt || lastSyncedAt).toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>

          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight break-words">
              Selamat datang, {currentUser.name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {formattedDate} · Pantau kesiapan jadwal ujian, aktivitas peserta, dan integritas sesi CBT sekolah.
            </p>
          </div>
        </div>

        {/* Monitoring Utilities (No Data-Creation Actions) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0 w-full lg:w-auto">
          {stats.lockedAttempts.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigateTab('session_reset')}
              className="cursor-pointer w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{stats.lockedAttempts.length} Sesi Terkunci</span>
            </button>
          )}
          <button
            type="button"
            disabled={isBusy}
            aria-busy={isBusy}
            onClick={() => void handleManualRefresh()}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed text-slate-700 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
            <span>{isBusy ? 'Menyegarkan...' : 'Segarkan'}</span>
          </button>
        </div>
      </section>

      {/* 4 KPI Summary Cards (1 col mobile, 2 cols tablet, 4 cols desktop) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={onOpenAllStudentsMonitor}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-indigo-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Total Peserta Aktif
            </span>
            <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 inline-flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.siswaCount}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {liveOnlineCount} online
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate tabular-nums">
              {stats.activeUsers}/{usersCount} total akun aktif
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-600 transition-colors shrink-0" />
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenActiveExamMonitor}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-indigo-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Sesi Ujian Berlangsung
            </span>
            <span className="w-8 h-8 rounded-lg bg-sky-50 text-sky-600 inline-flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
              {liveInExamCount}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {stats.publishedExams} jadwal aktif
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate tabular-nums">
              Kapasitas terpakai {capacityPct}% ({maxConcurrent} maks)
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-600 transition-colors shrink-0" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('security')}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-indigo-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Bank Soal Tersedia
            </span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 inline-flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
              {stats.totalQuestionsCount}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {exams.length} paket
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate tabular-nums">
              {stats.draftExamsCount} draf · {stats.managedClassesCount} kelas binaan
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-600 transition-colors shrink-0" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('score_recap')}
          className="cursor-pointer min-w-0 group text-left bg-white rounded-xl border border-slate-200 hover:border-indigo-300 p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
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
              {scoreMetrics.gradedCount > 0 ? scoreMetrics.avgScore : '—'}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md font-mono tabular-nums">
              {scoreMetrics.passRate}% lulus
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2 flex items-center justify-between gap-2">
            <span className="truncate tabular-nums">
              Dari {scoreMetrics.gradedCount} sesi selesai dinilai
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-600 transition-colors shrink-0" />
          </p>
        </button>
      </div>

      {/* Interactive Recharts Analytics Visualizations */}
      <DashboardAnalyticsCharts
        role="admin"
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
              <Monitor className="w-4 h-4 text-indigo-600 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  Pemantauan Peserta &amp; Aktivitas Ujian
                </h2>
                <p className="text-xs text-slate-500 tabular-nums">
                  Menampilkan {visibleMonitoringRows.length} dari {filteredActivities.length} peserta yang sesuai filter
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenAllStudentsMonitor}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <span>Lihat Semua</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Search & Status Filter Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama peserta, NISN, kelas, atau ujian..."
                aria-label="Cari aktivitas peserta"
                className="w-full min-h-[40px] pl-9 pr-9 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-600 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 outline-none transition-colors"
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
              aria-label="Filter status peserta"
              className="flex flex-wrap items-center gap-1.5"
            >
              {filterTabs.map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`cursor-pointer min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono tabular-nums text-[10px] font-bold ${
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
              Tidak ada data peserta yang cocok dengan filter saat ini.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Reset Filter &amp; Pencarian
            </button>
          </div>
        ) : (
          <>
            {/* Mobile (< 640px): Clean Stacked Card-List */}
            <div className="sm:hidden divide-y divide-slate-100">
              {visibleMonitoringRows.map((item) => {
                const att = item.attempt;
                const answeredCount = att ? Object.keys(att.answers).length : 0;
                const totalQ = getExamQuestionCount(item.exam);
                const elapsedMins = att ? Math.floor(att.elapsedSeconds / 60) : 0;

                return (
                  <div key={`mob-mon-${item.student.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {item.student.name}
                        </p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {item.student.departmentOrClass} · {item.student.identifier}
                        </p>
                      </div>
                      <DualCodedSessionBadge item={item} />
                    </div>

                    <p className="text-xs text-slate-600 truncate">
                      {item.exam?.title || att?.examTitle || 'Belum memulai sesi ujian'}
                    </p>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums text-slate-500">
                        {att ? (
                          <>
                            <span>
                              {answeredCount}/{totalQ} soal
                            </span>
                            <span>·</span>
                            <span>{elapsedMins}m</span>
                          </>
                        ) : (
                          <span>Menunggu masuk sesi</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={
                          att?.status === 'locked'
                            ? () => onNavigateTab('session_reset')
                            : onOpenActiveExamMonitor
                        }
                        className="cursor-pointer min-h-[36px] px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                      >
                        <Monitor className="w-3.5 h-3.5" />
                        <span>{att?.status === 'locked' ? 'Buka Kunci' : 'Pantau'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tablet & Desktop (>= 640px): Clean Table */}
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
                  {visibleMonitoringRows.map((item) => {
                    const att = item.attempt;
                    const answeredCount = att ? Object.keys(att.answers).length : 0;
                    const totalQ = getExamQuestionCount(item.exam);
                    const elapsedMins = att ? Math.floor(att.elapsedSeconds / 60) : 0;

                    return (
                      <tr
                        key={`tbl-mon-${item.student.id}`}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3.5 px-4 lg:px-6 align-middle max-w-[220px]">
                          <p className="text-xs lg:text-[13px] font-semibold text-slate-900 truncate">
                            {item.student.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {item.student.departmentOrClass} · {item.student.identifier}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 lg:px-5 align-middle max-w-[240px]">
                          <p className="text-xs text-slate-700 truncate">
                            {item.exam?.title || att?.examTitle || 'Belum ada paket aktif'}
                          </p>
                          {item.exam && (
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              {item.exam.subject} · Token {item.exam.token}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 lg:px-5 align-middle whitespace-nowrap">
                          <DualCodedSessionBadge item={item} />
                        </td>
                        <td className="py-3.5 px-4 lg:px-5 align-middle text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          {att ? `${answeredCount}/${totalQ} soal` : '—'}
                        </td>
                        <td className="py-3.5 px-4 lg:px-5 align-middle text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          {att ? (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span>{elapsedMins} mnt</span>
                              {att.cameraStatus === 'active' && (
                                <Camera
                                  aria-label="Kamera pengawas aktif"
                                  className="w-3.5 h-3.5 text-emerald-600"
                                />
                              )}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3.5 px-4 lg:px-6 align-middle text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={
                              att?.status === 'locked'
                                ? () => onNavigateTab('session_reset')
                                : onOpenActiveExamMonitor
                            }
                            className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors"
                          >
                            <Monitor className="w-3.5 h-3.5" />
                            <span>{att?.status === 'locked' ? 'Buka Kunci' : 'Pantau'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Secondary Operational Row: Server Telemetry & System Audit Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 min-w-0 bg-white rounded-xl border border-slate-200 p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Server className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Kondisi Aktual Server
                </h3>
                <p className="text-xs text-slate-500">
                  {telemetry
                    ? 'Metrik runtime langsung dari server aplikasi'
                    : 'Konfigurasi kapasitas sesi dan keamanan aktif'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('traffic')}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap shrink-0"
            >
              <span>Kontrol Beban</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {telemetry ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 py-3 border-y border-slate-100">
                <div>
                  <p className="text-[11px] text-slate-500">Kapasitas Sesi</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {liveInExamCount}/{maxConcurrent}{' '}
                    <span className="text-[11px] font-normal text-slate-500">
                      ({capacityPct}%)
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Trafik Saat Ini</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {telemetry.rpsCurrent.toFixed(1)} req/s
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Latensi Server</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {telemetry.avgLatencyMs} ms{' '}
                    <span className="text-[11px] font-normal text-slate-500">
                      (P95: {telemetry.p95LatencyMs})
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Memori Proses</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {telemetry.memoryRssMb} MB
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Pool &amp; Cache</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {telemetry.mysqlPoolLimit} pool ·{' '}
                    <span
                      className={
                        telemetry.examCacheActive ? 'text-emerald-700' : 'text-slate-500'
                      }
                    >
                      {telemetry.examCacheActive ? 'Cache On' : 'Cache Off'}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Uptime Server</p>
                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {formatUptime(telemetry.uptimeSeconds)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                <span>Request 60d: {telemetry.requestsLast60s}</span>
                <span aria-hidden="true">·</span>
                <span>Antrean aktif: {telemetry.activeInFlight}</span>
                <span aria-hidden="true">·</span>
                <span className={telemetry.error5xxCount > 0 ? 'text-rose-600 font-bold' : ''}>
                  Error 5xx: {telemetry.error5xxCount}
                </span>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 py-3 border-y border-slate-100">
              <div>
                <p className="text-[11px] text-slate-500">Mode Basis Data</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">
                  {dbStatus.mode === 'mysql'
                    ? 'MySQL Server'
                    : dbStatus.mode === 'checking'
                      ? 'Memeriksa...'
                      : 'Tidak Terhubung'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Batas Sesi Aktif</p>
                <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {liveInExamCount}/{maxConcurrent} ({capacityPct}%)
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Interval Simpan</p>
                <p className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {globalConfig.progressSaveIntervalSeconds ?? 25} detik
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Snapshot Kamera</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">
                  {globalConfig.disableCameraSnapshotUpload ? 'Hemat Bandwidth' : 'Aktif'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Layar Penuh Wajib</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">
                  {globalConfig.enforceFullscreenDefault ? 'Wajib' : 'Opsional'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Pemeliharaan</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">
                  {globalConfig.maintenanceMode ? 'Aktif' : 'Nonaktif'}
                </p>
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 min-w-0 bg-white rounded-xl border border-slate-200 p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Timeline Log Keamanan Terbaru
              </h3>
              <p className="text-xs text-slate-500 truncate">
                5 aktivitas administrasi &amp; pengawasan terkini
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('audit')}
              className="cursor-pointer inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap shrink-0"
            >
              <span>Lihat Semua</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {visibleLogs.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
              Belum ada catatan aktivitas terbaru.
            </div>
          ) : (
            <ol className="relative space-y-3.5 before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
              {visibleLogs.map((log) => {
                const dotColor =
                  log.severity === 'critical'
                    ? 'bg-rose-600 ring-rose-100'
                    : log.severity === 'warning'
                      ? 'bg-amber-500 ring-amber-100'
                      : 'bg-indigo-600 ring-indigo-100';

                return (
                  <li key={log.id} className="relative pl-7">
                    <span
                      aria-hidden="true"
                      className={`absolute left-[5px] top-1.5 w-2.5 h-2.5 rounded-full ring-2 ${dotColor}`}
                    />
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {log.action}
                      </p>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {new Date(log.timestamp).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 truncate mt-0.5">
                      {log.actorName} · <span className="text-slate-400">{log.target}</span>
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
});

export default AdminOverviewPanel;
