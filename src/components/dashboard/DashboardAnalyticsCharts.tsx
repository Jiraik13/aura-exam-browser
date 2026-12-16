import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  CheckCircle2,
  CircleDashed,
  Clock,
  Lock,
  PieChart as PieChartIcon,
  TrendingUp,
} from 'lucide-react';
import { Exam, ExamAttempt } from '../../types';

export interface StatusBreakdownCounts {
  submitted: number;
  inProgress: number;
  notStarted: number;
  locked: number;
}

interface DashboardAnalyticsChartsProps {
  role: 'admin' | 'guru';
  exams: Exam[];
  attempts: ExamAttempt[];
  statusBreakdown: StatusBreakdownCounts;
  onSelectStatusFilter?: (
    status: 'all' | 'submitted' | 'in_progress' | 'not_started' | 'locked',
  ) => void;
}

interface ScoreChartDatum {
  label: string;
  fullLabel: string;
  avgScore: number;
  participants: number;
  passRate: number;
}

interface TrendChartDatum {
  label: string;
  fullLabel: string;
  peserta: number;
  avgScore: number;
  selesai: number;
}

interface DonutDatum {
  key: 'submitted' | 'in_progress' | 'not_started' | 'locked';
  name: string;
  value: number;
  color: string;
  badgeBg: string;
  textColor: string;
  percent: number;
}

function shortenLabel(text: string, maxLen = 13): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  payload?: Record<string, unknown>;
}

