import React, { memo, useEffect, useMemo, useState } from 'react';
import { ClipboardCopy, X } from 'lucide-react';
import { Exam, Question, UserRole } from '../../types';
import {
  formatCorrectAnswerLabel,
  getExamQuestionCount,
  getQuestionTypeLabel,
} from '../../utils/questionMeta';
import { stripMarkupForPlainSnippet } from '../../utils/richQuestionContent';
import { RichInlineText } from '../RichQuestionContent';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { AnimatedModal } from '../ui/AnimatedModal';
import { LoadingIndicator } from '../ui/LoadingIndicator';

interface TeacherCopyExamModalProps {
  open: boolean;
  editingExam: Exam;
  currentUserId: string;
  currentUserRole: UserRole;
  otherExamsForImport: Exam[];
  onClose: () => void;
  onEnsureExamQuestions: (examId: string, force?: boolean) => Promise<Question[]>;
  onCopyQuestionsFromExam: (
    sourceExamId: string,
    targetExamId: string,
    questionIds: string[],
    sourceLabel?: string,
  ) => Promise<{ copiedCount: number }>;
  onShowToast: (msg: string) => void;
}

export const TeacherCopyExamModal = memo(function TeacherCopyExamModal({
  open,
  editingExam,
  currentUserId,
  currentUserRole,
  otherExamsForImport,
  onClose,
  onEnsureExamQuestions,
  onCopyQuestionsFromExam,
  onShowToast,
}: TeacherCopyExamModalProps) {
  const [copySourceExamId, setCopySourceExamId] = useState<string>(
    () => otherExamsForImport[0]?.id ?? '',
  );
  const [sourceQuestions, setSourceQuestions] = useState<Question[]>([]);
  const [isLoadingSource, setIsLoadingSource] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [selectedSourceQuestionIds, setSelectedSourceQuestionIds] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      const defaultSource = otherExamsForImport[0];
      setCopySourceExamId(defaultSource?.id ?? '');
      setCopyError(null);
    }
  }, [open, otherExamsForImport]);

  const activeCopySourceExam = useMemo(
    () =>
      otherExamsForImport.find((e) => e.id === copySourceExamId) ??
      otherExamsForImport[0] ??
      null,
    [otherExamsForImport, copySourceExamId],
  );

  const canViewSourceKeys = Boolean(
    activeCopySourceExam &&
      (currentUserRole === 'admin' || activeCopySourceExam.createdBy === currentUserId),
  );

  // Lazy-load source exam's full questions only when needed
  useEffect(() => {
    if (!open || !activeCopySourceExam) {
      setSourceQuestions([]);
      setSelectedSourceQuestionIds([]);
      return;
    }

    if (activeCopySourceExam.questions.length > 0) {
      setSourceQuestions(activeCopySourceExam.questions);
      setSelectedSourceQuestionIds(activeCopySourceExam.questions.map((q) => q.id));
      setIsLoadingSource(false);
      return;
    }

    if (getExamQuestionCount(activeCopySourceExam) === 0) {
      setSourceQuestions([]);
      setSelectedSourceQuestionIds([]);
      setIsLoadingSource(false);
      return;
    }

    let cancelled = false;
    setIsLoadingSource(true);
    setSourceQuestions([]);
    setSelectedSourceQuestionIds([]);

    void onEnsureExamQuestions(activeCopySourceExam.id)
      .then((loaded) => {
        if (cancelled) return;
        setSourceQuestions(loaded);
        setSelectedSourceQuestionIds(loaded.map((q) => q.id));
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingSource(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeCopySourceExam, onEnsureExamQuestions]);

  const copySourceExamOptions: DropdownOption<string>[] = useMemo(
    () =>
      otherExamsForImport.map((ex) => ({
        value: ex.id,
        label: `[${ex.createdBy === currentUserId ? 'Ujian Saya' : `Guru: ${ex.teacherName}`}] ${ex.title}`,
        description: `${getExamQuestionCount(ex)} soal • ${ex.subject}`,
      })),
    [otherExamsForImport, currentUserId],
  );

  const handleConfirmCopyFromExam = async () => {
    if (!activeCopySourceExam || isSubmitting) return;
    if (selectedSourceQuestionIds.length === 0) return;

    setIsSubmitting(true);
    setCopyError(null);
    try {
      const result = await onCopyQuestionsFromExam(
        activeCopySourceExam.id,
        editingExam.id,
        selectedSourceQuestionIds,
        `Salin dari ${activeCopySourceExam.teacherName} (${activeCopySourceExam.title})`,
      );
      onClose();
      onShowToast(
        `${result.copiedCount} soal berhasil disalin dari ${activeCopySourceExam.teacherName}.`,
      );
    } catch (err) {
      setCopyError(
        err instanceof Error ? err.message : 'Gagal menyalin soal dari paket sumber.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      ariaLabel="Salin Soal dari Ujian / Guru Lain"
    >
      <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
        <div className="min-w-0 pr-3">
          <h3 className="font-bold text-slate-900">Salin Soal dari Ujian / Guru Lain</h3>
          <p className="text-xs text-slate-500">
            Import butir soal dari paket milik Guru lain atau antar ujian Anda
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup modal"
          className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-6 space-y-4 overflow-y-auto">
        {copyError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
            {copyError}
          </div>
        )}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Pilih Paket Ujian Sumber
          </label>
          <AnimatedDropdown<string>
            fullWidth
            value={activeCopySourceExam?.id ?? ''}
            options={copySourceExamOptions}
            ariaLabel="Pilih Paket Ujian Sumber"
            buttonClassName="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
            onChange={(nextId) => {
              setCopySourceExamId(nextId);
              setCopyError(null);
            }}
          />
        </div>

        {activeCopySourceExam && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-xs">
              <span className="font-semibold text-slate-800">
                Pengampu: <span className="font-bold">{activeCopySourceExam.teacherName}</span> • {activeCopySourceExam.subject}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={isLoadingSource || sourceQuestions.length === 0}
                  onClick={() =>
                    setSelectedSourceQuestionIds(sourceQuestions.map((q) => q.id))
                  }
                  className="font-bold text-emerald-700 hover:underline disabled:opacity-50"
                >
                  Pilih Semua
                </button>
                <button
                  type="button"
                  disabled={isLoadingSource}
                  onClick={() => setSelectedSourceQuestionIds([])}
                  className="font-semibold text-slate-500 hover:text-slate-800 disabled:opacity-50"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            {isLoadingSource ? (
              <div className="py-10 flex justify-center">
                <LoadingIndicator label="Memuat daftar soal sumber..." tone="emerald" />
              </div>
            ) : (
              <div className="space-y-2.5">
                {sourceQuestions.map((q, idx) => {
                  const checked = selectedSourceQuestionIds.includes(q.id);
                  return (
                    <label
                      key={q.id}
                      className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-emerald-50/60 border-emerald-300'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedSourceQuestionIds((prev) => [...prev, q.id]);
                          } else {
                            setSelectedSourceQuestionIds((prev) =>
                              prev.filter((id) => id !== q.id),
                            );
                          }
                        }}
                        className="mt-1 h-4 w-4 accent-emerald-600"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="font-mono font-bold text-slate-900">
                            #{idx + 1}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold text-slate-600">
                            {getQuestionTypeLabel(q.type)}
                          </span>
                          <span className="font-mono font-bold text-emerald-700">
                            {q.points} poin
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-800 line-clamp-2">
                          <RichInlineText content={stripMarkupForPlainSnippet(q.text)} />
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1">
                          <span>Kunci:</span>
                          {canViewSourceKeys ? (
                            <span className="font-bold text-emerald-700">
                              <RichInlineText content={formatCorrectAnswerLabel(q)} />
                            </span>
                          ) : (
                            <span className="font-medium text-slate-500 italic">
                              Terlindungi (ikut tersalin ke draf Anda)
                            </span>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <div className="px-6 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50 shrink-0">
        <span className="text-xs font-semibold text-slate-600">
          {selectedSourceQuestionIds.length} soal dipilih
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={selectedSourceQuestionIds.length === 0 || isLoadingSource || isSubmitting}
            aria-busy={isSubmitting}
            onClick={() => void handleConfirmCopyFromExam()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-40 transition-colors"
          >
            <ClipboardCopy className="w-3.5 h-3.5" />
            <span>
              {isSubmitting
                ? 'Menyalin...'
                : `Salin ${selectedSourceQuestionIds.length} Soal ke Ujian Ini`}
            </span>
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
});

export default TeacherCopyExamModal;
