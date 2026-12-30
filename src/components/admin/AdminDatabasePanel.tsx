import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  HardDriveDownload,
  KeyRound,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { DatabaseStatus } from '../../store/useExamStore';
import { Exam, ExamAttempt } from '../../types';
import {
  BackupArchive,
  buildAllScoresBackupExcelHtml,
  downloadTextFile,
  formatBackupTimestamp,
} from '../../utils/backupData';
import { parseBackupJsonAsync } from '../../utils/workerClient';
import { getExamQuestionCount } from '../../utils/questionMeta';
import { AnimatedModal } from '../ui/AnimatedModal';
import { LoadingIndicator } from '../ui/LoadingIndicator';

interface AdminDatabasePanelProps {
  usersCount: number;
  exams: Exam[];
  attempts: ExamAttempt[];
  auditLogsCount: number;
  userSessionsCount: number;
  dbStatus: DatabaseStatus;
  isRefreshing?: boolean;
  backupBusy: 'json' | 'sql' | 'restore' | null;
  lastBackupInfo: { filename: string; timestamp: string } | null;
  onSyncMysql: () => Promise<void>;
  onDownloadJsonBackup: () => Promise<void>;
  onDownloadSqlBackup: () => Promise<void>;
  onExecuteRestore: (
    archive: BackupArchive,
    mode: 'merge' | 'replace',
  ) => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
    restoredCredentials?: Array<{
      id: string;
      name: string;
      email: string;
      temporaryPassword: string;
    }>;
  }>;
  onShowToast: (msg: string) => void;
}

