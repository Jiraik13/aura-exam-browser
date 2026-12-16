import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardCopy,
  Edit3,
  Eye,
  FileText,
  Image as ImageIcon,
  MinusCircle,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useDebouncedCallback, useDebouncedValue } from '../../hooks/useDebounce';
import {
  Exam,
  PaginatedQuestionsResult,
  Question,
  QuestionDetailResult,
  QuestionSummaryItem,
  QuestionType,
  UserRole,
} from '../../types';
import { getUserAllowedExamClasses } from '../../utils/classAccess';
import {
  getEffectiveQuestionClass,
  getEffectiveQuestionCode,
  getEffectiveQuestionSubject,
  getEffectiveQuestionTopic,
  getExamQuestionCount,
  getQuestionTypeLabel,
  isQuestionActive,
} from '../../utils/questionMeta';
import { stripMarkupForPlainSnippet } from '../../utils/richQuestionContent';
import { MultiClassSelector } from '../MultiClassSelector';
import { RichInlineText } from '../RichQuestionContent';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { LoadingIndicator } from '../ui/LoadingIndicator';
import { PaginationBar } from '../ui/PaginationBar';
import {
  PastelStatusPill,
  ResponsiveDataTable,
  TableStatusBadge,
} from '../ui/ResponsiveDataTable';
import { TextTooltip } from '../ui/TextTooltip';
import { QuestionBankTableSkeleton } from '../ui/ViewSkeleton';
import { TeacherQuestionDetailModal } from './TeacherQuestionDetailModal';

type StatusFilter = 'all' | 'active' | 'inactive';

const TYPE_FILTER_OPTIONS: DropdownOption<'all' | QuestionType>[] = [
  { value: 'all', label: 'Jenis: Semua' },
  { value: 'multiple-choice', label: 'Jenis: PG' },
  { value: 'complex-multiple-choice', label: 'Jenis: PG Kompleks' },
  { value: 'essay', label: 'Jenis: Esai' },
  { value: 'true-false', label: 'Jenis: Benar / Salah' },
];

const STATUS_FILTER_OPTIONS: DropdownOption<StatusFilter>[] = [
  { value: 'all', label: 'Status: Semua' },
  { value: 'active', label: 'Status: Aktif' },
  { value: 'inactive', label: 'Status: Nonaktif' },
];

function getQuestionTypeTone(type: QuestionType): TableStatusBadge['tone'] {
  if (type === 'multiple-choice') return 'sky';
  if (type === 'complex-multiple-choice') return 'amber';
  if (type === 'true-false') return 'emerald';
  return 'slate';
}

function getQuestionDisplaySnippet(item: QuestionSummaryItem): string {
  const rawSnippet = item.isTextTruncated ? `${item.textPreview}...` : item.textPreview;
  return stripMarkupForPlainSnippet(rawSnippet);
}

