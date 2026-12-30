import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useDebouncedCallback } from '../../hooks/useDebounce';
import {
  CreateUsersBatchResult,
  CreatedUserCredential,
} from '../../store/useExamStore';
import { UserAccount, UserRole } from '../../types';
import {
  buildExcelHtmlTable,
  buildTabSeparatedTable,
  EditableImportRow,
  USER_TABLE_TEMPLATES,
  UserImportMode,
  validateUserImportRows,
} from '../../utils/userImport';
import { parseAndValidateUsersAsync } from '../../utils/workerClient';
import { AnimatedModal } from '../ui/AnimatedModal';
import { LoadingIndicator } from '../ui/LoadingIndicator';

interface AdminBulkImportModalProps {
  open: boolean;
  users: UserAccount[];
  onClose: () => void;
  onCreateUsersBatch: (
    payloads: Array<Omit<UserAccount, 'id' | 'createdAt' | 'active'>>,
  ) => Promise<CreateUsersBatchResult>;
  onShowToast: (msg: string) => void;
}

interface ImportSuccessSummary {
  insertedCount: number;
  skippedCount: number;
  createdCredentials: CreatedUserCredential[];
}

function createBlankImportRow(mode: UserImportMode): EditableImportRow {
  return {
    localId: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    role: mode === 'guru' ? 'guru' : 'siswa',
    name: '',
    email: '',
    identifier: '',
    departmentOrClass: '',
    password: '',
  };
}