export const AdminDatabasePanel = memo(function AdminDatabasePanel({
  usersCount,
  exams,
  attempts,
  auditLogsCount,
  userSessionsCount,
  dbStatus,
  isRefreshing = false,
  backupBusy,
  lastBackupInfo,
  onSyncMysql,
  onDownloadJsonBackup,
  onDownloadSqlBackup,
  onExecuteRestore,
  onShowToast,
}: AdminDatabasePanelProps) {
  // Heavy DDL raw SQL loaded on demand; backup parse runs off main thread via Web Worker
  const [schemaSql, setSchemaSql] = useState<string | null>(null);
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [parsingBackupFile, setParsingBackupFile] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    filename: string;
    archive: BackupArchive;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [restoreCredentials, setRestoreCredentials] = useState<{
    credentials: Array<{
      id: string;
      name: string;
      email: string;
      temporaryPassword: string;
    }>;
    message?: string;
  } | null>(null);
  const [copiedRestoreCreds, setCopiedRestoreCreds] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void import('../../../database/schema.sql?raw').then((mod) => {
      if (!cancelled) {
        setSchemaSql(mod.default);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const tableSummaries = useMemo(
    () => [
      { table: 'users', desc: 'Akun Admin, Guru, dan Siswa', count: usersCount },
      { table: 'exams', desc: 'Paket ujian & aturan keamanan', count: exams.length },
      {
        table: 'questions',
        desc: 'Bank soal pilihan ganda & B/S',
        count: exams.reduce((sum, ex) => sum + getExamQuestionCount(ex), 0),
      },
      { table: 'exam_attempts', desc: 'Sesi pengerjaan & nilai akhir', count: attempts.length },
      {
        table: 'attempt_answers',
        desc: 'Jawaban & penanda ragu-ragu',
        count: attempts.reduce((sum, a) => sum + Object.keys(a.answers).length, 0),
      },
      {
        table: 'violations',
        desc: 'Log pelanggaran anti-cheat',
        count: attempts.reduce((sum, a) => sum + a.violations.length, 0),
      },
      { table: 'audit_logs', desc: 'Rekaman audit aktivitas sistem', count: auditLogsCount },
      { table: 'user_sessions', desc: 'Status login & sesi aktif siswa', count: userSessionsCount },
      { table: 'global_security_config', desc: 'Kebijakan keamanan global', count: 1 },
    ],
    [usersCount, exams, attempts, auditLogsCount, userSessionsCount],
  );

  const handleDownloadAllScoresExcel = () => {
    const html = buildAllScoresBackupExcelHtml(attempts, exams);
    const filename = `aura-exam-rekap-semua-nilai-${formatBackupTimestamp()}.xls`;
    downloadTextFile(`\ufeff${html}`, filename, 'application/vnd.ms-excel;charset=utf-8;');
    onShowToast(`Rekap nilai seluruh ujian diunduh (${filename}).`);
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setParsingBackupFile(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (typeof reader.result !== 'string') {
          setBackupError('File backup tidak dapat dibaca.');
          return;
        }
        const parsed = await parseBackupJsonAsync(reader.result);
        if (parsed.error || !parsed.archive) {
          setBackupError(parsed.error || 'Format file backup tidak valid.');
          return;
        }
        setRestoreMode('merge');
        setPendingRestore({ filename: file.name, archive: parsed.archive });
      } finally {
        setParsingBackupFile(false);
      }
    };
    reader.onerror = () => {
      setParsingBackupFile(false);
      setBackupError('Gagal membaca file backup dari perangkat.');
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore || backupBusy) return;
    setBackupError(null);
    try {
      const res = await onExecuteRestore(pendingRestore.archive, restoreMode);
      if (!res.ok) {
        setBackupError(res.error || 'Gagal memulihkan backup.');
        return;
      }
      setPendingRestore(null);
      if (res.restoredCredentials && res.restoredCredentials.length > 0) {
        setCopiedRestoreCreds(false);
        setRestoreCredentials({
          credentials: res.restoredCredentials,
          message: res.message,
        });
      }
    } catch {
      setBackupError('Terjadi kesalahan jaringan saat memulihkan backup.');
    }
  };

  const handleCopyRestoreCredentials = async () => {
    if (!restoreCredentials || restoreCredentials.credentials.length === 0) return;
    const lines = [
      ['Nama', 'Email', 'Kata Sandi Sementara'].join('\t'),
      ...restoreCredentials.credentials.map((c) =>
        [c.name, c.email, c.temporaryPassword].join('\t'),
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedRestoreCreds(true);
      setTimeout(() => setCopiedRestoreCreds(false), 2500);
    } catch {
      onShowToast('Gagal menyalin otomatis. Salin kata sandi secara manual.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Backup & Restore Center */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
              <HardDriveDownload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Backup &amp; Pemulihan Data Platform
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cadangkan seluruh akun, bank soal, jawaban siswa, nilai, dan konfigurasi keamanan secara berkala atau pulihkan dari arsip backup.
              </p>
            </div>
          </div>
          {lastBackupInfo && (
            <div className="px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 shrink-0">
              <p className="font-bold">Backup Terakhir Sesi Ini</p>
              <p className="font-mono text-[11px] text-emerald-700">
                {lastBackupInfo.filename} •{' '}
                {new Date(lastBackupInfo.timestamp).toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            </div>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {backupError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center justify-between gap-3">
              <span>{backupError}</span>
              <button
                type="button"
                onClick={() => setBackupError(null)}
                className="text-red-500 hover:text-red-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: JSON Backup */}
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 flex flex-col justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold mb-2.5">
                  <FileJson className="w-3.5 h-3.5" />
                  <span>Arsip Aplikasi (.JSON)</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900">Backup Lengkap JSON</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Berisi seluruh pengguna, paket ujian, soal, jawaban &amp; nilai siswa, serta log audit. Dapat dipulihkan langsung lewat tombol Restore.
                </p>
              </div>
              <button
                type="button"
                disabled={backupBusy !== null}
                aria-busy={backupBusy === 'json'}
                onClick={() => void onDownloadJsonBackup()}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white text-xs font-bold transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{backupBusy === 'json' ? 'Membuat Backup...' : 'Unduh Backup .JSON'}</span>
              </button>
            </div>

            {/* Card 2: SQL Dump */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-200 text-slate-800 text-[11px] font-bold mb-2.5">
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>Database Dump (.SQL)</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900">Backup SQL MySQL</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  File SQL lengkap dengan struktur 11 tabel &amp; seluruh data termasuk media soal (siap diimpor langsung ke phpMyAdmin, MySQL Workbench, atau CLI).
                </p>
              </div>
              <button
                type="button"
                disabled={backupBusy !== null}
                aria-busy={backupBusy === 'sql'}
                onClick={() => void onDownloadSqlBackup()}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-bold transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{backupBusy === 'sql' ? 'Mengekspor SQL...' : 'Unduh Dump .SQL'}</span>
              </button>
            </div>

            {/* Card 3: Excel Score Recap Backup */}
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 flex flex-col justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-bold mb-2.5">
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Arsip Nilai (.XLS)</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900">Backup Rekap Semua Nilai</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Ekspor seluruh hasil pengerjaan ujian siswa dari semua mapel dan kelas ({attempts.length} rekaman) ke format tabel Excel.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadAllScoresExcel}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Unduh Rekap Nilai .XLS</span>
              </button>
            </div>

            {/* Card 4: Restore from JSON */}
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 flex flex-col justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 text-[11px] font-bold mb-2.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Pemulihan Data (Restore)</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900">Pulihkan dari Backup .JSON</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Unggah file <span className="font-mono font-bold">.json</span> hasil backup untuk menggabungkan atau mengembalikan data secara aman.
                </p>
              </div>
              <label
                aria-busy={parsingBackupFile}
                className={`w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-950 text-xs font-bold transition-colors ${
                  parsingBackupFile ? 'cursor-wait opacity-75' : 'cursor-pointer'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{parsingBackupFile ? 'Memvalidasi Backup...' : 'Pilih File Backup .JSON'}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={parsingBackupFile}
                  onChange={handleSelectRestoreFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Status Koneksi MySQL</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Integrasi backend Express + mysql2/promise
              </p>
            </div>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                dbStatus.mode === 'mysql'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : dbStatus.mode === 'error'
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {dbStatus.mode === 'mysql'
                ? 'Terhubung MySQL'
                : dbStatus.mode === 'checking'
                  ? 'Memeriksa...'
                  : 'MySQL Tidak Terhubung'}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Database Target</span>
              <span className="font-mono font-bold text-slate-800">
                {dbStatus.database || 'aura_exam_browser'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Host & Port</span>
              <span className="font-mono text-slate-800">
                {dbStatus.host || '127.0.0.1'}:{dbStatus.port || 3306}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Tabel Relasional</span>
              <span className="font-mono font-bold text-slate-800">9 Tabel (InnoDB)</span>
            </div>
          </div>

          {dbStatus.mode === 'error' && dbStatus.error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed break-words">
              <p className="font-bold text-rose-900 mb-0.5">Detail Gangguan Koneksi</p>
              <p>{dbStatus.error}</p>
            </div>
          )}

          {dbStatus.mode !== 'mysql' && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
              <p className="font-bold">Cara Menghubungkan ke Server MySQL:</p>
              <p className="text-amber-800">
                1. Import <span className="font-mono font-bold">database/schema.sql</span> ke server MySQL 8.0+.
              </p>
              <p className="text-amber-800">
                2. Isi variabel <span className="font-mono font-bold">MYSQL_HOST</span>,{' '}
                <span className="font-mono font-bold">MYSQL_USER</span>,{' '}
                <span className="font-mono font-bold">MYSQL_PASSWORD</span>, dan{' '}
                <span className="font-mono font-bold">MYSQL_DATABASE</span> di panel Secrets / <span className="font-mono">.env</span>.
              </p>
              <p className="text-amber-800">
                3. Jalankan backend API dengan perintah{' '}
                <span className="font-mono font-bold">npm run server</span>.
              </p>
            </div>
          )}

          <button
            type="button"
            disabled={isRefreshing}
            aria-busy={isRefreshing}
            onClick={() => void onSyncMysql()}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-500 text-white text-xs font-bold transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Menguji & Menyinkronkan...' : 'Uji & Sinkronkan Koneksi MySQL'}</span>
          </button>
        </div>

        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
          <h3 className="text-base font-bold text-slate-900 mb-1">
            Struktur Tabel &amp; Jumlah Rekaman Aktif
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Pemetaan entitas aplikasi ke tabel MySQL relasional
          </p>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            {tableSummaries.map((item) => (
              <div
                key={item.table}
                className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-mono font-bold text-slate-900">{item.table}</p>
                  <p className="text-[11px] text-slate-500">{item.desc}</p>
                </div>
                <span className="font-mono font-bold text-sm px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-800 tabular-nums">
                  {item.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Skrip Skema (DDL) MySQL (<span className="font-mono">database/schema.sql</span>)
            </h3>
            <p className="text-xs text-slate-500">
              Siap diimpor langsung ke MySQL Workbench, phpMyAdmin, atau CLI mysql
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!schemaSql}
              onClick={() => {
                if (!schemaSql) return;
                navigator.clipboard?.writeText(schemaSql).catch(() => {});
                setCopiedSchema(true);
                setTimeout(() => setCopiedSchema(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-50 text-xs font-bold text-slate-700"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedSchema ? 'Tersalin!' : 'Salin SQL'}</span>
            </button>
            <button
              type="button"
              disabled={!schemaSql}
              onClick={() => {
                if (!schemaSql) return;
                const blob = new Blob([schemaSql], { type: 'application/sql;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'aura_exam_browser_schema.sql';
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh .SQL</span>
            </button>
          </div>
        </div>
        {!schemaSql ? (
          <div className="p-8 flex justify-center bg-slate-50">
            <LoadingIndicator label="Memuat skrip skema SQL..." tone="slate" />
          </div>
        ) : (
          <pre className="p-5 bg-slate-950 text-slate-200 text-xs font-mono overflow-x-auto max-h-96 leading-relaxed">
            <code>{schemaSql}</code>
          </pre>
        )}
      </div>

      {/* Confirm Restore Backup Modal */}
      <AnimatedModal
        open={Boolean(pendingRestore)}
        onClose={() => setPendingRestore(null)}
        maxWidthClass="max-w-lg"
        ariaLabel="Konfirmasi Pemulihan Data Backup"
      >
        {pendingRestore && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Archive className="w-4 h-4 text-emerald-700" />
                <span>Konfirmasi Pemulihan Data Backup</span>
              </h3>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Nama File</span>
                  <span className="font-mono font-bold text-slate-900 truncate max-w-[260px]">
                    {pendingRestore.filename}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Tanggal Backup</span>
                  <span className="font-mono text-slate-800">
                    {new Date(pendingRestore.archive.exportedAt).toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Isi Arsip</span>
                  <span className="font-bold text-emerald-700">
                    {pendingRestore.archive.summary.users} Akun •{' '}
                    {pendingRestore.archive.summary.exams} Ujian •{' '}
                    {pendingRestore.archive.summary.questions} Soal •{' '}
                    {pendingRestore.archive.summary.attempts} Sesi
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Pilih Metode Pemulihan
                </p>
                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'merge'}
                    onChange={() => setRestoreMode('merge')}
                    className="mt-0.5 accent-emerald-700"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-slate-900">
                      Gabung & Perbarui Data (Disarankan)
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      Menambahkan data dari backup dan memperbarui data yang ID-nya sama tanpa menghapus data baru yang sudah ada.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-red-200 bg-red-50/40 cursor-pointer hover:bg-red-50/70">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'replace'}
                    onChange={() => setRestoreMode('replace')}
                    className="mt-0.5 accent-red-600"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-red-900">Timpa Seluruh Data (Full Replace)</p>
                    <p className="text-red-700 mt-0.5">
                      Menghapus data saat ini dan menggantinya persis sesuai isi file backup (akun Admin Anda saat ini tetap dipertahankan).
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={backupBusy === 'restore'}
                  onClick={() => void handleConfirmRestore()}
                  className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-white text-xs font-bold transition-colors ${
                    restoreMode === 'replace'
                      ? 'bg-red-600 hover:bg-red-700 disabled:bg-red-300'
                      : 'bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {backupBusy === 'restore' ? 'Memulihkan...' : 'Jalankan Pemulihan Data'}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* One-Time Restored Temporary Passwords Modal */}
      <AnimatedModal
        open={Boolean(restoreCredentials)}
        onClose={() => setRestoreCredentials(null)}
        maxWidthClass="max-w-2xl"
        ariaLabel="Kata Sandi Sementara Hasil Pemulihan"
      >
        {restoreCredentials && (
          <div className="flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <KeyRound className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Kata Sandi Sementara Hasil Pemulihan</span>
              </h3>
              <button
                type="button"
                onClick={() => setRestoreCredentials(null)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-emerald-900">
                    Pemulihan data berhasil.
                  </p>
                  {restoreCredentials.message && (
                    <p className="text-xs text-emerald-800 mt-0.5 break-words">
                      {restoreCredentials.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                Sebanyak <strong>{restoreCredentials.credentials.length} akun</strong> dari arsip backup tidak memiliki hash kata sandi yang valid (atau masih plaintext) sehingga server menerbitkan kata sandi sementara acak. Daftar ini <strong>hanya ditampilkan satu kali</strong> dan pengguna <strong>wajib mengganti kata sandi saat login pertama</strong>.
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-bold text-slate-700">
                  Daftar Kredensial ({restoreCredentials.credentials.length})
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyRestoreCredentials()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedRestoreCreds ? 'Tersalin!' : 'Salin Semua (Excel/TSV)'}</span>
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 text-slate-700 sticky top-0">
                    <tr>
                      <th className="py-2 px-3 font-bold border-b border-slate-200">Nama</th>
                      <th className="py-2 px-3 font-bold border-b border-slate-200">Email Login</th>
                      <th className="py-2 px-3 font-bold border-b border-slate-200">Kata Sandi Sementara</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {restoreCredentials.credentials.map((cred) => (
                      <tr key={cred.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-medium text-slate-900">{cred.name}</td>
                        <td className="py-2 px-3 font-mono text-slate-600 break-all">{cred.email}</td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900 select-all whitespace-nowrap">
                          {cred.temporaryPassword}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setRestoreCredentials(null)}
                className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
              >
                Selesai &amp; Tutup
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
});

export default AdminDatabasePanel;