export interface TeacherQuestionListPageProps {
  currentUserId: string;
  currentUserRole: UserRole;
  allowedClasses?: string[];
  canManageExam?: boolean;
  lockReason?: string | null;
  editingExam: Exam;
  otherExamsCount: number;
  refreshNonce?: number;
  isLoading?: boolean;
  onGoToInputPage: () => void;
  onEditQuestion: (q: Question) => void;
  onToggleQuestionStatus: (
    examId: string,
    questionId: string,
    active: boolean,
  ) => Promise<void>;
  onFetchQuestionsPage: (
    examId: string,
    params: {
      page: number;
      pageSize: number;
      search?: string;
      type?: 'all' | QuestionType;
      status?: StatusFilter;
      force?: boolean;
    },
  ) => Promise<PaginatedQuestionsResult>;
  onFetchQuestionDetail: (
    examId: string,
    questionId: string,
    force?: boolean,
  ) => Promise<QuestionDetailResult | null>;
  onOpenCopyModal: () => void;
  onOpenTextModal: () => void;
  onUpdateExam: (
    examId: string,
    patch: Partial<Exam>,
  ) => Promise<{ ok: true } | { ok: false; error: string }> | void;
  onDeleteQuestion: (examId: string, questionId: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

export const TeacherQuestionListPage = memo(function TeacherQuestionListPage({
  currentUserId,
  currentUserRole,
  allowedClasses,
  canManageExam: canManageExamProp,
  lockReason,
  editingExam,
  otherExamsCount,
  refreshNonce = 0,
  isLoading = false,
  onGoToInputPage,
  onEditQuestion,
  onToggleQuestionStatus,
  onFetchQuestionsPage,
  onFetchQuestionDetail,
  onOpenCopyModal,
  onOpenTextModal,
  onUpdateExam,
  onDeleteQuestion,
  onShowToast,
}: TeacherQuestionListPageProps) {
  const canManageExam =
    canManageExamProp ??
    (currentUserRole === 'admin' || editingExam.createdBy === currentUserId);
  const effectiveAllowedClasses =
    allowedClasses ?? getUserAllowedExamClasses({ role: currentUserRole }, undefined);

  const [questionSearch, setQuestionSearch] = useState('');
  const debouncedQuestionSearch = useDebouncedValue(questionSearch, 250);
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionType>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);

  const [pageData, setPageData] = useState<PaginatedQuestionsResult | null>(null);
  const [isFetchingPage, setIsFetchingPage] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [localRefreshTick, setLocalRefreshTick] = useState(0);
  const [forceNextFetch, setForceNextFetch] = useState(false);
  const [busyQuestionId, setBusyQuestionId] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailIndex, setDetailIndex] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailQuestion, setDetailQuestion] = useState<Question | null>(null);
  const [detailCanViewKey, setDetailCanViewKey] = useState<boolean | undefined>(undefined);

  const [draftMeta, setDraftMeta] = useState({
    scheduledDate: editingExam.scheduledDate ?? '',
    scheduledStartTime: editingExam.scheduledStartTime ?? '',
    durationMinutes: editingExam.durationMinutes,
    passingScore: editingExam.passingScore,
    maxViolations: editingExam.security.maxViolations,
  });

  useEffect(() => {
    setDraftMeta({
      scheduledDate: editingExam.scheduledDate ?? '',
      scheduledStartTime: editingExam.scheduledStartTime ?? '',
      durationMinutes: editingExam.durationMinutes,
      passingScore: editingExam.passingScore,
      maxViolations: editingExam.security.maxViolations,
    });
  }, [
    editingExam.id,
    editingExam.scheduledDate,
    editingExam.scheduledStartTime,
    editingExam.durationMinutes,
    editingExam.passingScore,
    editingExam.security.maxViolations,
  ]);

