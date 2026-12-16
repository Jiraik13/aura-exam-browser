import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Gauge,
  RefreshCw,
  Server,
  Sliders,
  Users,
  Zap,
} from 'lucide-react';
import { useDebouncedCallback } from '../../hooks/useDebounce';
import { DatabaseStatus } from '../../store/useExamStore';
import { GlobalSecurityConfig, ServerTrafficTelemetry } from '../../types';
import { ViewSkeleton } from '../ui/ViewSkeleton';

interface AdminTrafficPanelProps {
  globalConfig: GlobalSecurityConfig;
  dbMode: DatabaseStatus['mode'];
  fallbackInExam: number;
  fallbackOnline: number;
  onUpdateGlobalConfig: (patch: Partial<GlobalSecurityConfig>) => void;
  onFetchTrafficTelemetry: (force?: boolean) => Promise<{
    ok: boolean;
    mode: 'mysql' | 'local';
    telemetry?: ServerTrafficTelemetry;
    error?: string;
  }>;
  onShowToast: (msg: string) => void;
}

export const AdminTrafficPanel = memo(function AdminTrafficPanel({
  globalConfig,
  dbMode,
  fallbackInExam,
  fallbackOnline,
  onUpdateGlobalConfig,
  onFetchTrafficTelemetry,
  onShowToast,
}: AdminTrafficPanelProps) {
  // Polling state isolated locally so 5-second refreshes only re-render this panel
  const [telemetry, setTelemetry] = useState<ServerTrafficTelemetry | null>(null);
  const [telemetryMode, setTelemetryMode] = useState<'mysql' | 'local'>(
    dbMode === 'mysql' ? 'mysql' : 'local',
  );
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [autoRefreshTraffic, setAutoRefreshTraffic] = useState(true);

  const loadTrafficTelemetry = useCallback(
    async (force = false) => {
      setTelemetryLoading(true);
      setTelemetryError(null);
      try {
        const res = await onFetchTrafficTelemetry(force);
        setTelemetryMode(res.mode);
        if (!res.ok) {
          setTelemetryError(res.error || 'Gagal memuat data trafik server.');
          return;
        }
        if (res.telemetry) {
          setTelemetry(res.telemetry);
        }
      } finally {
        setTelemetryLoading(false);
      }
    },
    [onFetchTrafficTelemetry],
  );

  useEffect(() => {
    void loadTrafficTelemetry(false);
    if (!autoRefreshTraffic) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadTrafficTelemetry(false);
      }
    }, 5000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadTrafficTelemetry(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [autoRefreshTraffic, loadTrafficTelemetry]);

  const [draftSliders, setDraftSliders] = useState({
    maxConcurrentExamSessions: globalConfig.maxConcurrentExamSessions ?? 500,
    apiWriteRateLimitPer10s: globalConfig.apiWriteRateLimitPer10s ?? 120,
    loginRateLimitPerMin: globalConfig.loginRateLimitPerMin ?? 30,
    progressSaveIntervalSeconds: globalConfig.progressSaveIntervalSeconds ?? 25,
  });

  useEffect(() => {
    setDraftSliders({
      maxConcurrentExamSessions: globalConfig.maxConcurrentExamSessions ?? 500,
      apiWriteRateLimitPer10s: globalConfig.apiWriteRateLimitPer10s ?? 120,
      loginRateLimitPerMin: globalConfig.loginRateLimitPerMin ?? 30,
      progressSaveIntervalSeconds: globalConfig.progressSaveIntervalSeconds ?? 25,
    });
  }, [
    globalConfig.maxConcurrentExamSessions,
    globalConfig.apiWriteRateLimitPer10s,
    globalConfig.loginRateLimitPerMin,
    globalConfig.progressSaveIntervalSeconds,
  ]);

  const { debounced: debouncedCommitConfig } = useDebouncedCallback(
    (patch: Partial<GlobalSecurityConfig>) => {
      onUpdateGlobalConfig(patch);
    },
    400,
  );

  const handleSliderChange = (patch: Partial<typeof draftSliders>) => {
    setDraftSliders((prev) => ({ ...prev, ...patch }));
    debouncedCommitConfig(patch);
  };

  const maxConcurrent = draftSliders.maxConcurrentExamSessions;
  const apiRateLimit = draftSliders.apiWriteRateLimitPer10s;
  const loginRateLimit = draftSliders.loginRateLimitPerMin;
  const saveIntervalSec = draftSliders.progressSaveIntervalSeconds;
  const disableSnapUpload = Boolean(globalConfig.disableCameraSnapshotUpload);
  const shedReads = Boolean(globalConfig.shedNonEssentialReads);

  const activeInExam = telemetry ? telemetry.inProgressExams : fallbackInExam;
  const onlineTotal = telemetry ? telemetry.onlineUsers : fallbackOnline;
  const capacityPct = Math.min(
    100,
    Math.round((activeInExam / Math.max(1, maxConcurrent)) * 100),
  );
  const loadLevel: 'normal' | 'elevated' | 'high' = telemetry
    ? telemetry.loadLevel
    : capacityPct >= 85
      ? 'high'
      : capacityPct >= 60
        ? 'elevated'
        : 'normal';

  const historyPoints = telemetry?.recentHistory ?? [];
  const maxRpsChart = Math.max(10, ...historyPoints.map((p) => p.rps));

  const applyPreset = (preset: 'normal' | 'mass' | 'emergency') => {
    if (preset === 'normal') {
      onUpdateGlobalConfig({
        maxConcurrentExamSessions: 500,
        apiWriteRateLimitPer10s: 120,
        loginRateLimitPerMin: 30,
        progressSaveIntervalSeconds: 25,
        disableCameraSnapshotUpload: false,
        shedNonEssentialReads: false,
      });
      onShowToast('Preset Mode Normal (< 200 user) diterapkan.');
    } else if (preset === 'mass') {
      onUpdateGlobalConfig({
        maxConcurrentExamSessions: 650,
        apiWriteRateLimitPer10s: 200,
        loginRateLimitPerMin: 60,
        progressSaveIntervalSeconds: 45,
        disableCameraSnapshotUpload: true,
        shedNonEssentialReads: false,
      });
      onShowToast('Preset Mode Ujian Massal (400–600 user) diterapkan.');
    } else {
      onUpdateGlobalConfig({
        maxConcurrentExamSessions: 400,
        apiWriteRateLimitPer10s: 80,
        loginRateLimitPerMin: 20,
        progressSaveIntervalSeconds: 60,
        disableCameraSnapshotUpload: true,
        shedNonEssentialReads: true,
      });
      onShowToast('Preset Mode Darurat Hemat Beban diaktifkan!');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`p-2.5 rounded-lg border shrink-0 ${
              loadLevel === 'high'
                ? 'bg-red-50 border-red-200 text-red-700'
                : loadLevel === 'elevated'
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            <Gauge className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                Monitor Trafik &amp; Kontrol Beban Server
              </h2>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                  loadLevel === 'high'
                    ? 'bg-red-100 text-red-800'
                    : loadLevel === 'elevated'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                Beban{' '}
                {loadLevel === 'high'
                  ? 'Tinggi'
                  : loadLevel === 'elevated'
                    ? 'Padat'
                    : 'Normal'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Pantau request per detik, latensi API, kapasitas peserta ujian serentak, serta atur pembatasan beban secara langsung tanpa restart server.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefreshTraffic((v) => !v)}
            className={`px-3 py-2 min-h-[40px] rounded-lg text-xs font-semibold border transition-colors ${
              autoRefreshTraffic
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            Auto-Refresh 5d: {autoRefreshTraffic ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            disabled={telemetryLoading}
            aria-busy={telemetryLoading}
            onClick={() => void loadTrafficTelemetry(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-semibold"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${telemetryLoading ? 'animate-spin' : ''}`}
            />
            <span>{telemetryLoading ? 'Memuat...' : 'Segarkan'}</span>
          </button>
        </div>
      </div>

      {telemetryMode === 'local' && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Mode Preview Lokal (Tanpa Backend Node/MySQL Aktif)</p>
            <p className="mt-0.5 leading-relaxed">
              Jumlah siswa login ({onlineTotal}) dan peserta ujian aktif ({activeInExam}) ditampilkan dari sesi lokal browser. Telemetri HTTP RPS, latensi P95, dan memori Node.js aktif otomatis saat dijalankan di server hosting / Node.js + MySQL. Pengaturan kontrol beban di bawah tetap tersimpan.
            </p>
          </div>
        </div>
      )}

      {telemetryError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {telemetryError}
        </div>
      )}

      {telemetry === null && telemetryLoading && telemetryMode === 'mysql' ? (
        <ViewSkeleton fullScreen={false} variant="traffic" immediate label="Memuat telemetri server..." />
      ) : (
        <>
      {/* 4 Telemetry KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Trafik API (RPS)</span>
            <Zap className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900">
            {telemetry ? telemetry.rpsCurrent.toFixed(1) : '—'}
            <span className="text-xs font-semibold text-slate-400 ml-1">req/dtk</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {telemetry
              ? `${telemetry.requestsLast10s} req / 10dtk • ${telemetry.requestsLast60s} req / mnt`
              : 'Menunggu server MySQL aktif'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Latensi &amp; In-Flight</span>
            <Activity className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900">
            {telemetry ? telemetry.avgLatencyMs : '—'}
            <span className="text-xs font-semibold text-slate-400 ml-1">ms</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {telemetry
              ? `P95: ${telemetry.p95LatencyMs} ms • Antrean aktif: ${telemetry.activeInFlight}`
              : 'Latensi aktif pada backend Node.js'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Ujian Serentak</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900">
            {activeInExam}
            <span className="text-sm font-normal text-slate-400">/{maxConcurrent}</span>
          </p>
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-2">
            <div
              className={`h-full transition-all ${
                capacityPct >= 85
                  ? 'bg-red-600'
                  : capacityPct >= 60
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
              }`}
              style={{ width: `${capacityPct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {capacityPct}% kapasitas • {onlineTotal} user online
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Memori &amp; Proteksi</span>
            <Cpu className="w-4 h-4 text-slate-700" />
          </div>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900">
            {telemetry ? telemetry.memoryRssMb : '—'}
            <span className="text-xs font-semibold text-slate-400 ml-1">MB</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {telemetry
              ? `429 Rate-Limit: ${telemetry.rateLimitedCount} • 503 Antrean: ${telemetry.rejectedConcurrencyCount}`
              : 'Proteksi rate-limit siap di backend'}
          </p>
        </div>
      </div>

      {/* Real-time Traffic History Chart + Runtime Health */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Grafik Trafik 60 Detik Terakhir (Interval 5 Detik)
              </h3>
              <p className="text-xs text-slate-500">
                Menunjukkan lonjakan request per detik saat login massal atau submit ujian.
              </p>
            </div>
            {telemetry && (
              <span className="text-[11px] font-mono font-bold text-slate-500 tabular-nums">
                Uptime {Math.floor(telemetry.uptimeSeconds / 60)}m {telemetry.uptimeSeconds % 60}s
              </span>
            )}
          </div>

          {historyPoints.length === 0 ? (
            <div className="h-44 rounded-lg bg-slate-50 border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-500 text-center px-4">
              {telemetryMode === 'local'
                ? 'Grafik real-time tersedia saat aplikasi terhubung ke server Node.js + MySQL.'
                : 'Mengumpulkan sampel trafik 5 detik pertama...'}
            </div>
          ) : (
            <div className="h-44 flex items-end gap-2 pt-4 pb-2 px-2 bg-slate-50 rounded-lg border border-slate-200">
              {historyPoints.map((pt, idx) => {
                const heightPct = Math.max(8, Math.round((pt.rps / maxRpsChart) * 100));
                const barColor =
                  pt.avgLatencyMs > 400
                    ? 'bg-red-500'
                    : pt.avgLatencyMs > 150
                      ? 'bg-amber-500'
                      : 'bg-indigo-600';
                return (
                  <div
                    key={`${pt.timestamp}-${idx}`}
                    className="flex-1 flex flex-col items-center justify-end h-full group"
                    title={`${new Date(pt.timestamp).toLocaleTimeString('id-ID')}: ${pt.rps} req/dtk (${pt.avgLatencyMs} ms)`}
                  >
                    <span className="text-[10px] font-mono font-bold text-slate-600 mb-1">
                      {pt.rps}
                    </span>
                    <div
                      className={`w-full max-w-[36px] rounded-t-md transition-all ${barColor}`}
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="text-[9px] font-mono text-slate-400 mt-1.5">
                      {new Date(pt.timestamp).toLocaleTimeString('id-ID', {
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
              <Server className="w-4 h-4 text-slate-700" />
              Status Infrastruktur Runtime
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50">
                <span className="text-slate-600">Pool Koneksi MySQL</span>
                <span className="font-mono font-bold text-slate-900">
                  {telemetry ? `${telemetry.mysqlPoolLimit} koneksi` : '40 koneksi'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50">
                <span className="text-slate-600">Cache Bank Soal (30d)</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    telemetry?.examCacheActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {telemetry?.examCacheActive ? 'HIT / AKTIF' : 'STANDBY'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                <span className="text-slate-600">Error Server (5xx)</span>
                <span
                  className={`font-mono font-bold ${
                    (telemetry?.error5xxCount ?? 0) > 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {telemetry?.error5xxCount ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
                <span className="text-slate-600">Heap Node.js</span>
                <span className="font-mono font-bold text-slate-900">
                  {telemetry ? `${telemetry.memoryHeapUsedMb} MB` : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
        </>
      )}

      {/* 1-Click Presets */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-600" />
              Preset Kontrol Beban Sekali Klik
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sesuaikan batas koneksi, interval simpan jawaban, dan bandwidth kamera sesuai jumlah siswa yang sedang ujian.
            </p>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => applyPreset('normal')}
            className="p-4 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 text-left transition-colors"
          >
            <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold uppercase mb-2">
              Harian
            </span>
            <p className="text-sm font-bold text-slate-900">Mode Normal (&lt; 200 User)</p>
            <p className="text-xs text-slate-500 mt-1">
              Autosave 25dtk, snapshot kamera aktif, kuota 500 sesi, limit tulis 120/10dtk.
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyPreset('mass')}
            className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/30 hover:border-emerald-400 text-left transition-colors"
          >
            <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase mb-2">
              Rekomendasi Ujian Besar
            </span>
            <p className="text-sm font-bold text-slate-900">Mode Ujian Massal (400–600 User)</p>
            <p className="text-xs text-slate-600 mt-1">
              Autosave 45dtk, hentikan upload snapshot kamera, longgarkan login (60/mnt), kuota 650 sesi.
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyPreset('emergency')}
            className="p-4 rounded-xl border border-amber-200 bg-amber-50/30 hover:border-amber-400 text-left transition-colors"
          >
            <span className="inline-block px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold uppercase mb-2">
              Beban Ekstrem / CPU Tinggi
            </span>
            <p className="text-sm font-bold text-slate-900">Mode Darurat Hemat Beban</p>
            <p className="text-xs text-slate-600 mt-1">
              Autosave 60dtk, batasi 400 sesi, aktifkan load shedding admin &amp; matikan snapshot kamera.
            </p>
          </button>
        </div>
      </div>

      {/* Granular Traffic & Load Control Sliders/Toggles */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200">
          <h3 className="text-base font-bold text-slate-900">
            Kontrol Kapasitas, Rate-Limit &amp; Penghematan Beban Langsung
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Setiap perubahan langsung aktif di server Express dan klien ujian siswa.
          </p>
        </div>

        <div className="p-5 sm:p-6 grid md:grid-cols-2 gap-4 sm:gap-5">
          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">
                Maks. Peserta Ujian Serentak
              </p>
              <span className="font-mono text-sm font-extrabold text-indigo-700 tabular-nums">
                {maxConcurrent} siswa
              </span>
            </div>
            <input
              type="range"
              min={100}
              max={1000}
              step={50}
              value={maxConcurrent}
              onChange={(e) =>
                handleSliderChange({
                  maxConcurrentExamSessions: Number(e.target.value),
                })
              }
              className="w-full accent-indigo-600"
            />
            <p className="text-[11px] text-slate-500">
              Jika peserta aktif mencapai batas ini, siswa baru diminta menunggu antrean (HTTP 503) agar server tidak crash.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">
                Interval Autosave Jawaban Siswa
              </p>
              <span className="font-mono text-sm font-extrabold text-emerald-700 tabular-nums">
                {saveIntervalSec} detik
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={60}
              step={5}
              value={saveIntervalSec}
              onChange={(e) =>
                handleSliderChange({
                  progressSaveIntervalSeconds: Number(e.target.value),
                })
              }
              className="w-full accent-emerald-600"
            />
            <p className="text-[11px] text-slate-500">
              Perbesar ke 45–60 detik saat 400+ siswa ujian bersamaan untuk menurunkan beban tulis MySQL hingga 60%.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">
                Rate-Limit API Tulis (per IP / 10 detik)
              </p>
              <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                {apiRateLimit} req
              </span>
            </div>
            <input
              type="range"
              min={40}
              max={400}
              step={20}
              value={apiRateLimit}
              onChange={(e) =>
                handleSliderChange({
                  apiWriteRateLimitPer10s: Number(e.target.value),
                })
              }
              className="w-full accent-slate-800"
            />
            <p className="text-[11px] text-slate-500">
              Naikkan ke 200–300 jika banyak siswa berbagi 1 IP WiFi sekolah/NAT agar tidak terkena blokir 429.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">
                Rate-Limit Login (per IP / menit)
              </p>
              <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                {loginRateLimit} req
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={150}
              step={5}
              value={loginRateLimit}
              onChange={(e) =>
                handleSliderChange({
                  loginRateLimitPerMin: Number(e.target.value),
                })
              }
              className="w-full accent-slate-800"
            />
            <p className="text-[11px] text-slate-500">
              Naikkan ke 60–100 jika ratusan siswa login bersamaan dari jaringan hotspot sekolah yang sama.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 border-t border-slate-200">
          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-slate-900">
                Hemat Bandwidth: Matikan Upload Snapshot Kamera Berkala
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Kamera pengawas tetap aktif dan mengunci otomatis jika kamera ditutup/dimatikan di perangkat siswa, namun foto thumbnail tidak dikirim ke server MySQL.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateGlobalConfig({
                  disableCameraSnapshotUpload: !disableSnapUpload,
                })
              }
              className={`px-4 py-2 rounded-lg text-xs font-bold shrink-0 ${
                disableSnapUpload
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {disableSnapUpload ? 'AKTIF (HEMAT)' : 'NONAKTIF'}
            </button>
          </div>

          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-slate-900">
                Load Shedding Dashboard Admin (Mode Ringan)
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Lewati pemuatan gambar snapshot &amp; batasi log audit Admin ke 25 baris saat trafik puncak agar query siswa tetap prioritas utama.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateGlobalConfig({
                  shedNonEssentialReads: !shedReads,
                })
              }
              className={`px-4 py-2 rounded-lg text-xs font-bold shrink-0 ${
                shedReads
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {shedReads ? 'AKTIF (RINGAN)' : 'NONAKTIF'}
            </button>
          </div>

          <div className="p-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-red-700">
                Mode Pemeliharaan Darurat (Kunci Login Guru &amp; Siswa)
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Hentikan akses masuk baru sementara waktu jika server mengalami lonjakan ekstrem atau saat pemeliharaan database.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateGlobalConfig({
                  maintenanceMode: !globalConfig.maintenanceMode,
                })
              }
              className={`px-4 py-2 rounded-lg text-xs font-bold shrink-0 ${
                globalConfig.maintenanceMode
                  ? 'bg-red-600 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {globalConfig.maintenanceMode ? 'AKTIF' : 'NONAKTIF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

export default AdminTrafficPanel;