function ChartTooltipCard({
  active,
  payload,
  mode,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  mode: 'scores' | 'trend' | 'donut';
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload as Record<string, unknown> | undefined;
  if (!row) return null;

  if (mode === 'donut') {
    const item = row as unknown as DonutDatum;
    return (
      <div className="rounded-lg bg-white border border-slate-200 shadow-lg shadow-slate-900/10 px-3.5 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <span
            className="w-2.5 h-2.5 rounded-xs shrink-0"
            style={{ backgroundColor: item.color }}
          />
          <span>{item.name}</span>
        </div>
        <p className="font-mono tabular-nums text-slate-600 mt-1">
          {item.value} peserta ({item.percent}%)
        </p>
      </div>
    );
  }

  if (mode === 'scores') {
    const item = row as unknown as ScoreChartDatum;
    return (
      <div className="rounded-lg bg-white border border-slate-200 shadow-lg shadow-slate-900/10 px-3.5 py-2.5 text-xs space-y-1">
        <p className="font-bold text-slate-900">{item.fullLabel}</p>
        <div className="flex items-center justify-between gap-4 text-slate-600 font-mono tabular-nums">
          <span>Rata-Rata Nilai</span>
          <span className="font-bold text-slate-900">{item.avgScore}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-slate-600 font-mono tabular-nums">
          <span>Ketuntasan</span>
          <span className="font-bold text-emerald-700">{item.passRate}%</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-slate-500 font-mono tabular-nums">
          <span>Peserta Dinilai</span>
          <span>{item.participants} siswa</span>
        </div>
      </div>
    );
  }

  const item = row as unknown as TrendChartDatum;
  return (
    <div className="rounded-lg bg-white border border-slate-200 shadow-lg shadow-slate-900/10 px-3.5 py-2.5 text-xs space-y-1">
      <p className="font-bold text-slate-900">{item.fullLabel}</p>
      <div className="flex items-center justify-between gap-4 text-slate-600 font-mono tabular-nums">
        <span>Total Partisipasi</span>
        <span className="font-bold text-slate-900">{item.peserta} sesi</span>
      </div>
      <div className="flex items-center justify-between gap-4 text-slate-600 font-mono tabular-nums">
        <span>Selesai</span>
        <span className="font-bold text-emerald-700">{item.selesai} sesi</span>
      </div>
      <div className="flex items-center justify-between gap-4 text-slate-500 font-mono tabular-nums">
        <span>Rata-Rata Skor</span>
        <span>{item.avgScore > 0 ? item.avgScore : '—'}</span>
      </div>
    </div>
  );
}

const STATUS_ICON_MAP: Record<
  DonutDatum['key'],
  React.ComponentType<{ className?: string }>
> = {
  submitted: CheckCircle2,
  in_progress: Clock,
  not_started: CircleDashed,
  locked: Lock,
};

export const DashboardAnalyticsCharts = memo(function DashboardAnalyticsCharts({
  role,
  exams,
  attempts,
  statusBreakdown,
  onSelectStatusFilter,
}: DashboardAnalyticsChartsProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [chartTab, setChartTab] = useState<'scores' | 'trend'>('scores');
  const [scoreDimension, setScoreDimension] = useState<'subject' | 'class'>('subject');

  const accentPrimary = role === 'guru' ? '#059669' : '#4F46E5';
  const accentSecondary = role === 'guru' ? '#0D9488' : '#0284C7';
  const accentSoftBg = role === 'guru' ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700';

  const scoreBySubjectData = useMemo<ScoreChartDatum[]>(() => {
    const examById = new Map(exams.map((e) => [e.id, e]));
    const buckets = new Map<
      string,
      { totalScore: number; count: number; passedCount: number }
    >();

    for (const ex of exams) {
      if (!buckets.has(ex.subject)) {
        buckets.set(ex.subject, { totalScore: 0, count: 0, passedCount: 0 });
      }
    }

    for (const att of attempts) {
      if (att.status !== 'submitted' && att.percentage <= 0) continue;
      const ex = examById.get(att.examId);
      const subject = ex?.subject || 'Lainnya';
      const entry = buckets.get(subject) ?? { totalScore: 0, count: 0, passedCount: 0 };
      entry.totalScore += att.percentage;
      entry.count += 1;
      if (att.passed) entry.passedCount += 1;
      buckets.set(subject, entry);
    }

    return Array.from(buckets.entries())
      .map(([subject, stat]) => ({
        label: shortenLabel(subject, 12),
        fullLabel: subject,
        avgScore: stat.count > 0 ? Math.round(stat.totalScore / stat.count) : 0,
        participants: stat.count,
        passRate: stat.count > 0 ? Math.round((stat.passedCount / stat.count) * 100) : 0,
      }))
      .slice(0, 6);
  }, [attempts, exams]);

  const scoreByClassData = useMemo<ScoreChartDatum[]>(() => {
    const buckets = new Map<
      string,
      { totalScore: number; count: number; passedCount: number }
    >();

    for (const att of attempts) {
      if (att.status !== 'submitted' && att.percentage <= 0) continue;
      const cls = att.studentClass || 'Umum';
      const entry = buckets.get(cls) ?? { totalScore: 0, count: 0, passedCount: 0 };
      entry.totalScore += att.percentage;
      entry.count += 1;
      if (att.passed) entry.passedCount += 1;
      buckets.set(cls, entry);
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cls, stat]) => ({
        label: shortenLabel(cls, 11),
        fullLabel: cls,
        avgScore: stat.count > 0 ? Math.round(stat.totalScore / stat.count) : 0,
        participants: stat.count,
        passRate: stat.count > 0 ? Math.round((stat.passedCount / stat.count) * 100) : 0,
      }))
      .slice(0, 6);
  }, [attempts]);

  const trendData = useMemo<TrendChartDatum[]>(() => {
    const orderedExams = [...exams].sort((a, b) => {
      const da = a.scheduledDate || a.createdAt;
      const db = b.scheduledDate || b.createdAt;
      return da.localeCompare(db);
    });

    return orderedExams.slice(0, 6).map((ex) => {
      const examAttempts = attempts.filter((a) => a.examId === ex.id);
      const graded = examAttempts.filter((a) => a.status === 'submitted');
      const avgScore =
        graded.length > 0
          ? Math.round(graded.reduce((sum, a) => sum + a.percentage, 0) / graded.length)
          : 0;
      const shortDate = ex.scheduledDate
        ? new Date(`${ex.scheduledDate}T00:00:00`).toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
          })
        : shortenLabel(ex.subject, 8);

      return {
        label: `${shortenLabel(ex.subject, 7)} (${shortDate})`,
        fullLabel: `${ex.subject} · ${ex.title}`,
        peserta: examAttempts.length,
        avgScore,
        selesai: graded.length,
      };
    });
  }, [attempts, exams]);

  const activeScoreData =
    scoreDimension === 'subject' ? scoreBySubjectData : scoreByClassData;

  const donutTotal =
    statusBreakdown.submitted +
    statusBreakdown.inProgress +
    statusBreakdown.notStarted +
    statusBreakdown.locked;

  const donutData = useMemo<DonutDatum[]>(() => {
    const safeTotal = Math.max(1, donutTotal);
    const items: Array<Omit<DonutDatum, 'percent'>> = [
      {
        key: 'submitted',
        name: 'Selesai',
        value: statusBreakdown.submitted,
        color: '#059669',
        badgeBg: 'bg-emerald-50 border-emerald-200/80',
        textColor: 'text-emerald-700',
      },
      {
        key: 'in_progress',
        name: 'Sedang Mengerjakan',
        value: statusBreakdown.inProgress,
        color: '#0284C7',
        badgeBg: 'bg-sky-50 border-sky-200/80',
        textColor: 'text-sky-700',
      },
      {
        key: 'not_started',
        name: 'Belum Mulai',
        value: statusBreakdown.notStarted,
        color: '#94A3B8',
        badgeBg: 'bg-slate-100 border-slate-200/80',
        textColor: 'text-slate-700',
      },
      {
        key: 'locked',
        name: 'Terkunci',
        value: statusBreakdown.locked,
        color: '#E11D48',
        badgeBg: 'bg-rose-50 border-rose-200/80',
        textColor: 'text-rose-700',
      },
    ];

    return items.map((item) => ({
      ...item,
      percent: Math.round((item.value / safeTotal) * 100),
    }));
  }, [donutTotal, statusBreakdown]);

  const nonZeroDonutData = useMemo(
    () => donutData.filter((d) => d.value > 0),
    [donutData],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Chart 1 (7 Cols): Bar / Area Analytics */}
      <section className="lg:col-span-7 min-w-0 overflow-hidden bg-white rounded-xl border border-slate-200 p-4 sm:p-6 flex flex-col justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 ${accentSoftBg}`}
              >
                {chartTab === 'scores' ? (
                  <BarChart3 className="w-4 h-4" />
                ) : (
                  <TrendingUp className="w-4 h-4" />
                )}
              </span>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {chartTab === 'scores'
                  ? 'Distribusi Rata-Rata Nilai'
                  : 'Tren Partisipasi Sesi Ujian'}
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {chartTab === 'scores'
                ? scoreDimension === 'subject'
                  ? 'Perbandingan rata-rata skor peserta per mata pelajaran'
                  : 'Perbandingan rata-rata skor peserta per kelas'
                : 'Jumlah peserta dan capaian selesai pada setiap jadwal ujian'}
            </p>
          </div>

          {/* Interactive Chart Mode Switch */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {chartTab === 'scores' && (
              <div
                role="group"
                aria-label="Kelompokkan nilai"
                className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold"
              >
                <button
                  type="button"
                  onClick={() => setScoreDimension('subject')}
                  className={`cursor-pointer px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                    scoreDimension === 'subject'
                      ? 'bg-white text-slate-900 border border-slate-200/80'
                      : 'text-slate-500 hover:text-slate-800 border border-transparent'
                  }`}
                >
                  Per Mapel
                </button>
                <button
                  type="button"
                  onClick={() => setScoreDimension('class')}
                  className={`cursor-pointer px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                    scoreDimension === 'class'
                      ? 'bg-white text-slate-900 border border-slate-200/80'
                      : 'text-slate-500 hover:text-slate-800 border border-transparent'
                  }`}
                >
                  Per Kelas
                </button>
              </div>
            )}

            <div
              role="tablist"
              aria-label="Jenis grafik"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold"
            >
              <button
                type="button"
                role="tab"
                aria-selected={chartTab === 'scores'}
                onClick={() => setChartTab('scores')}
                className={`cursor-pointer px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                  chartTab === 'scores'
                    ? 'bg-white text-slate-900 border border-slate-200/80'
                    : 'text-slate-500 hover:text-slate-800 border border-transparent'
                }`}
              >
                Nilai
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartTab === 'trend'}
                onClick={() => setChartTab('trend')}
                className={`cursor-pointer px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                  chartTab === 'trend'
                    ? 'bg-white text-slate-900 border border-slate-200/80'
                    : 'text-slate-500 hover:text-slate-800 border border-transparent'
                }`}
              >
                Partisipasi
              </button>
            </div>
          </div>
        </div>

        <div className="w-full h-[250px] sm:h-[270px] min-w-0 overflow-hidden">
          {chartTab === 'scores' ? (
            activeScoreData.length === 0 ? (
              <div className="h-full rounded-xl border border-dashed border-slate-200 bg-slate-50/70 flex items-center justify-center text-xs text-slate-500 px-4 text-center">
                Belum ada nilai ujian yang terkumpul untuk ditampilkan.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activeScoreData}
                  margin={{ top: 10, right: 12, left: -18, bottom: 4 }}
                  barCategoryGap="24%"
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#64748B', fontSize: 11, fontWeight: 500 }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    content={<ChartTooltipCard mode="scores" />}
                  />
                  <Bar
                    dataKey="avgScore"
                    name="Rata-Rata Nilai"
                    fill={accentPrimary}
                    radius={[8, 8, 0, 0]}
                    maxBarSize={44}
                    isAnimationActive={!prefersReducedMotion}
                  />
                  <Bar
                    dataKey="passRate"
                    name="Ketuntasan (%)"
                    fill={accentSecondary}
                    fillOpacity={0.35}
                    radius={[8, 8, 0, 0]}
                    maxBarSize={44}
                    isAnimationActive={!prefersReducedMotion}
                  />
                </BarChart>
              </ResponsiveContainer>
            )
          ) : trendData.length === 0 ? (
            <div className="h-full rounded-xl border border-dashed border-slate-200 bg-slate-50/70 flex items-center justify-center text-xs text-slate-500 px-4 text-center">
              Belum ada jadwal ujian untuk menampilkan tren partisipasi.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trendData}
                margin={{ top: 10, right: 12, left: -18, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="auraParticipantsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={accentPrimary} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={accentPrimary} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="auraSubmittedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748B', fontSize: 11, fontWeight: 500 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<ChartTooltipCard mode="trend" />} />
                <Area
                  type="monotone"
                  dataKey="peserta"
                  name="Total Partisipasi"
                  stroke={accentPrimary}
                  strokeWidth={2.2}
                  fill="url(#auraParticipantsFill)"
                  isAnimationActive={!prefersReducedMotion}
                />
                <Area
                  type="monotone"
                  dataKey="selesai"
                  name="Selesai"
                  stroke="#059669"
                  strokeWidth={2}
                  fill="url(#auraSubmittedFill)"
                  isAnimationActive={!prefersReducedMotion}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Chart Footer Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
          {chartTab === 'scores' ? (
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: accentPrimary }}
                />
                <span>Rata-Rata Nilai (0–100)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0 opacity-45"
                  style={{ backgroundColor: accentSecondary }}
                />
                <span>Persentase Lulus KKM (%)</span>
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: accentPrimary }}
                />
                <span>Total Peserta Mengikuti</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 shrink-0" />
                <span>Sesi Selesai Dikumpulkan</span>
              </span>
            </div>
          )}
          <span className="font-mono tabular-nums text-slate-400">
            {attempts.length} sesi tercatat
          </span>
        </div>
      </section>

      {/* Chart 2 (5 Cols): Donut Chart Status Pengerjaan */}
      <section className="lg:col-span-5 min-w-0 overflow-hidden bg-white rounded-xl border border-slate-200 p-4 sm:p-6 flex flex-col justify-between gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 ${accentSoftBg}`}
              >
                <PieChartIcon className="w-4 h-4" />
              </span>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Proporsi Status Ujian
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Sebaran kondisi pengerjaan seluruh peserta saat ini
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 lg:grid-cols-12 items-center gap-4">
          <div className="sm:col-span-5 lg:col-span-12 xl:col-span-5 relative h-[190px] min-w-0 overflow-hidden">
            {donutTotal === 0 ? (
              <div className="h-full rounded-xl border border-dashed border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
                Belum ada data
              </div>
            ) : (
              <>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={nonZeroDonutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={3}
                      strokeWidth={0}
                      isAnimationActive={!prefersReducedMotion}
                    >
                      {nonZeroDonutData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltipCard mode="donut" />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 leading-none">
                    {donutTotal}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mt-1">
                    Total Sesi
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Dual-Coded Interactive Status Legend */}
          <div className="sm:col-span-7 lg:col-span-12 xl:col-span-7 space-y-2 min-w-0">
            {donutData.map((item) => {
              const Icon = STATUS_ICON_MAP[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectStatusFilter?.(item.key)}
                  className={`w-full px-3 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 ${
                    role === 'guru' ? 'focus-visible:ring-emerald-600' : 'focus-visible:ring-indigo-600'
                  } ${
                    onSelectStatusFilter
                      ? 'cursor-pointer hover:border-slate-300 hover:bg-slate-50/90'
                      : 'cursor-default'
                  } border-slate-200/80 bg-slate-50/40`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${item.textColor}`} />
                    <span className="text-xs font-semibold text-slate-700 truncate">
                      {item.name}
                    </span>
                  </span>

                  <span className="inline-flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-xs">
                    <span className="font-bold text-slate-900">{item.value}</span>
                    <span className="text-[11px] text-slate-400 w-9 text-right">
                      {item.percent}%
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
          Klik kategori status untuk memfilter tabel pemantauan peserta di bawah.
        </p>
      </section>
    </div>
  );
});

export default DashboardAnalyticsCharts;
