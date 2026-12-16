import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Lock,
  Maximize2,
  MinusCircle,
  X,
} from 'lucide-react';
import { Exam, Question, UserRole } from '../../types';
import {
  formatCorrectAnswerLabel,
  getEffectiveQuestionClass,
  getEffectiveQuestionCode,
  getEffectiveQuestionSubject,
  getEffectiveQuestionTopic,
  getQuestionStatusBadgeClass,
  getQuestionTypeBadgeClass,
  getQuestionTypeLabel,
  isQuestionActive,
  parseComplexAnswers,
} from '../../utils/questionMeta';
import { serializeQuestionsToText } from '../../utils/questionText';
import { AnimatedModal } from '../ui/AnimatedModal';
import { LoadingIndicator } from '../ui/LoadingIndicator';
import { OptimizedImage } from '../ui/OptimizedImage';
import { RichInlineText, RichQuestionContent } from '../RichQuestionContent';

export interface TeacherQuestionDetailModalProps {
  open: boolean;
  question: Question | null;
  questionIndex: number;
  exam: Exam;
  currentUserId: string;
  currentUserRole: UserRole;
  isLoading?: boolean;
  canViewAnswerKeyOverride?: boolean;
  canManageExam?: boolean;
  onClose: () => void;
  onEditQuestion: (q: Question) => void;
}