export const AdminBulkImportModal = memo(function AdminBulkImportModal({
  open,
  users,
  onClose,
  onCreateUsersBatch,
  onShowToast,
}: AdminBulkImportModalProps) {
  const [importMode, setImportMode] = useState<UserImportMode>('siswa');
  const [importRows, setImportRows] = useState<EditableImportRow[]>(() => [
    createBlankImportRow('siswa'),
  ]);
  const [importPasteText, setImportPasteText] = useState('');
  const [importParseError, setImportParseError] = useState<string | null>(null);
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [copiedImportFormat, setCopiedImportFormat] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importSubmitError, setImportSubmitError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportSuccessSummary | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setImportParseError(null);
      setImportPasteText('');
      setImportRows([createBlankImportRow(importMode)]);
      setIsImporting(false);
      setImportSubmitError(null);
      setImportResult(null);
      setCopiedCredentials(false);
    }
    wasOpenRef.current = open;
  }, [open, importMode]);

  const handleCloseSafely = () => {
    if (isImporting) return;
    onClose();
  };

  const importRowsById = useMemo(
    () => new Map(importRows.map((row) => [row.localId, row])),
    [importRows],
  );
  const validatedImportRows = useMemo(
    () => validateUserImportRows(importRows, users),
    [importRows, users],
  );
  const validImportRows = useMemo(
    () => validatedImportRows.filter((r) => r.status === 'valid'),
    [validatedImportRows],
  );
  const issueImportCount = validatedImportRows.length - validImportRows.length;

  const handleSwitchImportMode = (nextMode: UserImportMode) => {
    setImportMode(nextMode);
    setImportParseError(null);
    if (nextMode !== 'mixed') {
      setImportRows((prev) =>
        prev.map((row) => ({ ...row, role: nextMode === 'guru' ? 'guru' : 'siswa' })),
      );
    }
  };

  const handleDownloadImportTemplate = (mode: UserImportMode) => {
    const spec = USER_TABLE_TEMPLATES[mode];
    const htmlContent = buildExcelHtmlTable(mode);
    const blob = new Blob([`\ufeff${htmlContent}`], {
      type: 'application/vnd.ms-excel;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = spec.filenameXls;
    a.click();
    URL.revokeObjectURL(url);
  };

  const processPastedTableAsync = async (rawText: string, modeSnapshot: UserImportMode) => {
    if (!rawText.trim()) {
      setIsParsingImport(false);
      return;
    }
    setIsParsingImport(true);
    try {
      const { rows, error } = await parseAndValidateUsersAsync(rawText, modeSnapshot, users);
      if (error) {
        setImportParseError(error);
        return;
      }
      if (rows.length > 0) {
        setImportRows(rows);
      } else {
        setImportParseError(
          'Data tabel belum terbaca. Pastikan kolom dipisahkan Tab (salin langsung dari Excel) atau gunakan file Template .XLS.',
        );
      }
    } finally {
      setIsParsingImport(false);
    }
  };

  const { debounced: debouncedParseTable, cancel: cancelDebouncedParseTable } =
    useDebouncedCallback((rawText: string, modeSnapshot: UserImportMode) => {
      void processPastedTableAsync(rawText, modeSnapshot);
    }, 220);

  const handleApplyPastedTable = (rawText: string, immediate = false) => {
    setImportPasteText(rawText);
    setImportParseError(null);
    if (!rawText.trim()) {
      cancelDebouncedParseTable();
      setIsParsingImport(false);
      return;
    }
    setIsParsingImport(true);
    if (immediate) {
      cancelDebouncedParseTable();
      void processPastedTableAsync(rawText, importMode);
    } else {
      debouncedParseTable(rawText, importMode);
    }
  };

  const handleUploadImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleApplyPastedTable(reader.result, true);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleUpdateImportRow = (
    localId: string,
    patch: Partial<EditableImportRow>,
  ) => {
    setImportRows((prev) =>
      prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)),
    );
  };

  const handleRemoveImportRow = (localId: string) => {
    setImportRows((prev) => prev.filter((r) => r.localId !== localId));
  };

  const handleConfirmImport = async () => {
    if (isImporting || validImportRows.length === 0) return;
    setImportSubmitError(null);
    setIsImporting(true);
    const payloads = validImportRows.map((row) => ({
      name: row.name.trim(),
      email: row.email.trim().toLowerCase(),
      password: '',
      role: row.role,
      identifier: row.identifier.trim(),
      departmentOrClass: row.departmentOrClass.trim(),
    }));
    try {
      const result = await onCreateUsersBatch(payloads);
      if (result.ok !== true) {
        setImportSubmitError('error' in result ? result.error : 'Impor massal pengguna gagal diproses server.');
        return;
      }
      const skippedCount = Math.max(0, payloads.length - result.insertedCount);
      setImportResult({
        insertedCount: result.insertedCount,
        skippedCount,
        createdCredentials: result.createdCredentials,
      });
      setImportPasteText('');
      setImportParseError(null);
      onShowToast(`Berhasil membuat ${result.insertedCount} akun baru di server.`);
    } catch {
      setImportSubmitError('Terjadi kesalahan saat menghubungi server. Silakan coba lagi.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleCopyAllCredentials = async () => {
    if (!importResult || importResult.createdCredentials.length === 0) return;
    const lines = [
      ['Nama', 'Email', 'Peran', 'Kata Sandi Sementara'].join('\t'),
      ...importResult.createdCredentials.map((c) =>
        [c.name, c.email, c.role, c.temporaryPassword].join('\t'),
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedCredentials(true);
      setTimeout(() => setCopiedCredentials(false), 2500);
    } catch {
      onShowToast('Gagal menyalin otomatis. Salin kata sandi secara manual.');
    }
  };

  return (
    <AnimatedModal
      open={open}
      onClose={handleCloseSafely}
      closeOnBackdrop={!isImporting}
      maxWidthClass={importResult ? 'max-w-2xl' : 'max-w-5xl'}
      ariaLabel="Format Tabel & Import Massal Siswa / Guru"
    >
      <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
        <div className="min-w-0 pr-3">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">
              {importResult
                ? 'Hasil Import Massal Akun'
                : 'Format Tabel & Import Massal Siswa / Guru (Tanpa Koma)'}
            </span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {importResult
              ? 'Simpan daftar kata sandi sementara berikut sebelum menutup jendela ini.'
              : 'Isi langsung dalam tabel di bawah, unggah Template Excel (.XLS), atau salin-tempel langsung sel tabel dari Excel / Google Sheets'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleCloseSafely}
          disabled={isImporting}
          aria-label="Tutup modal"
          className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-50 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {importResult ? (
        <div className="flex flex-col max-h-[80vh]">
          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-emerald-900">
                  {importResult.insertedCount} akun berhasil dibuat di database.
                </p>
                {importResult.skippedCount > 0 && (
                  <p className="text-xs text-amber-800 mt-1 font-medium">
                    {importResult.skippedCount} baris dilewati oleh server (email sudah terdaftar atau data tidak lengkap).
                  </p>
                )}
                {importResult.insertedCount === 0 && importResult.skippedCount > 0 && (
                  <p className="text-xs text-slate-600 mt-1">
                    Tidak ada akun baru yang masuk. Periksa kembali email yang sudah terdaftar lalu ulangi impor untuk baris yang belum terdaftar.
                  </p>
                )}
              </div>
            </div>

            {importResult.createdCredentials.length > 0 ? (
              <>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                  Kata sandi sementara dibuat secara acak oleh server dan <strong>hanya ditampilkan satu kali di sini</strong>. Pengguna <strong>wajib mengganti kata sandi</strong> saat login pertama. Segera salin atau catat daftar ini.
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-bold text-slate-700">
                    Daftar Kredensial Sementara ({importResult.createdCredentials.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopyAllCredentials()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedCredentials ? 'Tersalin!' : 'Salin Semua (Excel/TSV)'}</span>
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
                      {importResult.createdCredentials.map((cred) => (
                        <tr key={cred.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">{cred.name}</td>
                          <td className="py-2 px-3 font-mono text-slate-600 break-all">{cred.email}</td>
                          <td className="py-2 px-3 font-mono font-bold text-slate-900 select-all whitespace-nowrap">
                            {cred.temporaryPassword}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-600">
                Server tidak mengembalikan daftar kata sandi sementara. Gunakan fitur Reset Kata Sandi Admin untuk akun yang telah dibuat.
              </p>
            )}
          </div>
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              Selesai &amp; Tutup
            </button>
          </div>
        </div>
      ) : (
      <>

      <div className="p-6 space-y-5 overflow-y-auto">
        {/* Target role selector & template actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg">
            {(
              [
                { id: 'siswa', label: 'Format Tabel Siswa' },
                { id: 'guru', label: 'Format Tabel Guru' },
                { id: 'mixed', label: 'Gabungan (Siswa & Guru)' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSwitchImportMode(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  importMode === item.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleDownloadImportTemplate(importMode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Template Excel (.XLS)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(buildTabSeparatedTable(importMode))
                  .catch(() => {});
                setCopiedImportFormat(true);
                setTimeout(() => setCopiedImportFormat(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedImportFormat ? 'Tabel Disalin!' : 'Salin Format Tabel'}</span>
            </button>
          </div>
        </div>

        {/* Visual Reference Table Format (No Commas) */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              Struktur Kolom Tabel ({importMode === 'siswa' ? 'Siswa' : importMode === 'guru' ? 'Guru' : 'Siswa & Guru'})
            </span>
            <span className="text-[11px] text-slate-300">
              Format kolom tabel terpisah (tanpa pemisah koma)
            </span>
          </div>
          <div className="overflow-x-auto overscroll-x-contain">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                  {USER_TABLE_TEMPLATES[importMode].headers.map((h) => (
                    <th
                      key={`ref-hdr-${h}`}
                      className="py-2 px-3 font-bold border-r border-slate-200 last:border-r-0 whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                <tr>
                  <td
                    colSpan={USER_TABLE_TEMPLATES[importMode].headers.length}
                    className="py-2.5 px-3 text-slate-600 text-[11px]"
                  >
                    NISN &amp; Kelas wajib diisi untuk siswa; NIP &amp; Mata Pelajaran wajib diisi untuk guru. Kolom Kata Sandi dapat dikosongkan — server membuat kata sandi sementara acak dan mewajibkan pergantian saat login pertama.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Paste from Excel / Upload File Bar */}
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="text-xs font-bold text-slate-800">
              Tempel Langsung dari Tabel Excel / Google Sheets (atau Upload File)
            </label>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-indigo-600" />
              <span>Pilih File .XLS / .TSV / .TXT</span>
              <input
                type="file"
                accept=".xls,.tsv,.txt,application/vnd.ms-excel,text/tab-separated-values,text/plain"
                onChange={handleUploadImportFile}
                className="hidden"
              />
            </label>
          </div>
          <textarea
            rows={2}
            value={importPasteText}
            onChange={(e) => handleApplyPastedTable(e.target.value)}
            placeholder="Blok sel tabel di Excel / Google Sheets (tanpa koma) lalu tekan Ctrl+V di sini — otomatis masuk ke tabel di bawah..."
            className="w-full px-3.5 py-2 rounded-lg border border-slate-200 bg-white focus:border-indigo-600 outline-none font-mono text-xs leading-relaxed"
          />
          {isParsingImport && (
            <LoadingIndicator label="Memvalidasi tabel..." size="xs" tone="emerald" />
          )}
          {importParseError && (
            <p className="text-xs font-semibold text-red-600">{importParseError}</p>
          )}
        </div>

        {/* Interactive Editable Import Table */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Tabel Input Data Import ({validatedImportRows.length} Baris)
              </h4>
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                {validImportRows.length} Siap Diimpor
              </span>
              {issueImportCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                  {issueImportCount} Perlu Diperbaiki / Duplikat
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                setImportRows((prev) => [...prev, createBlankImportRow(importMode)])
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Baris Tabel</span>
            </button>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-x-auto overscroll-x-contain max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100 border-b border-slate-200 text-slate-600 uppercase text-[10px] sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 w-10 text-center">
                    No
                  </th>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 w-24">
                    Peran
                  </th>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 min-w-40">
                    Nama Lengkap
                  </th>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 min-w-44">
                    Email Login
                  </th>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 min-w-32">
                    {importMode === 'guru' ? 'NIP' : importMode === 'siswa' ? 'NISN' : 'NISN / NIP'}
                  </th>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 min-w-32">
                    {importMode === 'guru'
                      ? 'Mata Pelajaran'
                      : importMode === 'siswa'
                        ? 'Kelas'
                        : 'Kelas / Mapel'}
                  </th>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 min-w-36">
                    Kata Sandi (Opsional)
                  </th>
                  <th className="py-2.5 px-2.5 font-bold border-r border-slate-200 min-w-28">
                    Status
                  </th>
                  <th className="py-2.5 px-2 font-bold text-center w-10">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {validatedImportRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-400">
                      Belum ada baris data. Klik &quot;Tambah Baris Tabel&quot; atau tempel sel langsung dari Excel di kolom tempel.
                    </td>
                  </tr>
                ) : (
                  validatedImportRows.map((row) => {
                    const rawRow = importRowsById.get(row.localId);
                    return (
                      <tr
                        key={row.localId}
                        className={row.status === 'valid' ? 'bg-white' : 'bg-red-50/30'}
                      >
                        <td className="p-1.5 text-center font-mono text-slate-400 border-r border-slate-200">
                          {row.rowNumber}
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <select
                            value={row.role}
                            onChange={(e) =>
                              handleUpdateImportRow(row.localId, {
                                role: e.target.value as UserRole,
                              })
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-bold text-[11px] uppercase outline-none"
                          >
                            <option value="siswa">Siswa</option>
                            <option value="guru">Guru</option>
                          </select>
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) =>
                              handleUpdateImportRow(row.localId, { name: e.target.value })
                            }
                            placeholder="Nama lengkap..."
                            className="w-full px-2 py-1.5 rounded-md border border-slate-200 focus:border-indigo-600 outline-none text-xs"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="email"
                            value={row.email}
                            onChange={(e) =>
                              handleUpdateImportRow(row.localId, { email: e.target.value })
                            }
                            placeholder="email@auraexam.sch.id"
                            className="w-full px-2 py-1.5 rounded-md border border-slate-200 focus:border-indigo-600 outline-none font-mono text-[11px]"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="text"
                            value={rawRow?.identifier ?? ''}
                            onChange={(e) =>
                              handleUpdateImportRow(row.localId, {
                                identifier: e.target.value,
                              })
                            }
                            placeholder={row.role === 'guru' ? 'NIP 199...' : 'NISN 007...'}
                            className="w-full px-2 py-1.5 rounded-md border border-slate-200 focus:border-indigo-600 outline-none font-mono text-[11px]"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="text"
                            value={rawRow?.departmentOrClass ?? ''}
                            onChange={(e) =>
                              handleUpdateImportRow(row.localId, {
                                departmentOrClass: e.target.value,
                              })
                            }
                            placeholder={row.role === 'guru' ? 'Matematika' : 'XII IPA 1'}
                            className="w-full px-2 py-1.5 rounded-md border border-slate-200 focus:border-indigo-600 outline-none text-xs"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="text"
                            value={rawRow?.password ?? ''}
                            onChange={(e) =>
                              handleUpdateImportRow(row.localId, { password: e.target.value })
                            }
                            placeholder="Otomatis dibuat server"
                            className="w-full px-2 py-1.5 rounded-md border border-slate-200 focus:border-indigo-600 outline-none text-[11px]"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          {row.status === 'valid' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Siap
                            </span>
                          ) : (
                            <span className="text-red-600 font-semibold text-[11px] leading-tight block">
                              {row.errorMessage}
                            </span>
                          )}
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveImportRow(row.localId)}
                            title="Hapus baris"
                            className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 space-y-2.5 shrink-0">
        {importSubmitError && (
          <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {importSubmitError}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={isImporting}
            onClick={() => {
              setImportRows([createBlankImportRow(importMode)]);
              setImportPasteText('');
              setImportParseError(null);
              setImportSubmitError(null);
            }}
            className="px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/70 disabled:opacity-50"
          >
            Reset Tabel
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCloseSafely}
              disabled={isImporting}
              className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200/70 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isImporting || validImportRows.length === 0}
              onClick={() => void handleConfirmImport()}
              aria-busy={isImporting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors"
            >
              {isImporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{isImporting ? 'Mengimpor...' : `Import ${validImportRows.length} Akun`}</span>
            </button>
          </div>
        </div>
      </div>
      </>
      )}
    </AnimatedModal>
  );
});

export default AdminBulkImportModal;