  useEffect(() => {
    setCurrentPage(1);
    setQuestionSearch('');
    setTypeFilter('all');
    setStatusFilter('all');
    setShowSettingsPanel(false);
    setPageData(null);
    setFetchError(null);
    setDetailOpen(false);
    setDetailQuestion(null);
    setDetailLoading(false);
  }, [editingExam.id]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedQuestionSearch, typeFilter, statusFilter, pageSize]);

  useEffect(() => {
    let cancelled = false;
    setIsFetchingPage(true);
    setFetchError(null);
    const shouldForce = forceNextFetch || refreshNonce > 0;

    void onFetchQuestionsPage(editingExam.id, {
      page: currentPage,
      pageSize,
      search: debouncedQuestionSearch,
      type: typeFilter,
      status: statusFilter,
      force: shouldForce,
    })
      .then((res) => {
        if (cancelled) return;
        setPageData(res);
        if (res.page !== currentPage && res.totalPages >= 1 && currentPage > res.totalPages) {
          setCurrentPage(res.page);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setFetchError(
          err instanceof Error ? err.message : 'Gagal memuat daftar soal dari server.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsFetchingPage(false);
          setForceNextFetch(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    editingExam.id,
    currentPage,
    pageSize,
    debouncedQuestionSearch,
    typeFilter,
    statusFilter,
    refreshNonce,
    localRefreshTick,
    forceNextFetch,
    onFetchQuestionsPage,
  ]);

  const { debounced: debouncedUpdateExam } = useDebouncedCallback(
    (targetExamId: string, patch: Partial<Exam>) => {
      onUpdateExam(targetExamId, patch);
    },
    350,
  );

  const handleToggleSettings = useCallback(() => {
    setShowSettingsPanel((prev) => !prev);
  }, []);

  const handleOpenDetail = useCallback(
    async (item: QuestionSummaryItem) => {
      setDetailOpen(true);
      setDetailIndex(Math.max(0, item.rowNumber - 1));
      setDetailQuestion(null);
      setDetailCanViewKey(undefined);
      setDetailLoading(true);
      try {
        const detail = await onFetchQuestionDetail(editingExam.id, item.id);
        if (detail) {
          setDetailQuestion(detail.question);
          setDetailCanViewKey(detail.canViewAnswerKey);
        } else {
          setDetailOpen(false);
          onShowToast('Gagal memuat detail lengkap soal.');
        }
      } finally {
        setDetailLoading(false);
      }
    },
    [editingExam.id, onFetchQuestionDetail, onShowToast],
  );

  const handleEditSummaryItem = useCallback(
    async (item: QuestionSummaryItem) => {
      setBusyQuestionId(item.id);
      try {
        const detail = await onFetchQuestionDetail(editingExam.id, item.id);
        if (!detail) {
          onShowToast('Gagal memuat detail soal untuk diedit.');
          return;
        }
        onEditQuestion(detail.question);
      } finally {
        setBusyQuestionId(null);
      }
    },
    [editingExam.id, onFetchQuestionDetail, onEditQuestion, onShowToast],
  );

  const handleToggleStatusItem = useCallback(
    async (item: QuestionSummaryItem) => {
      setBusyQuestionId(item.id);
      try {
        const nextActive = !isQuestionActive(item);
        await onToggleQuestionStatus(editingExam.id, item.id, nextActive);
        setForceNextFetch(true);
        setLocalRefreshTick((t) => t + 1);
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Gagal mengubah status soal.',
        );
      } finally {
        setBusyQuestionId(null);
      }
    },
    [editingExam.id, onToggleQuestionStatus, onShowToast],
  );

  const handleDeleteSummaryItem = useCallback(
    async (item: QuestionSummaryItem) => {
      setBusyQuestionId(item.id);
      try {
        // Backend checks media reference counts in question_media_refs before deleting files
        await onDeleteQuestion(editingExam.id, item.id);
        setForceNextFetch(true);
        setLocalRefreshTick((t) => t + 1);
        onShowToast('Soal berhasil dihapus.');
      } catch (err) {
        onShowToast(
          err instanceof Error ? err.message : 'Gagal menghapus soal.',
        );
      } finally {
        setBusyQuestionId(null);
      }
    },
    [editingExam.id, onDeleteQuestion, onShowToast],
  );

  const items = pageData?.items ?? [];
  const totalFiltered = pageData?.total ?? 0;
  const totalInExam = pageData?.totalInExam ?? getExamQuestionCount(editingExam);
  const showInitialSkeleton = (isLoading || isFetchingPage) && pageData === null;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5">
        {/* Top Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Daftar Soal (<span className="font-mono tabular-nums">{totalInExam}</span>)
            </h2>
            <p className="text-xs text-slate-500">
              Ringkasan seluruh soal tersimpan · Klik Detail untuk melihat isi lengkap pertanyaan dan gambar
            </p>
          </div>

          {canManageExam && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onGoToInputPage}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Input Soal Baru</span>
              </button>

              <button
                type="button"
                onClick={onOpenCopyModal}
                disabled={otherExamsCount === 0}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-40 transition-colors"
              >
                <ClipboardCopy className="w-3.5 h-3.5 text-emerald-600" />
                <span>Salin Soal Guru Lain</span>
              </button>

              <button
                type="button"
                onClick={onOpenTextModal}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Import / Salin Teks</span>
              </button>

              <button
                type="button"
                onClick={handleToggleSettings}
                aria-expanded={showSettingsPanel}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Pengaturan Paket</span>
                {showSettingsPanel ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          )}
        </div>

        {currentUserRole === 'guru' &&
          editingExam.createdBy === currentUserId &&
          !canManageExam && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                {lockReason ||
                  'Mode hanya lihat: kelas peserta pada paket ujian ini berada di luar penugasan kelas Admin untuk akun Anda saat ini.'}
              </span>
            </div>
          )}

        {/* Collapsible Package & Security Settings */}
        {canManageExam && showSettingsPanel && (
          <div className="pb-5 border-b border-slate-100 grid lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Target Multi-Kelas & Jadwal Paket
              </h3>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Kelas yang Mengikuti Ujian Ini
                </label>
                <MultiClassSelector
                  compact
                  selectedClasses={editingExam.targetClasses}
                  availableClasses={effectiveAllowedClasses}
                  allowCustomInput={false}
                  emptyMessage="Belum ada kelas yang ditugaskan oleh Admin untuk akun Anda."
                  onChange={(nextClasses) =>
                    onUpdateExam(editingExam.id, { targetClasses: nextClasses })
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tanggal Ujian
                  </label>
                  <input
                    type="date"
                    value={draftMeta.scheduledDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftMeta((prev) => ({ ...prev, scheduledDate: val }));
                      debouncedUpdateExam(editingExam.id, {
                        scheduledDate: val || undefined,
                      });
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Jam Mulai Ujian
                  </label>
                  <input
                    type="time"
                    value={draftMeta.scheduledStartTime}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftMeta((prev) => ({ ...prev, scheduledStartTime: val }));
                      debouncedUpdateExam(editingExam.id, {
                        scheduledStartTime: val || undefined,
                      });
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={draftMeta.durationMinutes}
                    onChange={(e) => {
                      const val = Math.max(5, Number(e.target.value) || 30);
                      setDraftMeta((prev) => ({ ...prev, durationMinutes: val }));
                      debouncedUpdateExam(editingExam.id, { durationMinutes: val });
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">KKM (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={draftMeta.passingScore}
                    onChange={(e) => {
                      const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                      setDraftMeta((prev) => ({ ...prev, passingScore: val }));
                      debouncedUpdateExam(editingExam.id, { passingScore: val });
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Aturan Pengamanan Ujian
              </h3>
              <label className="flex items-center justify-between min-h-[36px] text-xs text-slate-700">
                <span>Wajib Mode Layar Penuh</span>
                <input
                  type="checkbox"
                  checked={editingExam.security.requireFullscreen}
                  onChange={(e) =>
                    onUpdateExam(editingExam.id, {
                      security: { ...editingExam.security, requireFullscreen: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-emerald-600"
                />
              </label>
              <label className="flex items-center justify-between min-h-[36px] text-xs text-slate-700">
                <span>Acak Urutan Soal</span>
                <input
                  type="checkbox"
                  checked={editingExam.security.shuffleQuestions}
                  onChange={(e) =>
                    onUpdateExam(editingExam.id, {
                      security: { ...editingExam.security, shuffleQuestions: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-emerald-600"
                />
              </label>
              <label className="flex items-center justify-between min-h-[36px] text-xs text-slate-700">
                <span>Tampilkan Nilai ke Siswa Setelah Selesai</span>
                <input
                  type="checkbox"
                  checked={editingExam.security.showResultToStudent}
                  onChange={(e) =>
                    onUpdateExam(editingExam.id, {
                      security: {
                        ...editingExam.security,
                        showResultToStudent: e.target.checked,
                      },
                    })
                  }
                  className="w-4 h-4 accent-emerald-600"
                />
              </label>
              <div className="pt-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1.5">
                  <span>Batas Pelanggaran Auto-Lock</span>
                  <span className="font-mono font-bold tabular-nums">{draftMeta.maxViolations}x</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={draftMeta.maxViolations}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraftMeta((prev) => ({ ...prev, maxViolations: val }));
                    debouncedUpdateExam(editingExam.id, {
                      security: {
                        ...editingExam.security,
                        maxViolations: val,
                      },
                    });
                  }}
                  className="w-full accent-emerald-600"
                />
              </div>
            </div>
          </div>
        )}

        {/* Search & Filter Row (Server-side API search & filter) */}
        {(totalInExam > 0 || questionSearch !== '' || typeFilter !== 'all' || statusFilter !== 'all') && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={questionSearch}
                onChange={(e) => setQuestionSearch(e.target.value)}
                placeholder="Cari kode soal, mapel, kelas, materi, atau pertanyaan..."
                className="w-full min-h-[40px] pl-10 pr-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isFetchingPage && pageData !== null && (
                <LoadingIndicator label="Memfilter..." size="xs" tone="emerald" />
              )}
              <AnimatedDropdown<'all' | QuestionType>
                value={typeFilter}
                options={TYPE_FILTER_OPTIONS}
                ariaLabel="Filter jenis soal"
                buttonClassName="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                onChange={setTypeFilter}
              />
              <AnimatedDropdown<StatusFilter>
                value={statusFilter}
                options={STATUS_FILTER_OPTIONS}
                ariaLabel="Filter status soal"
                buttonClassName="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                onChange={setStatusFilter}
              />
            </div>
          </div>
        )}

        {fetchError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center justify-between gap-3"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{fetchError}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setForceNextFetch(true);
                setLocalRefreshTick((t) => t + 1);
              }}
              className="px-3 py-1 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100 text-[11px] font-bold shrink-0"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* Content: Loading Skeleton / Empty / No Match / Proportional 9-Column Data Table */}
        {showInitialSkeleton ? (
          <QuestionBankTableSkeleton rows={6} />
        ) : totalInExam === 0 ? (
          <div className="py-16 px-4 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-4">
            <ClipboardCheck className="w-9 h-9 text-slate-400 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-700">Belum ada soal pada paket ini</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {canManageExam
                  ? 'Mulai tambahkan butir soal melalui halaman Input Soal, salin dari guru lain, atau impor teks soal.'
                  : 'Pemilik paket ujian belum menambahkan butir soal pada paket ini.'}
              </p>
            </div>
            {canManageExam && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onGoToInputPage}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Input Soal Pertama</span>
                </button>
              </div>
            )}
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
            Tidak ada soal yang cocok dengan filter atau kata kunci pencarian.
          </div>
        ) : (
          <div className="space-y-4">
            <div
              className={`transition-opacity duration-150 ${
                isFetchingPage ? 'opacity-70' : 'opacity-100'
              }`}
            >
              <ResponsiveDataTable<QuestionSummaryItem>
                data={items}
                getRowKey={(item) => item.id}
                ariaLabel="Tabel Bank Butir Soal Ujian"
                mobilePrimaryTitle={(item) => (
                  <RichInlineText content={getQuestionDisplaySnippet(item)} />
                )}
                mobilePrimarySubtitle={(item) => {
                  const zeroIdx = Math.max(0, item.rowNumber - 1);
                  const code = getEffectiveQuestionCode(item, zeroIdx, editingExam.subject);
                  const subject = getEffectiveQuestionSubject(item, editingExam);
                  const classLevel = getEffectiveQuestionClass(item, editingExam);
                  return `${code} · ${subject} · ${classLevel}`;
                }}
                mobileStatus={(item): TableStatusBadge => ({
                  label: isQuestionActive(item) ? 'Aktif' : 'Nonaktif',
                  tone: isQuestionActive(item) ? 'emerald' : 'slate',
                })}
                mobileSecondaryFields={[
                  {
                    label: 'Jenis Soal',
                    value: (item) => (
                      <PastelStatusPill
                        badge={{
                          label: getQuestionTypeLabel(item.type),
                          tone: getQuestionTypeTone(item.type),
                        }}
                      />
                    ),
                  },
                  {
                    label: 'Materi',
                    value: (item) => getEffectiveQuestionTopic(item),
                  },
                  {
                    label: 'Media',
                    value: (item) => (item.hasMedia ? 'Ada Gambar' : 'Teks'),
                  },
                ]}
                mobileMetricLabel="Urutan & Kode Soal"
                mobileMetricValue={(item) => {
                  const zeroIdx = Math.max(0, item.rowNumber - 1);
                  const code = getEffectiveQuestionCode(item, zeroIdx, editingExam.subject);
                  return `#${item.rowNumber} · ${code}`;
                }}
                tabletStickyHeader="Kode & Pertanyaan"
                tabletStickyCell={(item) => {
                  const zeroIdx = Math.max(0, item.rowNumber - 1);
                  const code = getEffectiveQuestionCode(item, zeroIdx, editingExam.subject);
                  const classLevel = getEffectiveQuestionClass(item, editingExam);
                  const displaySnippet = getQuestionDisplaySnippet(item);
                  return (
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(item)}
                      className="text-left min-w-[200px] max-w-[260px] block group/q"
                    >
                      <p className="text-xs font-semibold text-slate-900 group-hover/q:text-emerald-700 truncate">
                        <RichInlineText content={displaySnippet} />
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 truncate mt-0.5">
                        #{item.rowNumber} · {code} · {classLevel}
                      </p>
                    </button>
                  );
                }}
                tabletColumns={[
                  {
                    id: 'type',
                    header: 'Jenis & Materi',
                    minWidthClass: 'min-w-[175px]',
                    render: (item) => (
                      <div className="space-y-1 max-w-[195px]">
                        <PastelStatusPill
                          badge={{
                            label: getQuestionTypeLabel(item.type),
                            tone: getQuestionTypeTone(item.type),
                          }}
                        />
                        <p className="text-[11px] text-slate-500 truncate">
                          {getEffectiveQuestionTopic(item)}
                        </p>
                      </div>
                    ),
                  },
                  {
                    id: 'status',
                    header: 'Status',
                    render: (item) => {
                      const active = isQuestionActive(item);
                      return (
                        <PastelStatusPill
                          badge={{
                            label: active ? 'Aktif' : 'Nonaktif',
                            tone: active ? 'emerald' : 'slate',
                          }}
                        />
                      );
                    },
                  },
                ]}
                desktopColumns={[
                  {
                    id: 'no',
                    header: 'No.',
                    numeric: true,
                    widthClass: 'w-[56px]',
                    render: (item) => (
                      <span className="font-semibold text-slate-500">{item.rowNumber}</span>
                    ),
                  },
                  {
                    id: 'code',
                    header: 'Kode Soal',
                    numeric: true,
                    render: (item) => {
                      const zeroIdx = Math.max(0, item.rowNumber - 1);
                      return (
                        <span className="font-semibold text-slate-800 whitespace-nowrap">
                          {getEffectiveQuestionCode(item, zeroIdx, editingExam.subject)}
                        </span>
                      );
                    },
                  },
                  {
                    id: 'subject-class',
                    header: 'Mapel & Kelas',
                    render: (item) => (
                      <div className="max-w-[170px]">
                        <p className="font-medium text-slate-800 truncate">
                          {getEffectiveQuestionSubject(item, editingExam)}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {getEffectiveQuestionClass(item, editingExam)}
                        </p>
                      </div>
                    ),
                  },
                  {
                    id: 'topic',
                    header: 'Materi',
                    render: (item) => {
                      const topic = getEffectiveQuestionTopic(item);
                      return (
                        <TextTooltip content={topic} minLength={18}>
                          {({ ref, ...triggerProps }) => (
                            <span
                              ref={ref as React.RefObject<HTMLSpanElement | null>}
                              {...triggerProps}
                              className="block truncate max-w-[140px] text-slate-600"
                            >
                              {topic}
                            </span>
                          )}
                        </TextTooltip>
                      );
                    },
                  },
                  {
                    id: 'type',
                    header: 'Jenis Soal',
                    render: (item) => (
                      <PastelStatusPill
                        badge={{
                          label: getQuestionTypeLabel(item.type),
                          tone: getQuestionTypeTone(item.type),
                        }}
                      />
                    ),
                  },
                  {
                    id: 'question',
                    header: 'Pertanyaan',
                    widthClass: 'max-w-[300px]',
                    render: (item) => {
                      const zeroIdx = Math.max(0, item.rowNumber - 1);
                      const code = getEffectiveQuestionCode(item, zeroIdx, editingExam.subject);
                      const displaySnippet = getQuestionDisplaySnippet(item);
                      return (
                        <div className="flex items-center gap-1.5 min-w-0 max-w-[290px]">
                          <TextTooltip
                            content={displaySnippet}
                            hint="Klik untuk membuka Detail Lengkap Soal"
                            minLength={28}
                          >
                            {({ ref, ...triggerProps }) => (
                              <button
                                ref={ref as React.RefObject<HTMLButtonElement | null>}
                                type="button"
                                {...triggerProps}
                                onClick={() => handleOpenDetail(item)}
                                className="text-left block flex-1 min-w-0 font-medium text-slate-800 hover:text-emerald-700 truncate focus:outline-none focus-visible:underline transition-colors"
                                aria-label={`Lihat detail soal ${code}: ${displaySnippet}`}
                              >
                                <RichInlineText content={displaySnippet} />
                              </button>
                            )}
                          </TextTooltip>
                          {item.hasMedia && (
                            <span
                              title="Soal ini memiliki lampiran gambar"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-100 text-slate-500 shrink-0"
                            >
                              <ImageIcon className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                      );
                    },
                  },
                  {
                    id: 'status',
                    header: 'Status',
                    render: (item) => {
                      const active = isQuestionActive(item);
                      return (
                        <PastelStatusPill
                          badge={{
                            label: active ? 'Aktif' : 'Nonaktif',
                            tone: active ? 'emerald' : 'slate',
                          }}
                        />
                      );
                    },
                  },
                ]}
                actions={[
                  {
                    id: 'detail',
                    label: 'Detail Soal',
                    tooltip: 'Lihat detail lengkap & kunci jawaban',
                    icon: Eye,
                    onClick: (item) => handleOpenDetail(item),
                  },
                  {
                    id: 'edit',
                    label: 'Edit Soal',
                    tooltip: 'Edit butir soal ini',
                    icon: Edit3,
                    tone: 'primary',
                    hidden: () => !canManageExam,
                    disabled: (item) => busyQuestionId === item.id,
                    onClick: (item) => handleEditSummaryItem(item),
                  },
                  {
                    id: 'deactivate',
                    label: 'Nonaktifkan Soal',
                    tooltip: 'Nonaktifkan soal agar tidak diujikan',
                    icon: MinusCircle,
                    hidden: (item) => !canManageExam || !isQuestionActive(item),
                    disabled: (item) => busyQuestionId === item.id,
                    onClick: (item) => handleToggleStatusItem(item),
                  },
                  {
                    id: 'activate',
                    label: 'Aktifkan Soal',
                    tooltip: 'Aktifkan kembali soal ini',
                    icon: CheckCircle2,
                    tone: 'primary',
                    hidden: (item) => !canManageExam || isQuestionActive(item),
                    disabled: (item) => busyQuestionId === item.id,
                    onClick: (item) => handleToggleStatusItem(item),
                  },
                  {
                    id: 'delete',
                    label: 'Hapus Soal',
                    tooltip: 'Hapus permanen butir soal ini',
                    icon: Trash2,
                    tone: 'danger',
                    hidden: () => !canManageExam,
                    disabled: (item) => busyQuestionId === item.id,
                    onClick: (item) => handleDeleteSummaryItem(item),
                  },
                ]}
              />
            </div>

            <PaginationBar
              currentPage={currentPage}
              totalItems={totalFiltered}
              pageSize={pageSize}
              pageSizeOptions={[15, 30, 50]}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="soal"
            />
          </div>
        )}
      </div>

      {/* On-Demand Question Detail Modal with Role/Ownership-Gated Answer Key & Explanation */}
      <TeacherQuestionDetailModal
        open={detailOpen}
        question={detailQuestion}
        questionIndex={detailIndex}
        exam={editingExam}
        currentUserId={currentUserId}
        currentUserRole={currentUserRole}
        isLoading={detailLoading}
        canViewAnswerKeyOverride={detailCanViewKey}
        canManageExam={canManageExam}
        onClose={() => {
          setDetailOpen(false);
          setDetailQuestion(null);
          setDetailLoading(false);
        }}
        onEditQuestion={onEditQuestion}
      />
    </div>
  );
});

export default TeacherQuestionListPage;