export const TeacherQuestionDetailModal = memo(function TeacherQuestionDetailModal({
  open,
  question,
  questionIndex,
  exam,
  currentUserId,
  currentUserRole,
  isLoading = false,
  canViewAnswerKeyOverride,
  canManageExam,
  onClose,
  onEditQuestion,
}: TeacherQuestionDetailModalProps) {
  const [copiedText, setCopiedText] = useState(false);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setCopiedText(false);
    setZoomImageUrl(null);
  }, [question?.id, open]);

  const isOwner = exam.createdBy === currentUserId;
  const canViewAnswerKey =
    canViewAnswerKeyOverride ?? (currentUserRole === 'admin' || isOwner);
  const canEditQuestion = canManageExam ?? (currentUserRole === 'admin' || isOwner);

  const complexKeys = useMemo(
    () =>
      question?.type === 'complex-multiple-choice'
        ? parseComplexAnswers(question.correctAnswer)
        : [],
    [question],
  );

  const handleCopyText = useCallback(() => {
    if (!question) return;
    const formatted = serializeQuestionsToText([question], {
      includeAnswerKey: canViewAnswerKey,
    });
    navigator.clipboard?.writeText(formatted).catch(() => {});
    setCopiedText(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedText(false), 2000);
  }, [question, canViewAnswerKey]);

  return (
    <>
      <AnimatedModal
        open={Boolean(open && (question || isLoading))}
        onClose={onClose}
        maxWidthClass="max-w-3xl"
        ariaLabel="Detail Lengkap Soal"
      >
        {!question && isLoading ? (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <div className="space-y-1">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Detail Soal #{questionIndex + 1}
                </h3>
                <LoadingIndicator label="Memuat detail soal & media..." size="xs" tone="emerald" />
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup detail soal"
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              <div className="space-y-2.5">
                <div className="h-3.5 w-32 rounded-md skeleton-shimmer" />
                <div className="h-4 w-full rounded-md skeleton-shimmer" />
                <div className="h-4 w-5/6 rounded-md skeleton-shimmer" />
              </div>
              <div className="grid sm:grid-cols-2 gap-3 pt-4 border-t border-slate-100">
                <div className="h-12 rounded-lg skeleton-shimmer" />
                <div className="h-12 rounded-lg skeleton-shimmer" />
                <div className="h-12 rounded-lg skeleton-shimmer" />
                <div className="h-12 rounded-lg skeleton-shimmer" />
              </div>
              <div className="h-20 rounded-lg skeleton-shimmer" />
            </div>
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-end shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali</span>
              </button>
            </div>
          </>
        ) : question ? (
          <>
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900">
                    Detail Soal #{questionIndex + 1}
                  </h3>
                  <span className="font-mono text-xs font-bold text-slate-600 tabular-nums">
                    {getEffectiveQuestionCode(question, questionIndex, exam.subject)}
                  </span>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap ${getQuestionTypeBadgeClass(
                      question.type,
                    )}`}
                  >
                    {getQuestionTypeLabel(question.type)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap ${getQuestionStatusBadgeClass(
                      isQuestionActive(question),
                    )}`}
                  >
                    {isQuestionActive(question) ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                    ) : (
                      <MinusCircle className="w-3 h-3 text-slate-400 shrink-0" />
                    )}
                    <span>{isQuestionActive(question) ? 'Aktif' : 'Nonaktif'}</span>
                  </span>
                </div>

                <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>{getEffectiveQuestionSubject(question, exam)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{getEffectiveQuestionClass(question, exam)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Materi: {getEffectiveQuestionTopic(question)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700">
                    {question.points} Poin
                  </span>
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup detail soal"
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-6 overflow-y-auto">
              {/* Complete Question Text & Attached Image */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Pertanyaan Lengkap
                </h4>
                <div className="text-sm sm:text-[15px] font-semibold text-slate-900 leading-relaxed">
                  <RichQuestionContent content={question.text} />
                </div>

                {question.imageUrl && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 inline-flex flex-col items-start gap-2 max-w-full">
                    <OptimizedImage
                      src={question.imageUrl}
                      alt={`Gambar Soal ${questionIndex + 1}`}
                      priority
                      onClick={() => setZoomImageUrl(question.imageUrl!)}
                      wrapperClassName="min-h-[120px] min-w-[160px] rounded-lg cursor-zoom-in"
                      className="max-h-72 w-auto rounded-lg object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setZoomImageUrl(question.imageUrl!)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 hover:text-emerald-700"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Perbesar Gambar Soal</span>
                    </button>
                  </div>
                )}
              </div>

              {/* All Answer Options */}
              {question.type !== 'essay' && (
                <div className="pt-5 border-t border-slate-100 space-y-3">
                  <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Seluruh Pilihan Jawaban ({question.options.length})
                  </h4>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {question.options.map((opt, optIdx) => {
                      const isOptionKey =
                        question.type === 'complex-multiple-choice'
                          ? complexKeys.includes(opt)
                          : opt === question.correctAnswer;
                      const showAsCorrect = canViewAnswerKey && isOptionKey;
                      const optImg = question.optionImages?.[optIdx];
                      const letter =
                        question.type === 'multiple-choice' ||
                        question.type === 'complex-multiple-choice'
                          ? String.fromCharCode(65 + optIdx)
                          : optIdx === 0
                            ? 'B'
                            : 'S';

                      return (
                        <div
                          key={`detail-opt-${optIdx}`}
                          className={`px-3.5 py-3 rounded-xl text-xs border space-y-2 ${
                            showAsCorrect
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-semibold'
                              : 'bg-slate-50/70 border-slate-200 text-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 ${
                                  showAsCorrect
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {letter}
                              </span>
                              <span className="pt-0.5 leading-relaxed break-words flex-1 min-w-0">
                                <RichInlineText content={opt} />
                              </span>
                            </div>
                            {showAsCorrect && (
                              <span className="text-[11px] font-bold text-emerald-700 shrink-0 pt-0.5">
                                Benar
                              </span>
                            )}
                          </div>
                          {optImg && (
                            <div className="pl-8">
                              <OptimizedImage
                                src={optImg}
                                alt={`Gambar Pilihan ${letter}`}
                                onClick={() => setZoomImageUrl(optImg)}
                                wrapperClassName="min-h-[64px] min-w-[80px] rounded-lg border border-slate-200 bg-white cursor-zoom-in"
                                className="max-h-32 w-auto rounded-lg object-contain"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Role/Ownership-Gated Answer Key & Explanation */}
              <div className="pt-5 border-t border-slate-100 space-y-3">
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Kunci Jawaban & Pembahasan
                </h4>

                {canViewAnswerKey ? (
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200 text-xs space-y-1">
                      <p className="font-bold text-emerald-900">
                        {question.type === 'essay'
                          ? 'Kunci / Pedoman Jawaban Esai'
                          : 'Kunci Jawaban'}
                      </p>
                      <div className="text-emerald-900 font-semibold leading-relaxed">
                        <RichInlineText content={formatCorrectAnswerLabel(question)} />
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                      <p className="font-bold text-slate-800">Pembahasan</p>
                      <div className="text-slate-600 leading-relaxed">
                        {question.explanation?.trim() ? (
                          <RichQuestionContent content={question.explanation} compact />
                        ) : (
                          'Tidak ada pembahasan tambahan untuk soal ini.'
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-700">Akses Terbatas</p>
                      <p>
                        Kunci jawaban dan pembahasan hanya ditampilkan kepada pemilik soal (
                        <strong className="text-slate-800">{exam.teacherName}</strong>) atau Admin.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer: Copy, Edit (if permitted), and Kembali */}
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap transition-colors"
              >
                {copiedText ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Teks Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Teks Soal</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>

                {canEditQuestion && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEditQuestion(question);
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                )}
              </div>
            </div>
          </>
        ) : null}
      </AnimatedModal>

      {/* Image Lightbox Modal */}
      <AnimatedModal
        open={Boolean(zoomImageUrl)}
        onClose={() => setZoomImageUrl(null)}
        maxWidthClass="max-w-3xl"
        backdropClassName="bg-slate-900/60 backdrop-blur-[1px]"
        panelClassName="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-lg shadow-slate-900/15"
        ariaLabel="Perbesar Gambar Soal"
      >
        {zoomImageUrl && (
          <>
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-800">
                Pratinjau Gambar Soal #{questionIndex + 1}
              </p>
              <button
                type="button"
                onClick={() => setZoomImageUrl(null)}
                aria-label="Tutup pratinjau gambar"
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <OptimizedImage
              src={zoomImageUrl}
              alt="Perbesar gambar lampiran soal"
              priority
              wrapperClassName="w-full rounded-xl bg-slate-50 border border-slate-200"
              className="w-full max-h-[75vh] object-contain"
            />
          </>
        )}
      </AnimatedModal>
    </>
  );
});

export default TeacherQuestionDetailModal;
