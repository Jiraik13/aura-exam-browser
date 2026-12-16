import React, { Suspense, lazy, memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Layers,
  ListChecks,
  PlusCircle,
} from 'lucide-react';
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
import { getUserAllowedExamClasses, isExamManageableByUser } from '../../utils/classAccess';
import {
  EXAM_LIFECYCLE_META,
  formatExamScheduleLabel,
  getExamEditPolicy,
  getExamLifecycleStatus,
} from '../../utils/examSchedule';
import { getExamQuestionCount, getExamTotalPoints } from '../../utils/questionMeta';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { PageTransition } from '../ui/PageTransition';
import { TeacherQuestionInputPage } from './TeacherQuestionInputPage';
import { TeacherQuestionListPage } from './TeacherQuestionListPage';

const TeacherCopyExamModal = lazy(() =>
  import('./TeacherCopyExamModal').then((m) => ({ default: m.TeacherCopyExamModal })),
);
const TeacherTextImportModal = lazy(() =>
  import('./TeacherTextImportModal').then((m) => ({ default: m.TeacherTextImportModal })),
);

export type QuestionBankPage = 'list' | 'input';

const TEACHER_EXAM_STATUS_OPTIONS: DropdownOption<ExamStatus>[] = [
  { value: 'draft', label: 'Status: Draf' },
  { value: 'published', label: 'Status: Dipublikasikan' },
  { value: 'closed', label: 'Status: Selesai' },
];

interface TeacherQuestionBankEditorProps {
  currentUserId: string;
  currentUserRole: UserRole;
  currentUserAssignedClasses?: string[];
  globalConfig?: GlobalSecurityConfig;
  editingExam: Exam;
  attemptCount?: number;
  allExams: Exam[];
  activePage: QuestionBankPage;
  isLoading?: boolean;
  onChangePage: (page: QuestionBankPage) => void;
  onBack: () => void;
  onDuplicateOtherExam?: (exam: Exam) => void;
  onUpdateExam: (
    examId: string,
    patch: Partial<Exam>,
  ) => Promise<{ ok: true } | { ok: false; error: string }> | void;
  onUpdateExamStatus: (
    examId: string,
    status: ExamStatus,
  ) => Promise<{ ok: true } | { ok: false; error: string }> | void;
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
  onShowToast: (msg: string) => void;
}

