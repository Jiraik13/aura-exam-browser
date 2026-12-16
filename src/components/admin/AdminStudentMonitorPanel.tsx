import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CameraOff,
  Clock,
  RefreshCw,
  Search,
  Unlock,
  X,
} from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { ExamAttempt } from '../../types';
import { getExamQuestionCount } from '../../utils/questionMeta';
import { AnimatedModal } from '../ui/AnimatedModal';
import { OptimizedImage } from '../ui/OptimizedImage';
import { PaginationBar } from '../ui/PaginationBar';
import {
  PastelStatusPill,
  ResponsiveDataTable,
  TableStatusBadge,
} from '../ui/ResponsiveDataTable';
import {
  StudentActivityItem,
  StudentMonitorFilter,
  StudentMonitorStats,
} from './adminTypes';

interface AdminStudentMonitorPanelProps {
  studentActivities: StudentActivityItem[];
  monitorStats: StudentMonitorStats;
  lockedAttemptsCount: number;
  monitorFilter: StudentMonitorFilter;
  isRefreshing?: boolean;
  onSetMonitorFilter: (filter: StudentMonitorFilter) => void;
  onSyncMysql: () => Promise<void>;
  onRequestResetAttempt: (attempt: ExamAttempt) => void;
}

export const AdminStudentMonitorPanel = memo(function AdminStudentMonitorPanel({
  studentActivities,
  monitorStats,
  lockedAttemptsCount,
  monitorFilter,
  isRefreshing = false,
  onSetMonitorFilter,
  onSyncMysql,
  onRequestResetAttempt,
}: AdminStudentMonitorPanelProps) {
  // Isolated search & preview modal state so typing does not re-render sidebar/overview
  const [monitorSearch, setMonitorSearch] = useState('');
  const debouncedMonitorSearch = useDebouncedValue(monitorSearch, 220);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [previewSnapshot, setPreviewSnapshot] = useState<{
    studentName: string;
    examTitle: string;
    snapshot: string;
  } | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [monitorFilter, debouncedMonitorSearch, pageSize]);

  const filteredStudentActivities = useMemo(() => {
    const q = debouncedMonitorSearch.trim().toLowerCase();
    return studentActivities.filter((item) => {
      if (monitorFilter === 'logged_in' && !item.hasLoggedIn) return false;
      if (monitorFilter === 'in_exam' && !item.isInExam) return false;
      if (!q) return true;
      return (
        item.student.name.toLowerCase().includes(q) ||
        item.student.identifier.toLowerCase().includes(q) ||
        item.student.departmentOrClass.toLowerCase().includes(q) ||
        (item.attempt?.examTitle.toLowerCase().includes(q) ?? false)
      );
    });
  }, [studentActivities, monitorFilter, debouncedMonitorSearch]);

  const safePage = Math.min(
    currentPage,
    Math.max(1, Math.ceil(filteredStudentActivities.length / pageSize)),
  );

  const paginatedActivities = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredStudentActivities.slice(start, start + pageSize);
  }, [filteredStudentActivities, safePage, pageSize]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-semibold text-slate-500">
            Siswa Online Sekarang
          </p>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-emerald-700 mt-2">
            {monitorStats.onlineStudents}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {monitorStats.loggedInStudents} dari {monitorStats.totalStudents} siswa pernah login
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-semibold text-slate-500">
            Sedang Mengerjakan Ujian
          </p>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-indigo-600 mt-2">
            {monitorStats.inExamStudents}
          </p>
          <p className="text-xs text-slate-500 mt-1">Sesi ujian berstatus in_progress</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-semibold text-slate-500">
            Kamera Pengawas Aktif
          </p>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-2">
            {monitorStats.cameraActiveCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Pengawasan kamera otomatis menyala</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <p className="text-xs font-semibold text-slate-500">
            Sesi Terkunci
          </p>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-rose-600 mt-2">
            {lockedAttemptsCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Butuh pembukaan kunci admin</p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 rounded-t-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Pemantauan Siswa Login &amp; Ujian Berlangsung
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Lihat daftar siswa yang sudah masuk ke portal, sedang mengerjakan ujian, dan status kamera pengawasnya
            </p>
          </div>
          <button
            type="button"
            disabled={isRefreshing}
            aria-busy={isRefreshing}
            onClick={() => void onSyncMysql()}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-500 text-white text-xs font-semibold shrink-0 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Menyegarkan...' : 'Segarkan Status'}</span>
          </button>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200">
            {(
              [
                { id: 'all', label: `Semua Siswa (${studentActivities.length})` },
                {
                  id: 'logged_in',
                  label: `Sudah Login (${monitorStats.loggedInStudents})`,
                },
                {
                  id: 'in_exam',
                  label: `Sedang Ujian (${monitorStats.inExamStudents})`,
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSetMonitorFilter(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  monitorFilter === item.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={monitorSearch}
              onChange={(e) => setMonitorSearch(e.target.value)}
              placeholder="Cari nama siswa, kelas, atau ujian..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:border-indigo-600 outline-none"
            />
          </div>
        </div>

          <ResponsiveDataTable<StudentActivityItem>
            embedded
            data={paginatedActivities}
            getRowKey={(item) => item.student.id}
            ariaLabel="Tabel Pemantauan Siswa Login dan Ujian"
            emptyTitle="Tidak ada data siswa untuk filter ini"
            emptyDescription="Ubah kata kunci pencarian atau pilih filter status peserta lainnya."
            mobilePrimaryTitle={(item) => item.student.name}
            mobilePrimarySubtitle={(item) =>
              `${item.student.identifier} · ${item.student.departmentOrClass}`
            }
            mobileStatus={({ attempt, isInExam, isOnline, hasLoggedIn }): TableStatusBadge => {
              if (attempt?.status === 'locked') {
                return { label: 'Terkunci', tone: 'rose' };
              }
              if (isInExam) {
                return { label: 'Sedang Ujian', tone: 'sky' };
              }
              if (attempt?.status === 'submitted') {
                return { label: `Selesai (${attempt.percentage}%)`, tone: 'emerald' };
              }
              if (isOnline) {
                return { label: 'Online', tone: 'emerald' };
              }
              if (hasLoggedIn) {
                return { label: 'Sudah Login', tone: 'amber' };
              }
              return { label: 'Belum Login', tone: 'slate' };
            }}
            mobileSecondaryFields={[
              {
                label: 'Paket Ujian',
                value: ({ attempt }) => attempt?.examTitle || 'Belum memulai ujian',
              },
              {
                label: 'Kamera',
                value: ({ attempt }) =>
                  attempt?.cameraStatus === 'active'
                    ? 'Aktif'
                    : attempt?.cameraStatus === 'denied'
                      ? 'Ditolak'
                      : attempt?.cameraStatus === 'unavailable'
                        ? 'Tidak Tersedia'
                        : '—',
              },
              {
                label: 'Pelanggaran',
                numeric: true,
                value: ({ attempt }) => (
                  <span
                    className={
                      (attempt?.violations.length ?? 0) > 0
                        ? 'text-rose-600 font-semibold'
                        : 'text-slate-600'
                    }
                  >
                    {attempt ? `${attempt.violations.length}x` : '0x'}
                  </span>
                ),
              },
            ]}
            mobileMetricLabel="Progres & Durasi"
            mobileMetricValue={({ attempt, exam }) => {
              if (!attempt) return 'Belum aktif';
              const totalQ = getExamQuestionCount(exam);
              const answeredQ = Object.keys(attempt.answers).length;
              const elapsedMin = Math.floor(attempt.elapsedSeconds / 60);
              return `${answeredQ}/${totalQ || '?'} soal · ${elapsedMin}m`;
            }}
            tabletStickyHeader="Siswa & Kelas"
            tabletStickyCell={({ student }) => (
              <div className="min-w-[165px] max-w-[205px]">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {student.name}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                  {student.identifier} · {student.departmentOrClass}
                </p>
              </div>
            )}
            tabletColumns={[
              {
                id: 'status',
                header: 'Status',
                render: ({ attempt, isInExam, isOnline, hasLoggedIn }) => {
                  const badge: TableStatusBadge =
                    attempt?.status === 'locked'
                      ? { label: 'Terkunci', tone: 'rose' }
                      : isInExam
                        ? { label: 'Sedang Ujian', tone: 'sky' }
                        : attempt?.status === 'submitted'
                          ? { label: `Selesai (${attempt.percentage}%)`, tone: 'emerald' }
                          : isOnline
                            ? { label: 'Online', tone: 'emerald' }
                            : hasLoggedIn
                              ? { label: 'Sudah Login', tone: 'slate' }
                              : { label: 'Belum Login', tone: 'slate' };
                  return <PastelStatusPill badge={badge} />;
                },
              },
              {
                id: 'exam',
                header: 'Ujian & Progres',
                minWidthClass: 'min-w-[200px]',
                render: ({ attempt, exam }) => {
                  if (!attempt) {
                    return <span className="text-slate-400">Belum memulai ujian</span>;
                  }
                  const totalQ = getExamQuestionCount(exam);
                  const answeredQ = Object.keys(attempt.answers).length;
                  const elapsedMin = Math.floor(attempt.elapsedSeconds / 60);
                  return (
                    <div className="max-w-[220px]">
                      <p className="font-medium text-slate-800 truncate">
                        {attempt.examTitle}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {answeredQ}/{totalQ || '?'} soal · {elapsedMin}m ·{' '}
                        <span
                          className={
                            attempt.violations.length > 0
                              ? 'text-rose-600 font-semibold'
                              : ''
                          }
                        >
                          {attempt.violations.length}x pelanggaran
                        </span>
                      </p>
                    </div>
                  );
                },
              },
              {
                id: 'camera',
                header: 'Kamera',
                render: ({ attempt }) =>
                  attempt?.cameraStatus === 'active' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <Camera className="w-3.5 h-3.5" />
                      Aktif
                    </span>
                  ) : attempt?.cameraStatus === 'denied' ? (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                      <CameraOff className="w-3.5 h-3.5" />
                      Ditolak
                    </span>
                  ) : attempt?.cameraStatus === 'unavailable' ? (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                      <CameraOff className="w-3.5 h-3.5" />
                      Kosong
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  ),
              },
            ]}
            desktopColumns={[
              {
                id: 'student',
                header: 'Siswa & Kelas',
                render: ({ student }) => (
                  <div>
                    <p className="font-semibold text-slate-900">{student.name}</p>
                    <p className="text-xs font-mono tabular-nums text-slate-500">
                      {student.identifier} · {student.departmentOrClass}
                    </p>
                  </div>
                ),
              },
              {
                id: 'login',
                header: 'Status Sesi',
                render: ({ attempt, isInExam, isOnline, hasLoggedIn, session }) => {
                  const badge: TableStatusBadge =
                    attempt?.status === 'locked'
                      ? { label: 'Terkunci', tone: 'rose' }
                      : isInExam
                        ? { label: 'Sedang Ujian', tone: 'sky' }
                        : attempt?.status === 'submitted'
                          ? { label: 'Selesai', tone: 'emerald' }
                          : isOnline
                            ? { label: 'Online', tone: 'emerald' }
                            : hasLoggedIn
                              ? { label: 'Sudah Logout', tone: 'slate' }
                              : { label: 'Belum Login', tone: 'slate' };
                  return (
                    <div className="space-y-1">
                      <PastelStatusPill badge={badge} />
                      {session && (
                        <p className="text-[11px] text-slate-400 font-mono tabular-nums truncate max-w-[180px]">
                          {new Date(session.lastActiveAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {session.deviceInfo}
                        </p>
                      )}
                    </div>
                  );
                },
              },
              {
                id: 'exam',
                header: 'Aktivitas Ujian',
                widthClass: 'max-w-[260px]',
                render: ({ attempt }) =>
                  attempt ? (
                    <p className="font-medium text-slate-800 truncate max-w-[240px]">
                      {attempt.examTitle}
                    </p>
                  ) : (
                    <span className="text-slate-400">Belum memulai ujian</span>
                  ),
              },
              {
                id: 'progress',
                header: 'Progres',
                align: 'right',
                numeric: true,
                render: ({ attempt, exam }) => {
                  if (!attempt) return <span className="text-slate-400">—</span>;
                  const totalQ = getExamQuestionCount(exam);
                  const answeredQ = Object.keys(attempt.answers).length;
                  return `${answeredQ}/${totalQ || '?'}`;
                },
              },
              {
                id: 'duration',
                header: 'Durasi',
                align: 'right',
                numeric: true,
                render: ({ attempt }) =>
                  attempt ? (
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {Math.floor(attempt.elapsedSeconds / 60)}m
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  ),
              },
              {
                id: 'violations',
                header: 'Pelanggaran',
                align: 'right',
                numeric: true,
                render: ({ attempt }) =>
                  attempt ? (
                    <span
                      className={
                        attempt.violations.length > 0
                          ? 'text-rose-600 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      {attempt.violations.length}x
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  ),
              },
              {
                id: 'camera',
                header: 'Kamera',
                render: ({ student, attempt }) =>
                  attempt?.cameraStatus === 'active' ? (
                    <div className="flex items-center gap-2">
                      {attempt.cameraSnapshot && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSnapshot({
                              studentName: student.name,
                              examTitle: attempt.examTitle,
                              snapshot: attempt.cameraSnapshot!,
                            })
                          }
                          className="w-10 h-7 rounded-md overflow-hidden border border-emerald-300 bg-slate-900 shrink-0 hover:ring-2 hover:ring-emerald-400"
                          title="Perbesar tangkapan kamera"
                        >
                          <OptimizedImage
                            src={attempt.cameraSnapshot}
                            alt={`Kamera ${student.name}`}
                            width={40}
                            height={28}
                            wrapperClassName="w-full h-full"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <Camera className="w-3.5 h-3.5" />
                        Aktif
                      </span>
                    </div>
                  ) : attempt?.cameraStatus === 'denied' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                      <CameraOff className="w-3.5 h-3.5" />
                      Ditolak
                    </span>
                  ) : attempt?.cameraStatus === 'unavailable' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                      <CameraOff className="w-3.5 h-3.5" />
                      Kosong
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  ),
              },
            ]}
            actions={[
              {
                id: 'camera-preview',
                label: 'Lihat Foto Kamera',
                tooltip: 'Perbesar foto kamera pengawas',
                icon: Camera,
                hidden: ({ attempt }) => !attempt?.cameraSnapshot,
                onClick: ({ student, attempt }) => {
                  if (!attempt?.cameraSnapshot) return;
                  setPreviewSnapshot({
                    studentName: student.name,
                    examTitle: attempt.examTitle,
                    snapshot: attempt.cameraSnapshot,
                  });
                },
              },
              {
                id: 'reset-attempt',
                label: 'Reset Kunci Ujian',
                tooltip: 'Buka kunci sesi tanpa menghapus jawaban tersimpan',
                icon: Unlock,
                tone: 'danger',
                hidden: ({ attempt }) => attempt?.status !== 'locked',
                onClick: ({ attempt }) => {
                  if (attempt) onRequestResetAttempt(attempt);
                },
              },
            ]}
          />
      </div>

      <PaginationBar
        currentPage={currentPage}
        totalItems={filteredStudentActivities.length}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        itemLabel="siswa"
      />

      {/* Camera Snapshot Preview Modal */}
      <AnimatedModal
        open={Boolean(previewSnapshot)}
        onClose={() => setPreviewSnapshot(null)}
        maxWidthClass="max-w-md"
        backdropClassName="bg-slate-900/70 backdrop-blur-[2px]"
        ariaLabel={previewSnapshot?.studentName ?? 'Pratinjau Kamera Pengawas'}
      >
        {previewSnapshot && (
          <>
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 text-sm truncate">
                  {previewSnapshot.studentName}
                </h3>
                <p className="text-xs text-slate-500 truncate max-w-xs">
                  {previewSnapshot.examTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSnapshot(null)}
                aria-label="Tutup pratinjau kamera"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 bg-slate-950">
              <OptimizedImage
                src={previewSnapshot.snapshot}
                alt={`Kamera Pengawas ${previewSnapshot.studentName}`}
                priority
                wrapperClassName="w-full aspect-video rounded-xl border border-slate-800 bg-slate-900"
                className="w-full h-full object-cover"
              />
            </div>
          </>
        )}
      </AnimatedModal>
    </div>
  );
});

export default AdminStudentMonitorPanel;
