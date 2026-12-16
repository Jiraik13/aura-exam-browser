import React, { Suspense, lazy, memo, useEffect, useMemo, useState } from 'react';
import { BookOpen, KeyRound, RotateCcw, Search } from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import {
  Exam,
  ExamStatus,
  GlobalSecurityConfig,
  PaginatedQuestionsResult,
  Question,
  QuestionDetailResult,
  QuestionType,
  UserRole,
} from '../../types';
import { getExamQuestionCount } from '../../utils/questionMeta';
import type { QuestionBankPage } from '../teacher/TeacherQuestionBankEditor';
import { AnimatedDropdown } from '../ui/AnimatedDropdown';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PaginationBar } from '../ui/PaginationBar';
import { ViewSkeleton } from '../ui/ViewSkeleton';

const TeacherQuestionBankEditor = lazy(() =>
  import('../teacher/TeacherQuestionBankEditor').then((m) => ({
    default: m.TeacherQuestionBankEditor,
  })),
);

const EXAM_STATUS_OPTIONS: Array<{ value: ExamStatus; label: string }> = [
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
  { value: 'closed', label: 'Closed' },
];

interface AdminSecurityPanelProps {
  currentUserId: string;
  currentUserRole: UserRole;
  exams: Exam[];
  globalConfig: GlobalSecurityConfig;
  isLoadingData?: boolean;
  onUpdateGlobalConfig: (patch: Partial<GlobalSecurityConfig>) => void;
  onUpdateExam: (examId: string, patch: Partial<Exam>) => void;
  onUpdateExamStatus: (examId: string, status: ExamStatus) => void;
  onAddQuestion: (examId: string, question: Omit<Question, 'id'>) => Promise<void>;
  onUpdateQuestion: (examId: string, question: Question) => Promise<void>;
  onToggleQuestionStatus: (
    examId: string,
    questionId: string,
    active: boolean,
  ) => Promise<void>;
  onDeleteQuestion: (examId: string, questionId: string) => Promise<void>;
  onAddQuestionsBatch: (
    examId: string,
    questions: Omit<Question, 'id'>[],
    sourceLabel?: string,
  ) => Promise<void>;
  onCopyQuestionsFromExam: (
    sourceExamId: string,
    targetExamId: string,
    questionIds: string[],
    sourceLabel?: string,
  ) => Promise<{ copiedCount: number }>;
  onFetchQuestionsPage: (
    examId: string,
    params: {
      page: number;
      pageSize: number;
      search?: string;
      type?: 'all' | QuestionType;
      status?: 'all' | 'active' | 'inactive';
      force?: boolean;
    },
  ) => Promise<PaginatedQuestionsResult>;
  onFetchQuestionDetail: (
    examId: string,
    questionId: string,
    force?: boolean,
  ) => Promise<QuestionDetailResult | null>;
  onEnsureExamQuestions: (examId: string, force?: boolean) => Promise<Question[]>;
  onUploadQuestionMedia: (params: {
    examId: string;
    slot: string;
    compressedDataUrl: string;
    previousUrl?: string;
  }) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteQuestionMedia: (examId: string, url?: string | null) => Promise<void>;
  onResetDemoData: () => void;
  onShowToast: (msg: string) => void;
}