export const TeacherQuestionBankEditor = memo(function TeacherQuestionBankEditor({
  currentUserId,
  currentUserRole,
  currentUserAssignedClasses,
  globalConfig,
  editingExam,
  attemptCount = 0,
  allExams,
  activePage,
  isLoading = false,
  onChangePage,
  onBack,
  onDuplicateOtherExam,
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
  onShowToast,
}: TeacherQuestionBankEditorProps) {
  const actorScope = useMemo(
    () => ({
      id: currentUserId,
      role: currentUserRole,
      assignedClasses: currentUserAssignedClasses,
    }),
    [currentUserId, currentUserRole, currentUserAssignedClasses],
  );
  const effectiveAttemptCount = Math.max(attemptCount, editingExam.attemptCount ?? 0);
  const editPolicy = useMemo(
    () => getExamEditPolicy(editingExam, actorScope, effectiveAttemptCount, globalConfig),
    [editingExam, actorScope, effectiveAttemptCount, globalConfig],
  );
  const lifecycle = getExamLifecycleStatus(editingExam);
  const lifecycleMeta = EXAM_LIFECYCLE_META[lifecycle];
  const isBaseManageable = useMemo(
    () => isExamManageableByUser(editingExam, actorScope, globalConfig),
    [editingExam, actorScope, globalConfig],
  );
  const canManageExam =
    currentUserRole === 'admin' ? isBaseManageable : editPolicy.canEditQuestions;

  const availableStatusOptions = useMemo(() => {
    if (currentUserRole === 'admin') return TEACHER_EXAM_STATUS_OPTIONS;
    return TEACHER_EXAM_STATUS_OPTIONS.filter((opt) => {
      if (opt.value === editingExam.status) return true;
      if (opt.value === 'published') return editPolicy.canPublish;
      if (opt.value === 'draft') return editPolicy.canRevertToDraft;
      if (opt.value === 'closed') return editPolicy.canClose;
      return false;
    });
  }, [currentUserRole, editingExam.status, editPolicy]);

  const allowedClasses = useMemo(
    () => getUserAllowedExamClasses(actorScope, globalConfig),
    [actorScope, globalConfig],
  );
  const effectivePage: QuestionBankPage = canManageExam ? activePage : 'list';

  const [editTarget, setEditTarget] = useState<{ question: Question; nonce: number } | null>(null);
  const [showCopyFromExamModal, setShowCopyFromExamModal] = useState(false);
  const [showTextModal, setShowTextModal] = useState(false);
  const [listRefreshNonce, setListRefreshNonce] = useState(0);

  // Clear edit target when switching to another exam package
  useEffect(() => {
    setEditTarget(null);
    setListRefreshNonce(0);
  }, [editingExam.id]);

  const otherExamsForImport = useMemo(() => {
    const candidates = allExams.filter(
      (e) => e.id !== editingExam.id && getExamQuestionCount(e) > 0,
    );
    return [...candidates].sort((a, b) => {
      const aOther = a.createdBy !== currentUserId ? 0 : 1;
      const bOther = b.createdBy !== currentUserId ? 0 : 1;
      return aOther - bOther;
    });
  }, [allExams, editingExam.id, currentUserId]);

  const totalQuestionCount = getExamQuestionCount(editingExam);
  const totalScore = getExamTotalPoints(editingExam);

  const handleGoToInputPage = useCallback(() => {
    setEditTarget(null);
    onChangePage('input');
  }, [onChangePage]);

  const handleGoToListPage = useCallback(() => {
    onChangePage('list');
  }, [onChangePage]);

  const handleEditQuestion = useCallback(
    (q: Question) => {
      setEditTarget({ question: q, nonce: Date.now() });
      onChangePage('input');
    },
    [onChangePage],
  );

  const handleClearEditTarget = useCallback(() => {
    setEditTarget(null);
  }, []);

  const handleOpenCopyModal = useCallback(() => {
    setShowCopyFromExamModal(true);
  }, []);

  const handleOpenTextModal = useCallback(() => {
    setShowTextModal(true);
  }, []);

  const handleAddQuestionAndRefresh = useCallback(
    async (examId: string, question: Omit<Question, 'id'>) => {
      await onAddQuestion(examId, question);
      setListRefreshNonce((n) => n + 1);
    },
    [onAddQuestion],
  );

  const handleUpdateQuestionAndRefresh = useCallback(
    async (examId: string, question: Question) => {
      await onUpdateQuestion(examId, question);
      setListRefreshNonce((n) => n + 1);
    },
    [onUpdateQuestion],
  );

  const handleAddQuestionsBatchAndRefresh = useCallback(
    async (examId: string, questions: Omit<Question, 'id'>[], sourceLabel?: string) => {
      await onAddQuestionsBatch(examId, questions, sourceLabel);
      setListRefreshNonce((n) => n + 1);
    },
    [onAddQuestionsBatch],
  );

  const handleCopyQuestionsFromExamAndRefresh = useCallback(
    async (
      sourceExamId: string,
      targetExamId: string,
      questionIds: string[],
      sourceLabel?: string,
    ) => {
      const result = await onCopyQuestionsFromExam(
        sourceExamId,
        targetExamId,
        questionIds,
        sourceLabel,
      );
      setListRefreshNonce((n) => n + 1);
      return result;
    },
    [onCopyQuestionsFromExam],
  );

  return (
    <div className="space-y-5">
      {/* Shared Exam Header + Separated 2-Page Switcher */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Daftar Ujian</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">{editingExam.title}</h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${lifecycleMeta.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${lifecycleMeta.dotClass}`} />
                <span>{lifecycleMeta.label}</span>
              </span>
              {editingExam.createdBy !== currentUserId && (
                <span className="text-xs font-semibold text-slate-600">
                  · Paket milik {editingExam.teacherName}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
              <span>
                Token: <span className="font-mono font-bold text-slate-800">{editingExam.token}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{totalQuestionCount} Soal</span>
              <span aria-hidden="true">·</span>
              <span>
                Total Skor:{' '}
                <span className="font-mono font-bold tabular-nums text-slate-800">
                  {totalScore}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                {formatExamScheduleLabel(editingExam)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-600">
                Kelas: <strong className="text-slate-800">{editingExam.targetClasses.join(', ')}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {editingExam.createdBy !== currentUserId && onDuplicateOtherExam && (
              <button
                type="button"
                disabled={currentUserRole === 'guru' && allowedClasses.length === 0}
                title={
                  currentUserRole === 'guru' && allowedClasses.length === 0
                    ? 'Belum ada kelas yang ditugaskan Admin untuk akun Anda'
                    : 'Salin Paket ke Draf Saya'
                }
                onClick={() => onDuplicateOtherExam(editingExam)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap transition-colors"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Salin Paket ke Draf Saya</span>
              </button>
            )}
            {isBaseManageable && availableStatusOptions.length > 1 ? (
              <AnimatedDropdown<ExamStatus>
                value={editingExam.status}
                options={availableStatusOptions}
                align="right"
                ariaLabel="Status paket ujian"
                buttonClassName="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
                onChange={(nextStatus) => {
                  void Promise.resolve(onUpdateExamStatus(editingExam.id, nextStatus)).then(
                    (res) => {
                      if (res && res.ok === false) {
                        onShowToast(
                          'error' in res ? res.error : 'Gagal mengubah status paket ujian.',
                        );
                      }
                    },
                  );
                }}
              />
            ) : (
              <span
                className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold ${lifecycleMeta.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${lifecycleMeta.dotClass}`} />
                <span>Status: {lifecycleMeta.label}</span>
              </span>
            )}
          </div>
        </div>

        {/* Separated Page Switcher: Daftar Soal vs Input Soal */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Halaman Modul Bank Soal"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectivePage === 'list'}
              onClick={handleGoToListPage}
              className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-md text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                effectivePage === 'list'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListChecks className="w-4 h-4 text-emerald-600" />
              <span>
                Daftar Soal (
                <span className="font-mono tabular-nums">{totalQuestionCount}</span>)
              </span>
            </button>

            {canManageExam && (
              <button
                type="button"
                role="tab"
                aria-selected={effectivePage === 'input'}
                onClick={handleGoToInputPage}
                className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-md text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                  effectivePage === 'input'
                    ? 'bg-white text-slate-900 border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PlusCircle className="w-4 h-4 text-emerald-600" />
                <span>{editTarget ? 'Input / Edit Soal' : 'Input Soal'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Active Page Content (Strictly Separated Views) */}
      <PageTransition
        transitionKey={`qb-${editingExam.id}-${effectivePage}`}
        scrollKey={`qb_${editingExam.id}_${effectivePage}`}
        restoreScroll={effectivePage === 'list'}
        restoreOnMount={false}
        className="min-w-0"
      >
        {effectivePage === 'input' ? (
          <TeacherQuestionInputPage
            examId={editingExam.id}
            examTitle={editingExam.title}
            examSubject={editingExam.subject}
            examTargetClasses={editingExam.targetClasses}
            totalQuestions={totalQuestionCount}
            editTarget={editTarget}
            onClearEditTarget={handleClearEditTarget}
            onGoToQuestionList={handleGoToListPage}
            onAddQuestion={handleAddQuestionAndRefresh}
            onUpdateQuestion={handleUpdateQuestionAndRefresh}
            onUploadQuestionMedia={onUploadQuestionMedia}
            onDeleteQuestionMedia={onDeleteQuestionMedia}
            onShowToast={onShowToast}
          />
        ) : (
          <TeacherQuestionListPage
            currentUserId={currentUserId}
            currentUserRole={currentUserRole}
            allowedClasses={allowedClasses}
            canManageExam={canManageExam}
            lockReason={currentUserRole === 'guru' ? editPolicy.lockReason : null}
            editingExam={editingExam}
            otherExamsCount={otherExamsForImport.length}
            refreshNonce={listRefreshNonce}
            isLoading={isLoading}
            onGoToInputPage={handleGoToInputPage}
            onEditQuestion={handleEditQuestion}
            onToggleQuestionStatus={onToggleQuestionStatus}
            onFetchQuestionsPage={onFetchQuestionsPage}
            onFetchQuestionDetail={onFetchQuestionDetail}
            onOpenCopyModal={handleOpenCopyModal}
            onOpenTextModal={handleOpenTextModal}
            onUpdateExam={onUpdateExam}
            onDeleteQuestion={onDeleteQuestion}
            onShowToast={onShowToast}
          />
        )}
      </PageTransition>

      {/* Lazy-Loaded Modals */}
      {showCopyFromExamModal && (
        <Suspense fallback={null}>
          <TeacherCopyExamModal
            open={showCopyFromExamModal}
            editingExam={editingExam}
            currentUserId={currentUserId}
            currentUserRole={currentUserRole}
            otherExamsForImport={otherExamsForImport}
            onClose={() => setShowCopyFromExamModal(false)}
            onEnsureExamQuestions={onEnsureExamQuestions}
            onCopyQuestionsFromExam={handleCopyQuestionsFromExamAndRefresh}
            onShowToast={onShowToast}
          />
        </Suspense>
      )}

      {showTextModal && (
        <Suspense fallback={null}>
          <TeacherTextImportModal
            open={showTextModal}
            editingExam={editingExam}
            onClose={() => setShowTextModal(false)}
            onEnsureExamQuestions={onEnsureExamQuestions}
            onAddQuestionsBatch={handleAddQuestionsBatchAndRefresh}
            onShowToast={onShowToast}
          />
        </Suspense>
      )}
    </div>
  );
});

export default TeacherQuestionBankEditor;
