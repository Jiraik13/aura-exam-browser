import React, { memo, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Eye, Lock, Search, Trash2, X } from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { Exam, ExamAttempt, UserRole } from '../../types';
import { getExamQuestionCount } from '../../utils/questionMeta';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PaginationBar } from '../ui/PaginationBar';
import {
  PastelStatusPill,
  ResponsiveDataTable,
  TableStatusBadge,
} from '../ui/ResponsiveDataTable';
import { TableSkeleton } from '../ui/ViewSkeleton';

interface TeacherProctoringPanelProps {
  currentUserId?: string;
  currentUserRole?: UserRole;
  exams: Exam[];
  attempts: ExamAttempt[];
  isLoading?: boolean;
  onDeleteAttempt: (attemptId: string) => void;
}

function getAttemptBadge(status: ExamAttempt['status']): TableStatusBadge {
  if (status === 'submitted') return { label: 'Selesai', tone: 'emerald' };
  if (status === 'locked') return { label: 'Terkunci', tone: 'rose' };
  return { label: 'Mengerjakan', tone: 'sky' };
}

export const TeacherProctoringPanel = memo(function TeacherProctoringPanel({
  currentUserId,
  currentUserRole,
  exams,
  attempts,
  isLoading = false,
  onDeleteAttempt,
}: TeacherProctoringPanelProps) {
  const [proctoringExamFilter, setProctoringExamFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 220);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedAttempt, setSelectedAttempt] = useState<ExamAttempt | null>(null);
  const [resetTargetAttempt, setResetTargetAttempt] = useState<ExamAttempt | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [proctoringExamFilter, debouncedSearch, pageSize]);

  const examOwnerById = useMemo(
    () => new Map(exams.map((e) => [e.id, e.createdBy])),
    [exams],
  );

  const proctoringExamOptions: DropdownOption<string>[] = useMemo(
    () => [
      { value: 'all', label: `Semua Ujian (${attempts.length})` },
      ...exams.map((ex) => ({
        value: ex.id,
        label: ex.title,
        description: `${ex.subject} • ${getExamQuestionCount(ex)} soal`,
      })),
    ],
    [attempts.length, exams],
  );

  const filteredAttempts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return attempts.filter((a) => {
      if (proctoringExamFilter !== 'all' && a.examId !== proctoringExamFilter) return false;
      if (!q) return true;
      return (
        a.studentName.toLowerCase().includes(q) ||
        a.studentIdentifier.toLowerCase().includes(q) ||
        a.studentClass.toLowerCase().includes(q) ||
        a.examTitle.toLowerCase().includes(q)
      );
    });
  }, [attempts, proctoringExamFilter, debouncedSearch]);

  const safePage = Math.min(
    currentPage,
    Math.max(1, Math.ceil(filteredAttempts.length / pageSize)),
  );

  const paginatedAttempts = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAttempts.slice(start, start + pageSize);
  }, [filteredAttempts, safePage, pageSize]);

  const canResetAttempt = (att: ExamAttempt) =>
    currentUserRole === 'admin' ||
    Boolean(currentUserId && examOwnerById.get(att.examId) === currentUserId);

  return (
    <>
      <div className="bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Monitoring &amp; Proctoring Siswa</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau status pengerjaan, deteksi kecurangan, dan kelola pembukaan kunci sesi.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari siswa, kelas, ujian..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:border-slate-900 outline-none transition-colors"
              />
            </div>
            <AnimatedDropdown<string>
              value={proctoringExamFilter}
              options={proctoringExamOptions}
              align="right"
              ariaLabel="Filter ujian monitoring proctoring"
              buttonClassName="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 min-w-[200px]"
              onChange={(val) => setProctoringExamFilter(val)}
            />
          </div>
        </div>

        {isLoading && attempts.length === 0 ? (
          <div className="p-4">
            <TableSkeleton rows={6} />
          </div>
        ) : (
          <>
            <ResponsiveDataTable<ExamAttempt>
              embedded
              data={paginatedAttempts}
              getRowKey={(att) => att.id}
              ariaLabel="Tabel Monitoring dan Proctoring Siswa"
              emptyTitle="Belum ada aktivitas peserta"
              emptyDescription="Belum ada aktivitas pengerjaan peserta yang cocok dengan filter ujian atau kata kunci pencarian ini."
              mobilePrimaryTitle={(att) => att.studentName}
              mobilePrimarySubtitle={(att) =>
                `${att.studentIdentifier} · ${att.studentClass}`
              }
              mobileStatus={(att) => getAttemptBadge(att.status)}
              mobileSecondaryFields={[
                { label: 'Paket Ujian', value: (att) => att.examTitle },
                {
                  label: 'Pelanggaran',
                  numeric: true,
                  value: (att) => (
                    <span
                      className={
                        att.violations.length > 0
                          ? 'text-rose-600 font-semibold'
                          : 'text-emerald-700 font-semibold'
                      }
                    >
                      {att.violations.length} insiden
                    </span>
                  ),
                },
                {
                  label: 'Kunci Sesi',
                  value: (att) =>
                    att.status === 'locked' ? 'Reset via Admin' : 'Normal',
                },
              ]}
              mobileMetricLabel="Nilai / Progres"
              mobileMetricValue={(att) =>
                att.status === 'submitted'
                  ? `${att.percentage}%`
                  : `${Object.keys(att.answers).length} soal · ${Math.floor(att.elapsedSeconds / 60)}m`
              }
              tabletStickyHeader="Peserta"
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
                  render: (att) => <PastelStatusPill badge={getAttemptBadge(att.status)} />,
                },
                {
                  id: 'exam',
                  header: 'Paket Ujian',
                  minWidthClass: 'min-w-[195px]',
                  render: (att) => (
                    <div className="max-w-[220px]">
                      <p className="font-medium text-slate-800 truncate">{att.examTitle}</p>
                      {att.status === 'locked' && (
                        <p className="text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1 mt-0.5">
                          <Lock className="w-3 h-3" />
                          <span>Reset via Admin</span>
                        </p>
                      )}
                    </div>
                  ),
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
                          : 'text-emerald-700 font-semibold'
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
                  render: (att) =>
                    att.status === 'submitted' ? (
                      <span className="font-semibold text-slate-900">{att.percentage}%</span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    ),
                },
              ]}
              desktopColumns={[
                {
                  id: 'student',
                  header: 'Peserta',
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
                  header: 'Ujian',
                  widthClass: 'max-w-[260px]',
                  render: (att) => (
                    <div className="max-w-[250px]">
                      <p className="font-medium text-slate-800 truncate">{att.examTitle}</p>
                      {att.status === 'locked' && (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 mt-0.5"
                          title="Pembukaan kunci / reset ujian hanya dapat dilakukan oleh Administrator"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Reset via Admin</span>
                        </span>
                      )}
                    </div>
                  ),
                },
                {
                  id: 'status',
                  header: 'Status',
                  render: (att) => <PastelStatusPill badge={getAttemptBadge(att.status)} />,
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
                          : 'text-emerald-700 font-semibold'
                      }
                    >
                      {att.violations.length} insiden
                    </span>
                  ),
                },
                {
                  id: 'score',
                  header: 'Nilai',
                  align: 'right',
                  numeric: true,
                  render: (att) =>
                    att.status === 'submitted' ? (
                      <span className="font-semibold text-slate-900">{att.percentage}%</span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    ),
                },
              ]}
              actions={[
                {
                  id: 'log',
                  label: 'Log Pelanggaran',
                  tooltip: 'Lihat log pelanggaran dan rincian sesi',
                  icon: Eye,
                  onClick: (att) => setSelectedAttempt(att),
                },
                {
                  id: 'reset',
                  label: 'Reset Percobaan',
                  tooltip: 'Reset percobaan peserta ini',
                  icon: Trash2,
                  tone: 'danger',
                  hidden: (att) => !canResetAttempt(att),
                  onClick: (att) => setResetTargetAttempt(att),
                },
              ]}
            />
            <PaginationBar
              embedded
              currentPage={currentPage}
              totalItems={filteredAttempts.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="sesi peserta"
            />
          </>
        )}
      </div>

      {/* Attempt Violation Detail Modal */}
      <AnimatedModal
        open={Boolean(selectedAttempt)}
        onClose={() => setSelectedAttempt(null)}
        maxWidthClass="max-w-lg"
        ariaLabel={
          selectedAttempt
            ? `Detail pelanggaran ${selectedAttempt.studentName}`
            : 'Detail pelanggaran'
        }
      >
        {selectedAttempt && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-3">
                <h3 className="font-bold text-slate-900 truncate">{selectedAttempt.studentName}</h3>
                <p className="text-xs font-mono text-slate-500">
                  {selectedAttempt.studentIdentifier} • {selectedAttempt.studentClass}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAttempt(null)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">Status</p>
                  <p className="text-xs font-bold text-slate-800 uppercase mt-1">
                    {selectedAttempt.status}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">Nilai</p>
                  <p className="text-xs font-mono font-bold text-slate-800 mt-1">
                    {selectedAttempt.percentage}%
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">Insiden</p>
                  <p className="text-xs font-mono font-bold text-red-600 mt-1">
                    {selectedAttempt.violations.length}
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Riwayat Pelanggaran Integritas
                </h4>
                {selectedAttempt.violations.length === 0 ? (
                  <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 p-3 rounded-lg">
                    Tidak ada pelanggaran terdeteksi. Sesi bersih.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedAttempt.violations.map((v) => (
                      <div
                        key={v.id}
                        className="p-3 rounded-lg bg-red-50 border border-red-200/80 text-xs"
                      >
                        <div className="flex items-center justify-between font-bold text-red-700">
                          <span className="inline-flex items-center gap-1 uppercase">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {v.type.replace('_', ' ')}
                          </span>
                          <span className="font-mono">
                            {new Date(v.timestamp).toLocaleTimeString('id-ID')}
                          </span>
                        </div>
                        <p className="text-red-800 mt-1">{v.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* Confirm Reset Attempt Modal */}
      <AnimatedModal
        open={Boolean(resetTargetAttempt)}
        onClose={() => setResetTargetAttempt(null)}
        maxWidthClass="max-w-sm"
        panelClassName="bg-white rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/10 overflow-hidden p-5 sm:p-6 space-y-4"
        ariaLabel="Konfirmasi Reset Percobaan Ujian"
      >
        {resetTargetAttempt && (
          <>
            <h3 className="font-bold text-slate-900 text-sm">Reset Percobaan Ujian?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Percobaan ujian milik{' '}
              <span className="font-bold text-slate-900">
                {resetTargetAttempt.studentName}
              </span>{' '}
              pada paket <span className="font-semibold">{resetTargetAttempt.examTitle}</span>{' '}
              akan direset agar peserta dapat mengulang dari awal.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTargetAttempt(null)}
                className="min-h-[38px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = resetTargetAttempt;
                  setResetTargetAttempt(null);
                  onDeleteAttempt(target.id);
                }}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                Ya, Reset Percobaan
              </button>
            </div>
          </>
        )}
      </AnimatedModal>
    </>
  );
});

export default TeacherProctoringPanel;
