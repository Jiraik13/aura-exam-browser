import React, { memo, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { AuditLogEntry, ExamAttempt } from '../../types';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PastelStatusPill, ResponsiveDataTable } from '../ui/ResponsiveDataTable';
import { AdminTab } from './adminTypes';

interface AdminSessionResetPanelProps {
  lockedAttempts: ExamAttempt[];
  auditLogs: AuditLogEntry[];
  totalViolations: number;
  isRefreshing?: boolean;
  onSyncMysql: () => Promise<void>;
  onRequestResetAttempt: (attempt: ExamAttempt) => void;
  onNavigateTab: (tab: AdminTab) => void;
}

type AlertSeverityFilter = 'all' | 'critical' | 'warning';

export const AdminSessionResetPanel = memo(function AdminSessionResetPanel({
  lockedAttempts,
  auditLogs,
  totalViolations,
  isRefreshing = false,
  onSyncMysql,
  onRequestResetAttempt,
  onNavigateTab,
}: AdminSessionResetPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedQuery = useDebouncedValue(searchQuery, 200);
  const [alertFilter, setAlertFilter] = useState<AlertSeverityFilter>('all');
  const [detailAttempt, setDetailAttempt] = useState<ExamAttempt | null>(null);

  const importantAlerts = useMemo(
    () =>
      auditLogs.filter(
        (log) => log.severity === 'critical' || log.severity === 'warning',
      ),
    [auditLogs],
  );

  const filteredLockedAttempts = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return lockedAttempts;
    return lockedAttempts.filter(
      (att) =>
        att.studentName.toLowerCase().includes(q) ||
        att.studentIdentifier.toLowerCase().includes(q) ||
        att.studentClass.toLowerCase().includes(q) ||
        att.examTitle.toLowerCase().includes(q),
    );
  }, [lockedAttempts, debouncedQuery]);

  const filteredAlerts = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return importantAlerts.filter((alert) => {
      if (alertFilter !== 'all' && alert.severity !== alertFilter) return false;
      if (!q) return true;
      return (
        alert.action.toLowerCase().includes(q) ||
        alert.actorName.toLowerCase().includes(q) ||
        alert.target.toLowerCase().includes(q)
      );
    });
  }, [importantAlerts, alertFilter, debouncedQuery]);

  const criticalAlertCount = useMemo(
    () => importantAlerts.filter((a) => a.severity === 'critical').length,
    [importantAlerts],
  );

  return (
    <div className="space-y-6">
      {/* Summary Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Reset Sesi Terkunci & Peringatan Penting
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Buka kembali sesi peserta yang terkunci pelanggaran tanpa menghapus jawaban maupun sisa waktu yang sudah tersimpan.
          </p>
        </div>
        <button
          type="button"
          disabled={isRefreshing}
          aria-busy={isRefreshing}
          onClick={() => void onSyncMysql()}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>{isRefreshing ? 'Menyegarkan...' : 'Segarkan Status'}</span>
        </button>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Sesi Ujian Terkunci</span>
            <Lock
              className={`w-4 h-4 ${
                lockedAttempts.length > 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            />
          </div>
          <p
            className={`text-3xl font-extrabold font-mono tabular-nums ${
              lockedAttempts.length > 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {lockedAttempts.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {lockedAttempts.length > 0
              ? 'Membutuhkan tindakan reset administrator'
              : 'Tidak ada peserta terkunci saat ini'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Peringatan Penting</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900">
            {importantAlerts.length}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {criticalAlertCount} kritis · {importantAlerts.length - criticalAlertCount} peringatan
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold">Total Pelanggaran</span>
            <AlertTriangle className="w-4 h-4 text-slate-400" />
          </div>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900">
            {totalViolations}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Akumulasi log pelanggaran pengawasan ujian
          </p>
        </div>
      </div>

      {/* Search Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama siswa, kelas, paket ujian, atau peristiwa..."
            className="w-full min-h-[40px] pl-10 pr-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-600 outline-none text-xs"
          />
        </div>
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Reset sesi hanya membuka kunci dan tetap menjaga seluruh jawaban siswa.</span>
        </div>
      </div>

      {/* Locked Sessions Section */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 rounded-t-xl flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Daftar Sesi Terkunci ({filteredLockedAttempts.length})
            </h3>
            <p className="text-xs text-slate-500">
              Peserta yang melewati batas pelanggaran atau gangguan kamera selama ujian berlangsung
            </p>
          </div>
        </div>

        {filteredLockedAttempts.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <ShieldCheck className="w-9 h-9 text-emerald-600 mx-auto" />
            <p className="text-sm font-bold text-slate-800">
              {lockedAttempts.length === 0
                ? 'Semua Sesi Ujian Berjalan Normal'
                : 'Tidak Ada Sesi Terkunci yang Cocok dengan Pencarian'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {lockedAttempts.length === 0
                ? 'Saat ada peserta terkunci otomatis karena pelanggaran atau kamera mati, daftar reset akan muncul di halaman ini.'
                : 'Coba ubah kata kunci pencarian untuk melihat peserta terkunci lainnya.'}
            </p>
          </div>
        ) : (
            <ResponsiveDataTable<ExamAttempt>
              embedded
              data={filteredLockedAttempts}
              getRowKey={(att) => att.id}
              ariaLabel="Tabel Sesi Ujian Terkunci"
              mobilePrimaryTitle={(att) => att.studentName}
              mobilePrimarySubtitle={(att) =>
                `${att.studentIdentifier} · ${att.studentClass}`
              }
              mobileStatus={() => ({ label: 'Terkunci', tone: 'rose' })}
              mobileSecondaryFields={[
                { label: 'Paket Ujian', value: (att) => att.examTitle },
                {
                  label: 'Pelanggaran',
                  numeric: true,
                  value: (att) => (
                    <span className="text-rose-600 font-semibold">
                      {att.violations.length}x
                    </span>
                  ),
                },
                {
                  label: 'Penyebab',
                  value: (att) =>
                    att.violations[att.violations.length - 1]?.detail ||
                    'Terkunci oleh sistem pengawasan',
                },
              ]}
              mobileMetricLabel="Jawaban Tersimpan"
              mobileMetricValue={(att) =>
                `${Object.keys(att.answers).length} aman · ${Math.floor(att.elapsedSeconds / 60)}m`
              }
              tabletStickyHeader="Peserta & Kelas"
              tabletStickyCell={(att) => (
                <div className="min-w-[165px] max-w-[205px]">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {att.studentName}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                    {att.studentIdentifier} · {att.studentClass}
                  </p>
                </div>
              )}
              tabletColumns={[
                {
                  id: 'status',
                  header: 'Status',
                  render: () => (
                    <PastelStatusPill badge={{ label: 'Terkunci', tone: 'rose' }} />
                  ),
                },
                {
                  id: 'exam',
                  header: 'Ujian & Penyebab',
                  minWidthClass: 'min-w-[210px]',
                  render: (att) => {
                    const lastViolation = att.violations[att.violations.length - 1];
                    return (
                      <div className="max-w-[240px]">
                        <p className="font-medium text-slate-800 truncate">
                          {att.examTitle}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {lastViolation?.detail || 'Terkunci oleh sistem pengawasan'}
                        </p>
                      </div>
                    );
                  },
                },
                {
                  id: 'violations',
                  header: 'Pelanggaran',
                  align: 'right',
                  numeric: true,
                  render: (att) => (
                    <span className="text-rose-600 font-semibold">
                      {att.violations.length}x
                    </span>
                  ),
                },
                {
                  id: 'saved',
                  header: 'Jawaban',
                  align: 'right',
                  numeric: true,
                  render: (att) => (
                    <span className="text-emerald-700 font-semibold">
                      {Object.keys(att.answers).length} aman
                    </span>
                  ),
                },
              ]}
              desktopColumns={[
                {
                  id: 'student',
                  header: 'Peserta & Kelas',
                  render: (att) => (
                    <div>
                      <p className="font-semibold text-slate-900">{att.studentName}</p>
                      <p className="text-xs font-mono tabular-nums text-slate-500">
                        {att.studentIdentifier} · {att.studentClass}
                      </p>
                    </div>
                  ),
                },
                {
                  id: 'exam',
                  header: 'Paket Ujian',
                  widthClass: 'max-w-[240px]',
                  render: (att) => (
                    <div>
                      <p className="font-medium text-slate-800 truncate max-w-[230px]">
                        {att.examTitle}
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        Durasi: {Math.floor(att.elapsedSeconds / 60)}m
                      </p>
                    </div>
                  ),
                },
                {
                  id: 'status',
                  header: 'Status',
                  render: () => (
                    <PastelStatusPill badge={{ label: 'Terkunci', tone: 'rose' }} />
                  ),
                },
                {
                  id: 'cause',
                  header: 'Penyebab Kunci',
                  widthClass: 'max-w-[240px]',
                  render: (att) => {
                    const lastViolation = att.violations[att.violations.length - 1];
                    return (
                      <div>
                        <p className="font-semibold text-rose-600 font-mono tabular-nums">
                          {att.violations.length}x pelanggaran
                        </p>
                        <p className="text-xs text-slate-500 truncate max-w-[230px]">
                          {lastViolation?.detail || 'Terkunci oleh sistem pengawasan'}
                        </p>
                      </div>
                    );
                  },
                },
                {
                  id: 'saved',
                  header: 'Jawaban Aman',
                  align: 'right',
                  numeric: true,
                  render: (att) => (
                    <span className="font-semibold text-emerald-700">
                      {Object.keys(att.answers).length} soal
                    </span>
                  ),
                },
              ]}
              actions={[
                {
                  id: 'inspect',
                  label: 'Detail Pelanggaran',
                  tooltip: 'Lihat riwayat pelanggaran sebelum reset',
                  icon: Eye,
                  onClick: (att) => setDetailAttempt(att),
                },
                {
                  id: 'reset',
                  label: 'Reset Ujian',
                  tooltip: 'Buka kunci sesi tanpa menghapus jawaban',
                  icon: Unlock,
                  tone: 'primary',
                  onClick: (att) => onRequestResetAttempt(att),
                },
              ]}
            />
        )}
      </section>

      {/* Important Security Alerts Section */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Peringatan &amp; Insiden Keamanan Penting
            </h3>
            <p className="text-xs text-slate-500">
              Catatan peristiwa tingkat peringatan dan kritis yang memerlukan perhatian operator
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: `Semua (${importantAlerts.length})` },
                  { id: 'critical', label: `Kritis (${criticalAlertCount})` },
                  {
                    id: 'warning',
                    label: `Peringatan (${importantAlerts.length - criticalAlertCount})`,
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAlertFilter(item.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                    alertFilter === item.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('audit')}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Log Audit Lengkap</span>
            </button>
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-slate-500">
            Tidak ada peringatan keamanan penting pada filter ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredAlerts.slice(0, 30).map((alert) => (
              <div
                key={alert.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-mono font-bold ${
                        alert.severity === 'critical' ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {alert.severity === 'critical' ? 'KRITIS' : 'PERINGATAN'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono font-semibold text-slate-800">{alert.action}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-600 truncate">{alert.actorName}</span>
                  </div>
                  <p className="text-xs text-slate-500 truncate">{alert.target}</p>
                </div>
                <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                  {new Date(alert.timestamp).toLocaleString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Locked Session Detail Modal */}
      <AnimatedModal
        open={Boolean(detailAttempt)}
        onClose={() => setDetailAttempt(null)}
        maxWidthClass="max-w-lg"
        ariaLabel="Detail Sesi Terkunci"
      >
        {detailAttempt && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 truncate">
                  {detailAttempt.studentName}
                </h3>
                <p className="text-xs font-mono text-slate-500">
                  {detailAttempt.studentIdentifier} · {detailAttempt.studentClass}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailAttempt(null)}
                aria-label="Tutup modal detail sesi"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto max-h-[70vh]">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="font-bold text-slate-900">{detailAttempt.examTitle}</p>
                <p className="text-slate-600 font-mono tabular-nums">
                  {Object.keys(detailAttempt.answers).length} jawaban aman · Durasi{' '}
                  {Math.floor(detailAttempt.elapsedSeconds / 60)}m ·{' '}
                  {detailAttempt.violations.length}x pelanggaran
                </p>
              </div>
              <div className="space-y-2">
                {detailAttempt.violations.map((v) => (
                  <div
                    key={v.id}
                    className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs"
                  >
                    <div className="flex items-center justify-between font-bold text-rose-700">
                      <span className="uppercase">{v.type.replace('_', ' ')}</span>
                      <span className="font-mono tabular-nums">
                        {new Date(v.timestamp).toLocaleTimeString('id-ID')}
                      </span>
                    </div>
                    <p className="text-rose-800 mt-1">{v.detail}</p>
                  </div>
                ))}
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDetailAttempt(null)}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = detailAttempt;
                    setDetailAttempt(null);
                    onRequestResetAttempt(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Reset Kunci Ujian</span>
                </button>
              </div>
            </div>
          </>
        )}
      </AnimatedModal>
    </div>
  );
});

export default AdminSessionResetPanel;