export const AdminSecurityPanel = memo(function AdminSecurityPanel({
  currentUserId,
  currentUserRole,
  exams,
  globalConfig,
  isLoadingData = false,
  onUpdateGlobalConfig,
  onUpdateExam,
  onUpdateExamStatus,
  onAddQuestion,
  onUpdateQuestion,
  onToggleQuestionStatus,
  onDeleteQuestion,
  onAddQuestionsBatch,
  onCopyQuestionsFromExam,
  onFetchQuestionsPage,
  onFetchQuestionDetail,
  onEnsureExamQuestions,
  onUploadQuestionMedia,
  onDeleteQuestionMedia,
  onResetDemoData,
  onShowToast,
}: AdminSecurityPanelProps) {
  const [showResetDemoConfirm, setShowResetDemoConfirm] = useState(false);
  const [examSearch, setExamSearch] = useState('');
  const debouncedExamSearch = useDebouncedValue(examSearch, 220);
  const [currentPage, setCurrentPage] = useState(1);
  const [bankExamId, setBankExamId] = useState<string | null>(null);
  const [bankPage, setBankPage] = useState<QuestionBankPage>('list');
  const PAGE_SIZE = 10;

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedExamSearch]);

  const activeBankExam = useMemo(
    () => (bankExamId ? exams.find((e) => e.id === bankExamId) ?? null : null),
    [exams, bankExamId],
  );

  const filteredExams = useMemo(() => {
    const q = debouncedExamSearch.trim().toLowerCase();
    if (!q) return exams;
    return exams.filter(
      (ex) =>
        ex.title.toLowerCase().includes(q) ||
        ex.subject.toLowerCase().includes(q) ||
        ex.token.toLowerCase().includes(q) ||
        ex.teacherName.toLowerCase().includes(q) ||
        ex.targetClasses.some((cls) => cls.toLowerCase().includes(q)),
    );
  }, [exams, debouncedExamSearch]);

  const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredExams.length / PAGE_SIZE)));
  const paginatedExams = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredExams.slice(start, start + PAGE_SIZE);
  }, [filteredExams, safePage]);

  if (activeBankExam) {
    return (
      <Suspense fallback={<ViewSkeleton fullScreen={false} variant="questions" immediate />}>
        <TeacherQuestionBankEditor
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          globalConfig={globalConfig}
          editingExam={activeBankExam}
          allExams={exams}
          activePage={bankPage}
          isLoading={isLoadingData}
          onChangePage={setBankPage}
          onBack={() => {
            setBankExamId(null);
            setBankPage('list');
          }}
          onUpdateExam={onUpdateExam}
          onUpdateExamStatus={onUpdateExamStatus}
          onAddQuestion={onAddQuestion}
          onUpdateQuestion={onUpdateQuestion}
          onToggleQuestionStatus={onToggleQuestionStatus}
          onDeleteQuestion={onDeleteQuestion}
          onAddQuestionsBatch={onAddQuestionsBatch}
          onCopyQuestionsFromExam={onCopyQuestionsFromExam}
          onFetchQuestionsPage={onFetchQuestionsPage}
          onFetchQuestionDetail={onFetchQuestionDetail}
          onEnsureExamQuestions={onEnsureExamQuestions}
          onUploadQuestionMedia={onUploadQuestionMedia}
          onDeleteQuestionMedia={onDeleteQuestionMedia}
          onShowToast={onShowToast}
        />
      </Suspense>
    );
  }

  return (
    <>
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Global Security Policy */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="text-base font-bold text-slate-900">Kebijakan Keamanan Global</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Standar default yang diterapkan ke seluruh ujian baru dan akses portal
            </p>
          </div>

          <div className="space-y-3.5">
            <label className="flex items-start justify-between gap-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-800">Wajib Mode Layar Penuh (Default)</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Otomatis mengaktifkan fullscreen saat ujian baru dibuat.
                </p>
              </div>
              <input
                type="checkbox"
                checked={globalConfig.enforceFullscreenDefault}
                onChange={(e) =>
                  onUpdateGlobalConfig({ enforceFullscreenDefault: e.target.checked })
                }
                className="mt-1 h-4 w-4 accent-slate-900"
              />
            </label>

            <label className="flex items-start justify-between gap-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-800">Blokir Menu Konteks &amp; DevTools</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Menonaktifkan klik kanan, Ctrl+C/V, dan Inspect Element.
                </p>
              </div>
              <input
                type="checkbox"
                checked={globalConfig.strictContextMenuBlock}
                onChange={(e) =>
                  onUpdateGlobalConfig({ strictContextMenuBlock: e.target.checked })
                }
                className="mt-1 h-4 w-4 accent-slate-900"
              />
            </label>

            <label className="flex items-start justify-between gap-4 p-3.5 rounded-lg bg-amber-50 border border-amber-200 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-amber-950">Mode Pemeliharaan Sistem</p>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Menutup login Guru &amp; Siswa sementara selama pemeliharaan server.
                </p>
              </div>
              <input
                type="checkbox"
                checked={globalConfig.maintenanceMode}
                onChange={(e) => onUpdateGlobalConfig({ maintenanceMode: e.target.checked })}
                className="mt-1 h-4 w-4 accent-amber-600"
              />
            </label>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-800">
                  Batas Toleransi Pelanggaran Default
                </span>
                <span className="font-mono text-xs font-bold bg-slate-900 text-white px-2 py-0.5 rounded-md tabular-nums">
                  {globalConfig.defaultMaxViolations}x
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={globalConfig.defaultMaxViolations}
                onChange={(e) =>
                  onUpdateGlobalConfig({ defaultMaxViolations: Number(e.target.value) })
                }
                className="w-full accent-slate-900"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowResetDemoConfirm(true)}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Seluruh Data Demo</span>
            </button>
          </div>
        </div>

        {/* All Exams Oversight */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Pengawasan Seluruh Paket Ujian ({filteredExams.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Admin dapat mengelola Bank Soal serta mempublikasikan atau menutup akses ujian kapan saja
              </p>
            </div>
            {exams.length > 5 && (
              <div className="relative sm:w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="Cari judul, token, guru..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:border-indigo-600 outline-none"
                />
              </div>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {paginatedExams.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada paket ujian yang sesuai pencarian.
              </div>
            ) : (
              paginatedExams.map((exam) => (
                <div key={exam.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{exam.title}</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px] font-bold text-slate-700">
                        <KeyRound className="w-3 h-3" />
                        {exam.token}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Guru: {exam.teacherName} • Kelas {exam.targetClasses.join(', ')} •{' '}
                      {getExamQuestionCount(exam)} Soal ({exam.durationMinutes} mnt)
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setBankExamId(exam.id);
                        setBankPage('list');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold whitespace-nowrap transition-colors"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Bank Soal</span>
                    </button>
                    <AnimatedDropdown<ExamStatus>
                      value={exam.status}
                      options={EXAM_STATUS_OPTIONS}
                      align="right"
                      ariaLabel={`Status ujian ${exam.title}`}
                      buttonClassName="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 min-w-[116px]"
                      onChange={(nextStatus) => onUpdateExamStatus(exam.id, nextStatus)}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          {filteredExams.length > PAGE_SIZE && (
            <PaginationBar
              embedded
              currentPage={safePage}
              totalItems={filteredExams.length}
              pageSize={PAGE_SIZE}
              onPageChange={setCurrentPage}
              itemLabel="paket ujian"
            />
          )}
        </div>
      </div>

      {/* Confirm Reset Demo Data Modal */}
      <AnimatedModal
        open={showResetDemoConfirm}
        onClose={() => setShowResetDemoConfirm(false)}
        maxWidthClass="max-w-sm"
        panelClassName="bg-white rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/10 overflow-hidden p-6 space-y-4"
        ariaLabel="Reset Seluruh Data Demo"
      >
        <h3 className="font-bold text-slate-900 text-sm">Reset Seluruh Data Demo?</h3>
        <p className="text-xs text-slate-600">
          Seluruh data pengguna, paket ujian, soal, dan log akan dikembalikan ke kondisi awal demo.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowResetDemoConfirm(false)}
            className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              setShowResetDemoConfirm(false);
              onResetDemoData();
            }}
            className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
          >
            Ya, Reset Demo
          </button>
        </div>
      </AnimatedModal>
    </>
  );
});

export default AdminSecurityPanel;
