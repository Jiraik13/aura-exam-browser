import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Flag,
  HelpCircle,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Type,
  X,
  XCircle,
} from 'lucide-react';
import { LOCK_MESSAGES } from '../constants';
import {
  Exam,
  ExamAttempt,
  GlobalSecurityConfig,
  Question,
  Violation,
  ViolationType,
} from '../types';
import {
  isAndroidDevice,
  isAndroidWebViewEnvironment,
  loadAttemptDraft,
  notifyAndroidExamBridge,
} from '../utils/androidExamBridge';
import {
  getQuestionTypeLabel,
  isQuestionActive,
  isQuestionAnswered,
  parseComplexAnswers,
  serializeComplexAnswers,
} from '../utils/questionMeta';
import { isDominantlyArabic } from '../utils/richQuestionContent';
import { AnimatedModal } from './ui/AnimatedModal';
import { OptimizedImage } from './ui/OptimizedImage';
import { RichInlineText, RichQuestionContent } from './RichQuestionContent';

type ExamFontScale = 'sm' | 'md' | 'lg';
const EXAM_FONT_SCALE_KEY = 'aura_exam_font_scale_v1';

function loadSavedFontScale(): ExamFontScale {
  try {
    const raw = localStorage.getItem(EXAM_FONT_SCALE_KEY);
    if (raw === 'sm' || raw === 'md' || raw === 'lg') return raw;
  } catch {
    // ignore storage errors
  }
  return 'md';
}

function getNavigatorTileClass(
  isActive: boolean,
  isAnswered: boolean,
  isFlagged: boolean,
): string {
  if (isActive) {
    return 'bg-[#0D9488] text-white border-2 border-[#0F766E] font-bold shadow-xs';
  }
  if (isFlagged) {
    return 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100/80 font-semibold';
  }
  if (isAnswered) {
    return 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100/70 font-semibold';
  }
  return 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 font-semibold';
}

interface ExamRunnerProps {
  exam: Exam;
  attempt: ExamAttempt;
  globalConfig?: GlobalSecurityConfig;
  onSaveProgress: (
    attemptId: string,
    answers: Record<string, string>,
    flaggedQuestions: string[],
    elapsedSeconds: number,
  ) => Promise<boolean> | void;
  onUpdateCamera: (
    attemptId: string,
    cameraStatus: 'active' | 'denied' | 'unavailable',
    cameraSnapshot?: string,
  ) => void;
  onRecordViolation: (attemptId: string, violation: Violation, shouldLock: boolean) => void;
  onSubmitExam: (
    attemptId: string,
    exam: Exam,
    answers: Record<string, string>,
    flaggedQuestions: string[],
    elapsedSeconds: number,
    options?: { submissionReason?: 'manual' | 'timeout' },
  ) => Promise<{ ok: true } | { ok: false; error: string }> | void;
  onExitToDashboard: () => void;
}

const CameraFeedPreview = memo(function CameraFeedPreview({
  stream,
  className = '',
}: {
  stream: MediaStream | null;
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) {
      el.play().catch(() => {});
    }
    return () => {
      el.srcObject = null;
    };
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      className={`object-cover -scale-x-100 ${className}`}
    />
  );
});

function formatCompactTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const min = Math.floor((safe % 3600) / 60);
  const sec = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }
  return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const min = Math.floor((safe % 3600) / 60);
  const sec = safe % 60;
  return `${hrs.toString().padStart(2, '0')} : ${min.toString().padStart(2, '0')} : ${sec
    .toString()
    .padStart(2, '0')}`;
}

function deterministicShuffle(questions: Question[], seed: string): Question[] {
  const arr = [...questions];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  for (let i = arr.length - 1; i > 0; i--) {
    hash = (hash * 1664525 + 1013904223) | 0;
    const j = Math.abs(hash) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface ExamTimerControlProps {
  initialTimeLeft: number;
  totalSeconds: number;
  saveIntervalSeconds: number;
  isLocked: boolean;
  timeLeftRef: React.MutableRefObject<number>;
  onPeriodicSave: (elapsedSeconds: number) => void;
  onTimeUp: () => void;
  variant: 'header-compact' | 'summary-ring';
}

const ExamTimerDisplay = memo(function ExamTimerDisplay({
  initialTimeLeft,
  totalSeconds,
  saveIntervalSeconds,
  isLocked,
  timeLeftRef,
  onPeriodicSave,
  onTimeUp,
  variant,
}: ExamTimerControlProps) {
  const [timeLeft, setTimeLeft] = useState(initialTimeLeft);

  useEffect(() => {
    if (isLocked) return;
    const interval = setInterval(() => {
      const next = Math.max(0, timeLeftRef.current - 1);
      timeLeftRef.current = next;
      setTimeLeft(next);

      if (next <= 0) {
        clearInterval(interval);
        onTimeUp();
        return;
      }

      if (next % saveIntervalSeconds === 0) {
        onPeriodicSave(totalSeconds - next);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isLocked, onPeriodicSave, onTimeUp, saveIntervalSeconds, timeLeftRef, totalSeconds]);

  const isLowTime = timeLeft < 300;
  const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, timeLeft / totalSeconds)) : 0;
  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  if (variant === 'header-compact') {
    return (
      <div
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
          isLowTime
            ? 'bg-amber-50 border-amber-300 text-amber-800'
            : 'bg-slate-50 border-slate-200 text-slate-900'
        }`}
        title={isLowTime ? 'Sisa waktu kurang dari 5 menit' : 'Sisa waktu ujian'}
      >
        <Clock
          className={`w-3.5 h-3.5 shrink-0 ${isLowTime ? 'text-amber-600' : 'text-[#0D9488]'}`}
        />
        <span className="font-mono tabular-nums font-bold text-xs tracking-tight">
          {formatCompactTime(timeLeft)}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 min-w-0">
      <div
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
          isLowTime ? 'bg-amber-50 text-amber-700' : 'bg-teal-50 text-[#0D9488]'
        }`}
        aria-hidden="true"
      >
        <Clock className="w-5 h-5" />
      </div>

      <div className="min-w-0">
        <p
          className={`text-[11px] font-semibold leading-none ${
            isLowTime ? 'text-amber-700' : 'text-[#0F766E]'
          }`}
        >
          {isLowTime ? 'Waktu Hampir Habis' : 'Sisa Waktu Ujian'}
        </p>
        <p
          className={`mt-1 font-mono tabular-nums text-lg sm:text-xl font-extrabold tracking-tight leading-none ${
            isLowTime ? 'text-amber-800' : 'text-slate-900'
          }`}
        >
          {formatClock(timeLeft)}
        </p>
      </div>

      {/* Subtle circular remaining-time progress ring */}
      <svg
        width="44"
        height="44"
        viewBox="0 0 44 44"
        className="shrink-0 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          stroke={isLowTime ? '#FDE68A' : '#E2E8F0'}
          strokeWidth="3.5"
        />
        <circle
          cx="22"
          cy="22"
          r={radius}
          fill="none"
          stroke={isLowTime ? '#D97706' : '#0D9488'}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset] duration-500 ease-linear"
        />
      </svg>
    </div>
  );
});

interface ExamQuestionCardProps {
  question: Question;
  questionIndex: number;
  totalQuestions: number;
  selectedAnswer: string | undefined;
  isFlagged: boolean;
  fontScale: ExamFontScale;
  onSelectOption: (option: string) => void;
  onZoomImage: (url: string) => void;
}

const ExamQuestionCard = memo(function ExamQuestionCard({
  question,
  questionIndex,
  totalQuestions,
  selectedAnswer,
  isFlagged,
  fontScale,
  onSelectOption,
  onZoomImage,
}: ExamQuestionCardProps) {
  const typeLabel = getQuestionTypeLabel(question.type);

  const questionTextClass =
    fontScale === 'sm'
      ? 'text-[15px] sm:text-base leading-[1.65]'
      : fontScale === 'lg'
        ? 'text-lg sm:text-[19px] leading-[1.75]'
        : 'text-base sm:text-[17px] leading-[1.7]';

  const optionTextClass =
    fontScale === 'sm'
      ? 'text-[14px] sm:text-[14.5px] leading-relaxed'
      : fontScale === 'lg'
        ? 'text-[16px] sm:text-[17px] leading-relaxed'
        : 'text-[14.5px] sm:text-[15.5px] leading-relaxed';

  return (
    <div className="space-y-4">
      {/* Main Focused Question & Options Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-7 space-y-5">
        {/* Clean Unboxed Question Metadata + Active Flag Indicator */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-teal-50 text-[#0F766E] font-bold tabular-nums">
              Soal No. {questionIndex + 1} dari {totalQuestions}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-medium text-slate-600">{typeLabel}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-500">
              {question.points} Poin
            </span>
          </div>

          {isFlagged && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100 border border-amber-200 text-amber-900 text-xs font-semibold">
              <Flag className="w-3.5 h-3.5 fill-amber-500 text-amber-700" />
              <span>Ragu-ragu</span>
            </span>
          )}
        </div>

        {/* Question Stem */}
        <div className={`${questionTextClass} font-medium text-slate-900 select-text`}>
          <RichQuestionContent content={question.text} allowExpandPassage />
        </div>

        {question.imageUrl && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <OptimizedImage
              src={question.imageUrl}
              alt={`Ilustrasi Soal ${questionIndex + 1}`}
              priority
              onClick={() => onZoomImage(question.imageUrl!)}
              wrapperClassName="min-h-[120px] max-h-80 rounded-lg flex items-center justify-center cursor-zoom-in"
              className="max-h-80 mx-auto rounded-lg object-contain"
            />
            <p className="text-[11px] text-slate-400 text-center mt-2">
              Klik gambar untuk memperbesar
            </p>
          </div>
        )}

        {/* Answer Interaction Area */}
        {question.type === 'essay' ? (
          <div className="pt-2 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`essay-input-${question.id}`}
                className="block text-xs font-semibold text-slate-700"
              >
                Jawaban Uraian / Esai Anda
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {(selectedAnswer ?? '').trim().length} karakter
              </span>
            </div>
            <textarea
              id={`essay-input-${question.id}`}
              rows={6}
              dir={
                isDominantlyArabic(selectedAnswer ?? '') || isDominantlyArabic(question.text)
                  ? 'rtl'
                  : 'auto'
              }
              lang={
                isDominantlyArabic(selectedAnswer ?? '') || isDominantlyArabic(question.text)
                  ? 'ar'
                  : undefined
              }
              value={selectedAnswer ?? ''}
              onChange={(e) => onSelectOption(e.target.value)}
              placeholder="Tuliskan penjelasan dan langkah penyelesaian jawaban Anda di sini..."
              className={`w-full min-h-[168px] px-4 py-3.5 rounded-xl bg-white border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/15 outline-none transition-all select-text ${
                isDominantlyArabic(selectedAnswer ?? '') || isDominantlyArabic(question.text)
                  ? 'font-arabic text-base sm:text-lg leading-[2]'
                  : 'text-[15.5px] sm:text-base leading-[1.7]'
              }`}
            />
            <p className="text-[11px] text-slate-400">
              Jawaban tersimpan otomatis beberapa saat setelah Anda berhenti mengetik.
            </p>
          </div>
        ) : (
          <div className="pt-1 space-y-2.5">
            {question.type === 'complex-multiple-choice' && (
              <p className="text-xs font-medium text-[#0F766E] px-0.5">
                Pilih satu atau lebih jawaban yang tepat.
              </p>
            )}
            {question.options.map((option, idx) => {
              const isComplex = question.type === 'complex-multiple-choice';
              const complexSelectedList = isComplex ? parseComplexAnswers(selectedAnswer) : [];
              const selected = isComplex
                ? complexSelectedList.includes(option)
                : selectedAnswer === option;
              const optionImg = question.optionImages?.[idx];
              const optionLetter =
                question.type === 'multiple-choice' || isComplex
                  ? String.fromCharCode(65 + idx)
                  : idx === 0
                    ? 'B'
                    : 'S';

              const handleOptionClick = () => {
                if (!isComplex) {
                  onSelectOption(option);
                  return;
                }
                const next = selected
                  ? complexSelectedList.filter((item) => item !== option)
                  : [...complexSelectedList, option];
                onSelectOption(serializeComplexAnswers(next));
              };

              return (
                <button
                  type="button"
                  key={`${question.id}-opt-${idx}`}
                  onClick={handleOptionClick}
                  aria-pressed={selected}
                  className={`w-full min-h-[54px] px-4 py-3.5 rounded-xl border text-left transition-all duration-150 flex items-center gap-3.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                    selected
                      ? 'border-[#0D9488] bg-teal-50/75 ring-1 ring-[#0D9488]'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                  }`}
                >
                  {/* Selection Radio / Checkbox Control Indicator */}
                  <span
                    aria-hidden="true"
                    className={`w-5 h-5 shrink-0 flex items-center justify-center border transition-colors ${
                      isComplex ? 'rounded-md' : 'rounded-full'
                    } ${
                      selected
                        ? 'border-[#0D9488] bg-[#0D9488] text-white'
                        : 'border-slate-300 bg-white group-hover:border-[#0D9488]/70'
                    }`}
                  >
                    {selected &&
                      (isComplex ? (
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-white" />
                      ))}
                  </span>

                  <div className="flex-1 min-w-0 space-y-2 py-0.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`font-mono text-xs sm:text-sm font-bold shrink-0 pt-0.5 ${
                          selected ? 'text-[#0F766E]' : 'text-slate-500'
                        }`}
                      >
                        {optionLetter}.
                      </span>
                      <span
                        className={`block font-medium transition-colors flex-1 min-w-0 ${optionTextClass} ${
                          selected ? 'text-slate-900 font-semibold' : 'text-slate-800'
                        }`}
                      >
                        <RichInlineText content={option} />
                      </span>
                    </div>

                    {optionImg && (
                      <div className="inline-flex items-end gap-2 pl-5">
                        <OptimizedImage
                          src={optionImg}
                          alt={`Gambar Pilihan ${optionLetter}`}
                          priority
                          wrapperClassName="min-h-[56px] max-h-36 rounded-lg border border-slate-200 bg-white"
                          className="max-h-36 object-contain"
                        />
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            onZoomImage(optionImg);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              onZoomImage(optionImg);
                            }
                          }}
                          className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-[#0D9488] hover:border-[#0D9488] cursor-zoom-in"
                          title="Perbesar gambar pilihan"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});

interface NavigatorLegendProps {
  compact?: boolean;
}

const NavigatorLegend = memo(function NavigatorLegend({ compact = false }: NavigatorLegendProps) {
  return (
    <div
      className={`grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] text-slate-600 ${
        compact ? 'pt-1' : 'pt-3 border-t border-slate-100'
      }`}
    >
      <span className="flex items-center gap-2">
        <span className="w-3.5 h-3.5 rounded bg-[#0D9488] border border-[#0F766E] shrink-0" />
        <span>Aktif</span>
      </span>
      <span className="flex items-center gap-2">
        <span className="w-3.5 h-3.5 rounded bg-emerald-50 border border-emerald-300 flex items-center justify-center shrink-0">
          <Check className="w-2.5 h-2.5 text-emerald-700" />
        </span>
        <span>Sudah Dijawab</span>
      </span>
      <span className="flex items-center gap-2">
        <span className="w-3.5 h-3.5 rounded bg-white border border-slate-300 shrink-0" />
        <span>Belum Dijawab</span>
      </span>
      <span className="flex items-center gap-2">
        <span className="w-3.5 h-3.5 rounded bg-amber-50 border border-amber-300 flex items-center justify-center shrink-0">
          <Flag className="w-2 h-2 fill-amber-500 text-amber-700" />
        </span>
        <span>Ragu-ragu</span>
      </span>
    </div>
  );
});

interface ExamNavigatorSidebarProps {
  cameraStream: MediaStream | null;
  cameraStatus: 'starting' | 'active' | 'denied' | 'unavailable';
  orderedQuestions: Question[];
  currentIdx: number;
  answers: Record<string, string>;
  flaggedSet: Set<string>;
  answeredCount: number;
  violations: Violation[];
  maxViolations: number;
  onSelectQuestion: (idx: number) => void;
  onRequestSubmit: () => void;
}

const ExamNavigatorSidebar = memo(function ExamNavigatorSidebar({
  cameraStream,
  cameraStatus,
  orderedQuestions,
  currentIdx,
  answers,
  flaggedSet,
  answeredCount,
  violations,
  maxViolations,
  onSelectQuestion,
  onRequestSubmit,
}: ExamNavigatorSidebarProps) {
  return (
    <aside
      aria-label="Daftar Soal dan Pengawasan"
      className="w-[272px] xl:w-[288px] hidden lg:flex flex-col gap-4 shrink-0"
    >
      {/* Question Number Grid Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Daftar Soal</h3>
          <span className="text-xs font-mono tabular-nums font-semibold text-[#0F766E]">
            {answeredCount}/{orderedQuestions.length}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2 max-h-[340px] overflow-y-auto pr-0.5">
          {orderedQuestions.map((q, idx) => {
            const isActive = currentIdx === idx;
            const isAnswered = isQuestionAnswered(q, answers[q.id]);
            const isFlagged = flaggedSet.has(q.id);
            return (
              <button
                type="button"
                key={q.id}
                onClick={() => onSelectQuestion(idx)}
                aria-label={`Soal ${idx + 1}${isAnswered ? ', sudah dijawab' : ''}${isFlagged ? ', ditandai ragu-ragu' : ''}`}
                aria-current={isActive ? 'step' : undefined}
                className={`relative w-full aspect-square rounded-lg flex items-center justify-center font-mono tabular-nums text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${getNavigatorTileClass(
                  isActive,
                  isAnswered,
                  isFlagged,
                )}`}
              >
                <span>{idx + 1}</span>
                {!isActive && isAnswered && !isFlagged && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-600 text-white flex items-center justify-center"
                  >
                    <Check className="w-2 h-2 stroke-[3]" />
                  </span>
                )}
                {!isActive && isFlagged && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-500 text-white flex items-center justify-center"
                  >
                    <Flag className="w-2 h-2 fill-white" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <NavigatorLegend />

        <button
          type="button"
          onClick={onRequestSubmit}
          className="w-full min-h-[42px] py-2 px-3.5 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100/80 text-[#0F766E] text-xs font-bold transition-colors flex items-center justify-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Selesai Ujian</span>
        </button>
      </div>

      {/* Compact Live Proctoring Camera & Session Integrity Card */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-3.5 py-2.5 flex items-center justify-between border-b border-slate-100">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Camera className="w-3.5 h-3.5 text-[#0D9488]" />
            <span>Kamera Pengawas</span>
          </span>
          <span
            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md ${
              cameraStatus === 'active'
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-slate-100 text-slate-500 border border-slate-200'
            }`}
          >
            {cameraStatus === 'active'
              ? 'AKTIF'
              : cameraStatus === 'starting'
                ? 'MEMUAT'
                : 'NONAKTIF'}
          </span>
        </div>

        {cameraStream ? (
          <div className="relative aspect-4/3 bg-slate-900">
            <CameraFeedPreview stream={cameraStream} className="w-full h-full" />
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/75 text-[10px] font-medium text-emerald-300">
              Terawasi Otomatis
            </span>
          </div>
        ) : (
          <div className="py-4 px-4 text-center text-slate-500 space-y-1 bg-slate-50">
            <CameraOff className="w-4 h-4 mx-auto text-slate-400" />
            <p className="text-[11px] font-medium">
              {cameraStatus === 'starting'
                ? 'Mengaktifkan kamera pengawas...'
                : cameraStatus === 'denied'
                  ? 'Akses kamera ditolak oleh browser'
                  : 'Kamera perangkat tidak tersedia'}
            </p>
          </div>
        )}

        <div className="px-3.5 py-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
          <span className="text-slate-600 font-medium flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-slate-400" />
            <span>Pelanggaran Sesi</span>
          </span>
          <span
            className={`font-mono tabular-nums font-bold ${
              violations.length > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {violations.length}/{maxViolations}
          </span>
        </div>
      </div>
    </aside>
  );
});

export const ExamRunner = memo(function ExamRunner({
  exam,
  attempt,
  globalConfig,
  onSaveProgress,
  onUpdateCamera,
  onRecordViolation,
  onSubmitExam,
  onExitToDashboard,
}: ExamRunnerProps) {
  const saveIntervalSeconds = Math.max(10, globalConfig?.progressSaveIntervalSeconds ?? 25);
  const disableSnapshotUpload = Boolean(globalConfig?.disableCameraSnapshotUpload);
  const orderedQuestions = useMemo(() => {
    const activeQuestions = exam.questions.filter((q) => isQuestionActive(q));
    return exam.security.shuffleQuestions
      ? deterministicShuffle(activeQuestions, attempt.id)
      : activeQuestions;
  }, [exam.questions, exam.security.shuffleQuestions, attempt.id]);

  const recoveredDraft = useMemo(
    () => loadAttemptDraft(attempt.id, attempt.studentId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt.id, attempt.studentId],
  );
  const hasRestoredLocalDraft = useMemo(() => {
    if (!recoveredDraft) return false;
    return (
      recoveredDraft.dirty ||
      Object.keys(recoveredDraft.answers).length > Object.keys(attempt.answers).length
    );
  }, [attempt.answers, recoveredDraft]);

  const initialAnswers = useMemo(
    () =>
      hasRestoredLocalDraft && recoveredDraft
        ? { ...attempt.answers, ...recoveredDraft.answers }
        : attempt.answers,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt.id],
  );
  const initialFlagged = useMemo(
    () =>
      hasRestoredLocalDraft && recoveredDraft
        ? Array.from(new Set([...attempt.flaggedQuestions, ...recoveredDraft.flaggedQuestions]))
        : attempt.flaggedQuestions,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt.id],
  );
  const initialElapsed = useMemo(
    () =>
      hasRestoredLocalDraft && recoveredDraft
        ? Math.max(attempt.elapsedSeconds, recoveredDraft.elapsedSeconds)
        : attempt.elapsedSeconds,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt.id],
  );

  const totalSeconds = exam.durationMinutes * 60;
  const initialTimeLeft = useMemo(
    () => Math.max(10, totalSeconds - initialElapsed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt.id, totalSeconds],
  );
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>(initialAnswers);
  const [flagged, setFlagged] = useState<string[]>(initialFlagged);
  const [violations, setViolations] = useState<Violation[]>(attempt.violations);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== 'undefined' ? !!document.fullscreenElement : false,
  );
  const [fullscreenEnforced, setFullscreenEnforced] = useState(false);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(attempt.status === 'locked');
  const [lockReason, setLockReason] = useState<string | null>(
    attempt.status === 'locked'
      ? attempt.violations[attempt.violations.length - 1]?.detail ?? null
      : null,
  );
  const [showConfirmSubmit, setShowConfirmSubmit] = useState(false);
  const [showMobileNavigator, setShowMobileNavigator] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncStatus, setSyncStatus] = useState<'saved' | 'saving' | 'offline' | 'pending'>(
    typeof navigator !== 'undefined' && !navigator.onLine
      ? 'offline'
      : hasRestoredLocalDraft
        ? 'pending'
        : 'saved',
  );
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [fontScale, setFontScale] = useState<ExamFontScale>(loadSavedFontScale);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'denied' | 'unavailable'>('starting');

  const isAndroidRuntime = useMemo(
    () => isAndroidDevice() || isAndroidWebViewEnvironment(),
    [],
  );

  const alertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraStatusRef = useRef<'starting' | 'active' | 'denied' | 'unavailable'>('starting');
  const answersRef = useRef(answers);
  const flaggedRef = useRef(flagged);
  const violationsRef = useRef(violations);
  const timeLeftRef = useRef(initialTimeLeft);
  const isLockedRef = useRef(attempt.status === 'locked');
  const isSubmittingRef = useRef(false);
  const intentionalStopRef = useRef(false);
  const darkFrameCountRef = useRef(0);
  const saveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blurCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    setCameraStream(null);
  }, []);

  const showTemporaryAlert = useCallback((msg: string) => {
    setAlertMessage(msg);
    if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    alertTimerRef.current = setTimeout(() => {
      setAlertMessage(null);
      alertTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    flaggedRef.current = flagged;
  }, [flagged]);

  useEffect(() => {
    violationsRef.current = violations;
  }, [violations]);

  useEffect(() => {
    isLockedRef.current = isLocked;
  }, [isLocked]);

  useEffect(() => {
    cameraStatusRef.current = cameraStatus;
  }, [cameraStatus]);

  const persistProgressWithStatus = useCallback(
    async (
      nextAnswers: Record<string, string>,
      nextFlagged: string[],
      elapsedSeconds: number,
    ) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
      } else {
        setSyncStatus('saving');
      }
      try {
        const res = await onSaveProgress(attempt.id, nextAnswers, nextFlagged, elapsedSeconds);
        if (res === false) {
          setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'pending');
        } else {
          setSyncStatus('saved');
        }
      } catch {
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'pending');
      }
    },
    [attempt.id, onSaveProgress],
  );

  // Notify Android WebView bridge & flush restored local draft if any
  useEffect(() => {
    notifyAndroidExamBridge('exam_started', {
      attemptId: attempt.id,
      examId: exam.id,
      examTitle: exam.title,
      studentId: attempt.studentId,
      isAndroidWebView: isAndroidWebViewEnvironment(),
    });
    if (hasRestoredLocalDraft) {
      showTemporaryAlert('Jawaban tersimpan di perangkat berhasil dipulihkan.');
      void persistProgressWithStatus(
        answersRef.current,
        flaggedRef.current,
        Math.max(0, totalSeconds - timeLeftRef.current),
      );
    }
    return () => {
      notifyAndroidExamBridge('exam_exited', {
        attemptId: attempt.id,
        examId: exam.id,
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt.id]);

  // Network online/offline recovery listener
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void persistProgressWithStatus(
        answersRef.current,
        flaggedRef.current,
        Math.max(0, totalSeconds - timeLeftRef.current),
      );
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [persistProgressWithStatus, totalSeconds]);

  // Attempt initial fullscreen on mount
  useEffect(() => {
    let active = true;
    if (exam.security.requireFullscreen && document.documentElement.requestFullscreen) {
      document.documentElement
        .requestFullscreen()
        .then(() => {
          if (active) {
            setIsFullscreen(true);
            setFullscreenEnforced(true);
          }
        })
        .catch(() => {
          // Environment (e.g. restricted iframe or Android WebView kiosk) blocked auto-fullscreen; do not hard-lock immediately
          if (active) {
            setIsFullscreen(false);
            setFullscreenEnforced(false);
          }
        });
    }
    return () => {
      active = false;
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
      if (blurCheckTimerRef.current) clearTimeout(blurCheckTimerRef.current);
    };
  }, [exam.security.requireFullscreen]);

  const lockForCameraViolation = useCallback(
    (detail: string, nextCameraState: 'denied' | 'unavailable') => {
      if (isLockedRef.current) return;
      isLockedRef.current = true;
      intentionalStopRef.current = true;

      const elapsed = Math.max(1, totalSeconds - timeLeftRef.current);
      void persistProgressWithStatus(answersRef.current, flaggedRef.current, elapsed);
      setCameraStatus(nextCameraState);
      onUpdateCamera(attempt.id, nextCameraState);

      const cameraViolation: Violation = {
        id: `viol-cam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'camera_blocked',
        detail,
        timestamp: new Date().toISOString(),
      };
      const nextViolations = [...violationsRef.current, cameraViolation];
      violationsRef.current = nextViolations;
      setViolations(nextViolations);
      onRecordViolation(attempt.id, cameraViolation, true);
      notifyAndroidExamBridge('exam_locked', {
        attemptId: attempt.id,
        examId: exam.id,
        reason: detail,
      });

      stopCameraStream();
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setLockReason(detail);
      setIsLocked(true);
    },
    [
      attempt.id,
      exam.id,
      onRecordViolation,
      onUpdateCamera,
      persistProgressWithStatus,
      stopCameraStream,
      totalSeconds,
    ],
  );

  // Auto-activate live proctoring camera directly upon entering exam and lock if inactive/covered
  useEffect(() => {
    if (isLocked) {
      intentionalStopRef.current = true;
      stopCameraStream();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      lockForCameraViolation(LOCK_MESSAGES.CAMERA_OFF, 'unavailable');
      return;
    }

    let cancelled = false;
    let monitorInterval: ReturnType<typeof setInterval> | null = null;
    let initialSnapTimer: ReturnType<typeof setTimeout> | null = null;
    let mutedTicks = 0;
    let checkTick = 0;
    let sentInitialSnapshot = false;

    intentionalStopRef.current = false;
    darkFrameCountRef.current = 0;

    const captureVideo = document.createElement('video');
    captureVideo.muted = true;
    captureVideo.playsInline = true;

    const monitorCanvas = document.createElement('canvas');
    monitorCanvas.width = 160;
    monitorCanvas.height = 120;

    const inspectCameraFrame = (forceSnapshot = false) => {
      if (cancelled || intentionalStopRef.current || isLockedRef.current) return;

      const activeTrack = cameraStreamRef.current?.getVideoTracks()[0];
      if (!activeTrack || activeTrack.readyState !== 'live' || !activeTrack.enabled) {
        lockForCameraViolation(LOCK_MESSAGES.CAMERA_OFF, 'denied');
        return;
      }

      if (activeTrack.muted) {
        mutedTicks += 1;
        if (mutedTicks >= 2) {
          lockForCameraViolation(LOCK_MESSAGES.CAMERA_OFF, 'denied');
        }
        return;
      }
      mutedTicks = 0;

      if (captureVideo.videoWidth === 0 || captureVideo.videoHeight === 0) return;

      try {
        const ctx = monitorCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(captureVideo, 0, 0, monitorCanvas.width, monitorCanvas.height);

        const frameData = ctx.getImageData(
          0,
          0,
          monitorCanvas.width,
          monitorCanvas.height,
        ).data;
        let lumSum = 0;
        let maxBrightness = 0;
        let sampleCount = 0;

        for (let i = 0; i < frameData.length; i += 16) {
          const r = frameData[i];
          const g = frameData[i + 1];
          const b = frameData[i + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          lumSum += lum;
          const peak = Math.max(r, g, b);
          if (peak > maxBrightness) maxBrightness = peak;
          sampleCount += 1;
        }

        const avgLuminance = sampleCount > 0 ? lumSum / sampleCount : 0;
        if (avgLuminance < 10 && maxBrightness < 20) {
          darkFrameCountRef.current += 1;
          if (darkFrameCountRef.current === 2) {
            showTemporaryAlert(
              'Peringatan: Lensa kamera terdeteksi tertutup atau gelap. Buka penutup kamera segera atau ujian akan terkunci!',
            );
          } else if (darkFrameCountRef.current >= 3) {
            lockForCameraViolation(LOCK_MESSAGES.CAMERA_COVERED, 'denied');
            return;
          }
        } else {
          darkFrameCountRef.current = 0;
        }

        checkTick += 1;
        // Upload snapshot on start and every ~44s unless Admin enabled snapshot bandwidth-saver
        if (forceSnapshot || !sentInitialSnapshot || checkTick % 22 === 0) {
          sentInitialSnapshot = true;
          if (disableSnapshotUpload) {
            onUpdateCamera(attempt.id, 'active');
          } else {
            const dataUrl = monitorCanvas.toDataURL('image/jpeg', 0.42);
            onUpdateCamera(attempt.id, 'active', dataUrl);
          }
        }
      } catch {
        // Ignore transient canvas read errors
      }
    };

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
        audio: false,
      })
      .then((stream) => {
        if (cancelled || isLockedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack || videoTrack.readyState !== 'live' || !videoTrack.enabled) {
          stream.getTracks().forEach((t) => t.stop());
          lockForCameraViolation(LOCK_MESSAGES.CAMERA_OFF, 'unavailable');
          return;
        }

        videoTrack.onended = () => {
          if (!cancelled && !intentionalStopRef.current) {
            lockForCameraViolation(LOCK_MESSAGES.CAMERA_OFF, 'denied');
          }
        };

        cameraStreamRef.current = stream;
        setCameraStream(stream);
        setCameraStatus('active');
        onUpdateCamera(attempt.id, 'active');

        captureVideo.srcObject = stream;
        captureVideo.play().catch(() => {});
        initialSnapTimer = setTimeout(() => inspectCameraFrame(true), 1200);
        monitorInterval = setInterval(() => inspectCameraFrame(false), 2000);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const errName = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
        const nextStatus: 'denied' | 'unavailable' =
          errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
            ? 'denied'
            : 'unavailable';
        lockForCameraViolation(LOCK_MESSAGES.CAMERA_OFF, nextStatus);
      });

    return () => {
      cancelled = true;
      intentionalStopRef.current = true;
      if (initialSnapTimer) clearTimeout(initialSnapTimer);
      if (monitorInterval) clearInterval(monitorInterval);
      captureVideo.srcObject = null;
      stopCameraStream();
    };
  }, [
    attempt.id,
    disableSnapshotUpload,
    isLocked,
    lockForCameraViolation,
    onUpdateCamera,
    showTemporaryAlert,
    stopCameraStream,
  ]);

  const triggerViolation = useCallback(
    (type: ViolationType, detail: string) => {
      if (isLockedRef.current) return;
      const newViolation: Violation = {
        id: `viol-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        detail,
        timestamp: new Date().toISOString(),
      };

      const nextViolations = [...violationsRef.current, newViolation];
      violationsRef.current = nextViolations;
      const shouldLock = nextViolations.length >= exam.security.maxViolations;

      setViolations(nextViolations);
      onRecordViolation(attempt.id, newViolation, shouldLock);

      if (shouldLock) {
        isLockedRef.current = true;
        intentionalStopRef.current = true;
        const elapsed = Math.max(1, totalSeconds - timeLeftRef.current);
        void persistProgressWithStatus(answersRef.current, flaggedRef.current, elapsed);
        setLockReason(detail);
        setIsLocked(true);
        notifyAndroidExamBridge('exam_locked', {
          attemptId: attempt.id,
          examId: exam.id,
          reason: detail,
        });
        stopCameraStream();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
      showTemporaryAlert(detail);
    },
    [
      attempt.id,
      exam.id,
      exam.security.maxViolations,
      onRecordViolation,
      persistProgressWithStatus,
      showTemporaryAlert,
      stopCameraStream,
      totalSeconds,
    ],
  );

  const finalizeSubmission = useCallback(
    async (reason: 'manual' | 'timeout' = 'manual') => {
      if (isSubmittingRef.current || isLockedRef.current) return;

      const elapsed = Math.max(1, totalSeconds - timeLeftRef.current);
      if (reason === 'manual') {
        const pendingUnanswered = orderedQuestions.filter(
          (q) => !isQuestionAnswered(q, answersRef.current[q.id]),
        );
        if (pendingUnanswered.length > 0) {
          void persistProgressWithStatus(answersRef.current, flaggedRef.current, elapsed);
          setSubmitError(null);
          setShowConfirmSubmit(true);
          return;
        }
      }

      isSubmittingRef.current = true;
      setIsSubmitting(true);
      setSubmitError(null);

      intentionalStopRef.current = true;
      stopCameraStream();
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }

      try {
        const res = await onSubmitExam(
          attempt.id,
          exam,
          answersRef.current,
          flaggedRef.current,
          elapsed,
          { submissionReason: reason },
        );
        if (res && res.ok === false) {
          setSubmitError('error' in res ? res.error : 'Gagal mengirim ujian.');
          setShowConfirmSubmit(true);
          intentionalStopRef.current = false;
          return;
        }
        notifyAndroidExamBridge('exam_submitted', {
          attemptId: attempt.id,
          examId: exam.id,
          answeredCount: orderedQuestions.filter((q) =>
            isQuestionAnswered(q, answersRef.current[q.id]),
          ).length,
        });
        setShowConfirmSubmit(false);
      } catch {
        setSubmitError(
          'Terjadi gangguan jaringan saat mengirim ujian. Jawaban tersimpan aman di perangkat, silakan coba kirim ulang.',
        );
        setShowConfirmSubmit(true);
        intentionalStopRef.current = false;
      } finally {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [
      attempt.id,
      exam,
      onSubmitExam,
      orderedQuestions,
      persistProgressWithStatus,
      stopCameraStream,
      totalSeconds,
    ],
  );

  const handleTimeUp = useCallback(() => {
    void finalizeSubmission('timeout');
  }, [finalizeSubmission]);

  // Security listeners
  useEffect(() => {
    if (isLocked) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        triggerViolation('focus_loss', LOCK_MESSAGES.FOCUS_LOST);
      }
    };

    const handleBlur = () => {
      // Allow browser's native camera permission prompt right when exam starts without penalizing focus
      if (cameraStatusRef.current === 'starting') return;
      if (blurCheckTimerRef.current) clearTimeout(blurCheckTimerRef.current);
      // Short grace check avoids false-positives from Android virtual keyboard/system overlays
      blurCheckTimerRef.current = setTimeout(() => {
        if (isLockedRef.current || isSubmittingRef.current) return;
        if (document.hidden || !document.hasFocus()) {
          triggerViolation('focus_loss', LOCK_MESSAGES.FOCUS_LOST);
        }
      }, isAndroidRuntime ? 350 : 120);
    };

    const handleFullscreenChange = () => {
      const nowFull = !!document.fullscreenElement;
      setIsFullscreen(nowFull);
      if (!nowFull && fullscreenEnforced && !isSubmittingRef.current) {
        triggerViolation('fullscreen_exit', LOCK_MESSAGES.FULLSCREEN_EXIT);
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (exam.security.blockShortcuts) {
        e.preventDefault();
        triggerViolation('context_menu', LOCK_MESSAGES.CONTEXT_MENU);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!exam.security.blockShortcuts) return;
      const key = e.key.toLowerCase();
      const blocked =
        ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'r', 't', 'f', 'p', 'u'].includes(key)) ||
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(key));
      if (blocked) {
        e.preventDefault();
        triggerViolation('shortcut_blocked', LOCK_MESSAGES.SHORTCUT_BLOCKED);
      }
    };

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exam.security.blockShortcuts, fullscreenEnforced, isAndroidRuntime, isLocked, triggerViolation]);

  const handlePeriodicSave = useCallback(
    (elapsedSeconds: number) => {
      void persistProgressWithStatus(
        answersRef.current,
        flaggedRef.current,
        elapsedSeconds,
      );
    },
    [persistProgressWithStatus],
  );

  useEffect(() => {
    return () => {
      if (saveDebounceRef.current) {
        clearTimeout(saveDebounceRef.current);
      }
    };
  }, []);

  const scheduleDebouncedSave = useCallback(
    (nextAnswers: Record<string, string>, nextFlagged: string[]) => {
      if (saveDebounceRef.current) {
        clearTimeout(saveDebounceRef.current);
      }
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'pending');
      saveDebounceRef.current = setTimeout(() => {
        void persistProgressWithStatus(
          nextAnswers,
          nextFlagged,
          totalSeconds - timeLeftRef.current,
        );
      }, 900);
    },
    [persistProgressWithStatus, totalSeconds],
  );

  const handleChangeFontScale = useCallback((nextScale: ExamFontScale) => {
    setFontScale(nextScale);
    try {
      localStorage.setItem(EXAM_FONT_SCALE_KEY, nextScale);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const fontScalePercent = fontScale === 'sm' ? '90%' : fontScale === 'lg' ? '115%' : '100%';
  const cycleFontScale = useCallback(() => {
    handleChangeFontScale(
      fontScale === 'sm' ? 'md' : fontScale === 'md' ? 'lg' : 'sm',
    );
  }, [fontScale, handleChangeFontScale]);

  const handleToggleFullscreenButton = useCallback(() => {
    if (isFullscreen) {
      if (fullscreenEnforced) {
        showTemporaryAlert('Mode layar penuh wajib tetap aktif selama sesi ujian berlangsung.');
        return;
      }
      document.exitFullscreen?.().catch(() => {});
      return;
    }
    document.documentElement
      ?.requestFullscreen?.()
      .then(() => setIsFullscreen(true))
      .catch(() =>
        showTemporaryAlert(
          'Browser membatasi mode layar penuh otomatis. Tekan F11 atau izinkan layar penuh pada situs ini.',
        ),
      );
  }, [fullscreenEnforced, isFullscreen, showTemporaryAlert]);

  const currentQuestion = orderedQuestions[currentIdx];
  const currentQuestionId = currentQuestion?.id;

  const handleSelectOption = useCallback(
    (option: string) => {
      if (!currentQuestionId || isLockedRef.current) return;
      const nextAnswers = { ...answersRef.current, [currentQuestionId]: option };
      setAnswers(nextAnswers);
      scheduleDebouncedSave(nextAnswers, flaggedRef.current);
    },
    [currentQuestionId, scheduleDebouncedSave],
  );

  const toggleFlag = useCallback(() => {
    if (!currentQuestionId || isLockedRef.current) return;
    const prevFlagged = flaggedRef.current;
    const nextFlagged = prevFlagged.includes(currentQuestionId)
      ? prevFlagged.filter((id) => id !== currentQuestionId)
      : [...prevFlagged, currentQuestionId];
    setFlagged(nextFlagged);
    scheduleDebouncedSave(answersRef.current, nextFlagged);
  }, [currentQuestionId, scheduleDebouncedSave]);

  const handleRequestSubmit = useCallback(() => {
    setSubmitError(null);
    setShowConfirmSubmit(true);
  }, []);
  const handleSelectQuestion = useCallback((idx: number) => {
    setCurrentIdx(idx);
    setShowMobileNavigator(false);
  }, []);
  const handleJumpToUnanswered = useCallback((idx: number) => {
    setCurrentIdx(idx);
    setShowConfirmSubmit(false);
    setShowMobileNavigator(false);
    setSubmitError(null);
  }, []);
  const handleZoomImage = useCallback((url: string) => setZoomedImageUrl(url), []);

  // Desktop keyboard navigation (ArrowLeft / ArrowRight) & quick option selection (A-E)
  useEffect(() => {
    const handleExamKeyNav = (e: KeyboardEvent) => {
      if (
        isLockedRef.current ||
        showConfirmSubmit ||
        showMobileNavigator ||
        showHelpModal ||
        Boolean(zoomedImageUrl) ||
        (fullscreenEnforced && !isFullscreen)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const checkEditable = (el: HTMLElement | null) =>
        Boolean(
          el &&
            (el.tagName === 'TEXTAREA' ||
              el.tagName === 'INPUT' ||
              el.tagName === 'SELECT' ||
              el.isContentEditable ||
              el.closest('[contenteditable="true"]')),
        );
      if (checkEditable(targetEl) || checkEditable(activeEl)) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        if (currentIdx > 0) {
          e.preventDefault();
          setCurrentIdx((prev) => Math.max(0, prev - 1));
        }
        return;
      }

      if (e.key === 'ArrowRight') {
        if (currentIdx < orderedQuestions.length - 1) {
          e.preventDefault();
          setCurrentIdx((prev) => Math.min(orderedQuestions.length - 1, prev + 1));
        }
        return;
      }

      if (!currentQuestion || currentQuestion.type === 'essay') return;
      const letterIdx = ['a', 'b', 'c', 'd', 'e'].indexOf(e.key.toLowerCase());
      if (letterIdx >= 0 && letterIdx < currentQuestion.options.length) {
        e.preventDefault();
        const chosenOption = currentQuestion.options[letterIdx];
        if (currentQuestion.type === 'complex-multiple-choice') {
          const existing = parseComplexAnswers(answersRef.current[currentQuestion.id]);
          const next = existing.includes(chosenOption)
            ? existing.filter((item) => item !== chosenOption)
            : [...existing, chosenOption];
          handleSelectOption(serializeComplexAnswers(next));
        } else {
          handleSelectOption(chosenOption);
        }
      }
    };

    window.addEventListener('keydown', handleExamKeyNav);
    return () => window.removeEventListener('keydown', handleExamKeyNav);
  }, [
    currentIdx,
    currentQuestion,
    fullscreenEnforced,
    handleSelectOption,
    isFullscreen,
    orderedQuestions.length,
    showConfirmSubmit,
    showHelpModal,
    showMobileNavigator,
    zoomedImageUrl,
  ]);

  // Close mobile bottom drawer with Escape key
  useEffect(() => {
    if (!showMobileNavigator) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMobileNavigator(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [showMobileNavigator]);

  const flaggedSet = useMemo(() => new Set(flagged), [flagged]);
  const unansweredQuestions = useMemo(
    () =>
      orderedQuestions
        .map((question, idx) => ({
          question,
          index: idx,
          number: idx + 1,
        }))
        .filter(({ question }) => !isQuestionAnswered(question, answers[question.id])),
    [orderedQuestions, answers],
  );
  const unansweredCount = unansweredQuestions.length;
  const answeredCount = orderedQuestions.length - unansweredCount;
  const progressPercent =
    orderedQuestions.length > 0 ? Math.round((answeredCount / orderedQuestions.length) * 100) : 0;
  const isCurrentFlagged = currentQuestion ? flaggedSet.has(currentQuestion.id) : false;
  const isLastQuestion = currentIdx >= orderedQuestions.length - 1;

  if (isLocked) {
    const activeLockReason =
      lockReason || violations[violations.length - 1]?.detail || LOCK_MESSAGES.SESSION_LOCKED;
    return (
      <div className="min-h-[100dvh] bg-slate-950 text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-red-500/40 rounded-2xl p-8 text-center shadow-lg shadow-slate-950/50">
          <div className="w-16 h-16 rounded-2xl bg-red-600 flex items-center justify-center mx-auto mb-5">
            <Lock className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-extrabold mb-2">Halaman Ujian Terkunci</h1>
          <p className="text-sm text-red-300 font-semibold leading-relaxed mb-3">
            {activeLockReason}
          </p>
          <p className="text-xs text-slate-300 leading-relaxed mb-6">
            Untuk membuka kembali halaman ujian ini, hubungi{' '}
            <span className="font-bold text-white">Administrator</span> agar melakukan{' '}
            <span className="font-bold text-amber-300">Reset Ujian</span>. Seluruh jawaban Anda tetap tersimpan aman.
          </p>
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-left text-xs space-y-1.5 mb-6">
            <p className="text-slate-400">
              Peserta: <span className="text-white font-bold">{attempt.studentName}</span>
            </p>
            <p className="text-slate-400">
              Pelanggaran:{' '}
              <span className="text-red-400 font-mono font-bold tabular-nums">
                {violations.length}/{exam.security.maxViolations}
              </span>
            </p>
            <p className="text-slate-400">
              Jawaban tersimpan otomatis:{' '}
              <span className="text-emerald-400 font-mono font-bold tabular-nums">
                {answeredCount} soal (aman, tidak hilang)
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onExitToDashboard}
            className="w-full py-3.5 rounded-lg bg-white text-slate-900 font-bold text-sm hover:bg-slate-100 transition-colors"
          >
            Kembali ke Dashboard Siswa
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] min-h-0 bg-slate-50 text-slate-900 flex flex-col font-sans select-none overflow-hidden overscroll-y-contain touch-manipulation">
      {/* 1. Slim Sticky Header Bar (56px) */}
      <header className="relative h-14 bg-white border-b border-slate-200 px-3 sm:px-6 sticky top-0 z-30 shrink-0">
        <div className="max-w-[1360px] mx-auto h-full flex items-center justify-between gap-2.5">
          {/* Left: Clean CBT Identity + Exam Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0D9488] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-slate-900 text-sm tracking-tight whitespace-nowrap">
                  Aura CBT
                </span>
                <span className="hidden md:inline text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="hidden md:inline text-xs font-medium text-slate-600 truncate max-w-[320px]">
                  {exam.title}
                </span>
              </div>
              <p className="lg:hidden text-[11px] font-medium text-slate-500 truncate">
                {exam.subject}
              </p>
            </div>
          </div>

          {/* Right: Live Sync, Fullscreen, Student Identity (Desktop) & Mobile Timer/Drawer */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Connection & Auto-Save Telemetry */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border ${
                !isOnline || syncStatus === 'offline'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : syncStatus === 'saving' || syncStatus === 'pending'
                    ? 'bg-teal-50 text-[#0F766E] border-teal-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
              title="Status penyimpanan otomatis jawaban"
            >
              {!isOnline || syncStatus === 'offline' ? (
                <>
                  <CloudOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="hidden sm:inline">Offline</span>
                </>
              ) : syncStatus === 'saving' ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#0D9488] shrink-0" />
                  <span className="hidden sm:inline">Menyimpan...</span>
                </>
              ) : syncStatus === 'pending' ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                  <span className="hidden sm:inline">Tertunda</span>
                </>
              ) : (
                <>
                  <Cloud className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                  <span className="hidden sm:inline">Tersimpan</span>
                </>
              )}
            </div>

            {/* Camera Proctor Mini Indicator (< 1024px) */}
            <div
              className={`lg:hidden inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border ${
                cameraStatus === 'active'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-50 text-slate-500 border-slate-200'
              }`}
              title={cameraStatus === 'active' ? 'Kamera pengawas aktif' : 'Status kamera pengawas'}
            >
              {cameraStatus === 'active' ? (
                <Camera className="w-3.5 h-3.5" />
              ) : (
                <CameraOff className="w-3.5 h-3.5" />
              )}
            </div>

            {/* Compact Always-Visible Timer (< 1024px) */}
            <div className="lg:hidden">
              <ExamTimerDisplay
                variant="header-compact"
                initialTimeLeft={initialTimeLeft}
                totalSeconds={totalSeconds}
                saveIntervalSeconds={saveIntervalSeconds}
                isLocked={isLocked}
                timeLeftRef={timeLeftRef}
                onPeriodicSave={handlePeriodicSave}
                onTimeUp={handleTimeUp}
              />
            </div>

            {/* Mobile & Tablet Question Navigator Drawer Button (< 1024px) */}
            <button
              type="button"
              onClick={() => setShowMobileNavigator(true)}
              aria-label="Buka daftar nomor soal"
              className="lg:hidden min-h-[38px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Daftar Soal</span>
              <span className="font-mono tabular-nums text-[11px] text-teal-300 font-bold">
                {answeredCount}/{orderedQuestions.length}
              </span>
            </button>

            {/* Desktop Fullscreen Button */}
            <button
              type="button"
              onClick={handleToggleFullscreenButton}
              title={
                isFullscreen
                  ? fullscreenEnforced
                    ? 'Mode layar penuh wajib aktif'
                    : 'Keluar dari layar penuh'
                  : 'Aktifkan mode layar penuh'
              }
              aria-label="Pengaturan layar penuh"
              className="hidden lg:inline-flex w-9 h-9 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4 text-[#0D9488]" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            {/* Desktop Student Identity */}
            <div className="hidden lg:flex items-center gap-2.5 pl-2.5 border-l border-slate-200 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white font-bold text-xs flex items-center justify-center shrink-0">
                {attempt.studentName
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0] || '')
                  .join('')
                  .toUpperCase() || 'S'}
              </div>
              <div className="min-w-0 leading-tight">
                <p className="text-xs font-bold text-slate-900 truncate max-w-[160px]">
                  {attempt.studentName}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                  {attempt.studentClass || attempt.studentIdentifier}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Thin Visual Progress Bar pinned along bottom edge of header */}
        <div
          className="absolute bottom-0 left-0 right-0 h-[3px] bg-slate-200/70 overflow-hidden"
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progres pengerjaan soal"
        >
          <div
            className="h-full bg-[#0D9488] transition-[width] duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      {/* Main Scrollable Exam Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
        <div className="max-w-[1360px] mx-auto px-3.5 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5">
          {/* 2. Top Exam Timer & Status Summary Strip */}
          <section
            aria-label="Ringkasan Waktu dan Progres Ujian"
            className="bg-white rounded-xl border border-slate-200 p-4 sm:px-5 sm:py-3.5"
          >
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              {/* Timer + Metadata Row */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 min-w-0 flex-1">
                <ExamTimerDisplay
                  variant="summary-ring"
                  initialTimeLeft={initialTimeLeft}
                  totalSeconds={totalSeconds}
                  saveIntervalSeconds={saveIntervalSeconds}
                  isLocked={isLocked}
                  timeLeftRef={timeLeftRef}
                  onPeriodicSave={handlePeriodicSave}
                  onTimeUp={handleTimeUp}
                />

                <div className="hidden sm:block w-px h-9 bg-slate-200 shrink-0" aria-hidden="true" />

                <div className="grid grid-cols-3 gap-3 sm:gap-6 min-w-0 flex-1 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500">Mata Ujian</p>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 truncate mt-0.5">
                      {exam.subject}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500">Jumlah Soal</p>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                      {orderedQuestions.length} Soal
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500">Sudah Dijawab</p>
                    <p className="text-xs sm:text-sm font-bold text-[#0F766E] font-mono tabular-nums mt-0.5">
                      {answeredCount} Soal
                    </p>
                  </div>
                </div>
              </div>

              {/* Font Scale & Finish Exam CTA */}
              <div className="flex items-center justify-between lg:justify-end gap-2.5 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
                {/* Compact Font Size Switcher for < xl viewports */}
                <div
                  className="xl:hidden inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5"
                  role="group"
                  aria-label="Ukuran teks soal"
                >
                  {(
                    [
                      { key: 'sm', label: 'A-', title: 'Perkecil teks soal' },
                      { key: 'md', label: 'A', title: 'Ukuran teks standar' },
                      { key: 'lg', label: 'A+', title: 'Perbesar teks soal' },
                    ] as const
                  ).map((item) => {
                    const active = fontScale === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleChangeFontScale(item.key)}
                        title={item.title}
                        aria-label={item.title}
                        aria-pressed={active}
                        className={`min-w-[30px] h-8 px-2 text-xs font-bold rounded-md transition-colors ${
                          active
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleRequestSubmit}
                  className="min-h-[42px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                >
                  <Flag className="w-4 h-4 shrink-0" />
                  <span>Akhiri Ujian</span>
                </button>
              </div>
            </div>
          </section>

          {/* 3. Main 3-Zone Workspace: Left Daftar Soal + Center Question Focus + Right Tool Rail */}
          <div className="flex flex-col lg:flex-row lg:items-start gap-5 pb-24 lg:pb-6">
            {/* Left Sidebar Navigator (Desktop >= 1024px) */}
            <ExamNavigatorSidebar
              cameraStream={cameraStream}
              cameraStatus={cameraStatus}
              orderedQuestions={orderedQuestions}
              currentIdx={currentIdx}
              answers={answers}
              flaggedSet={flaggedSet}
              answeredCount={answeredCount}
              violations={violations}
              maxViolations={exam.security.maxViolations}
              onSelectQuestion={handleSelectQuestion}
              onRequestSubmit={handleRequestSubmit}
            />

            {/* Center Primary Question Area */}
            <main className="flex-1 min-w-0 space-y-4">
              {currentQuestion ? (
                <ExamQuestionCard
                  question={currentQuestion}
                  questionIndex={currentIdx}
                  totalQuestions={orderedQuestions.length}
                  selectedAnswer={answers[currentQuestion.id]}
                  isFlagged={isCurrentFlagged}
                  fontScale={fontScale}
                  onSelectOption={handleSelectOption}
                  onZoomImage={handleZoomImage}
                />
              ) : (
                <div className="text-center py-20 text-slate-500 bg-white rounded-xl border border-slate-200">
                  Tidak ada soal pada ujian ini.
                </div>
              )}

              {/* Desktop / Tablet Question Footer Controls (hidden on mobile where sticky thumb bar sits) */}
              {orderedQuestions.length > 0 && (
                <div className="hidden lg:flex items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 px-5 py-3.5">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((prev) => Math.max(0, prev - 1))}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4 shrink-0" />
                    <span>Sebelumnya</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={toggleFlag}
                      aria-pressed={isCurrentFlagged}
                      className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors ${
                        isCurrentFlagged
                          ? 'bg-amber-100 border-amber-300 text-amber-900 hover:bg-amber-200/70'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-amber-50 hover:border-amber-200'
                      }`}
                    >
                      <Flag
                        className={`w-4 h-4 shrink-0 ${
                          isCurrentFlagged ? 'fill-amber-500 text-amber-700' : 'text-amber-500'
                        }`}
                      />
                      <span>{isCurrentFlagged ? 'Ditandai Ragu-ragu' : 'Tandai Ragu-ragu'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSubmitting}
                      aria-busy={isSubmitting}
                      onClick={() => {
                        if (!isLastQuestion) {
                          setCurrentIdx((prev) => Math.min(orderedQuestions.length - 1, prev + 1));
                        } else {
                          handleRequestSubmit();
                        }
                      }}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors"
                    >
                      {isLastQuestion ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Selesai Ujian</span>
                        </>
                      ) : (
                        <>
                          <span>Selanjutnya</span>
                          <ChevronRight className="w-4 h-4 shrink-0" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Quiet Keyboard Shortcut Guide (Desktop) */}
              {orderedQuestions.length > 0 && (
                <div className="hidden lg:flex items-center justify-between text-[11px] text-slate-500 px-1">
                  <span>
                    Gunakan tombol navigasi, daftar soal, atau pintasan keyboard{' '}
                    <strong className="font-mono text-slate-700">← / →</strong>
                    {currentQuestion && currentQuestion.type !== 'essay' && (
                      <>
                        {' '}dan <strong className="font-mono text-slate-700">A–E</strong>
                      </>
                    )}
                    .
                  </span>
                  <span className="font-mono tabular-nums text-slate-400">
                    {attempt.studentName} · {attempt.studentIdentifier}
                  </span>
                </div>
              )}
            </main>

            {/* Right Compact Functional Tool Rail (Desktop >= 1280px, strictly real controls) */}
            <aside
              aria-label="Alat Bantu Ujian"
              className="hidden xl:flex flex-col gap-2.5 w-[88px] shrink-0"
            >
              <button
                type="button"
                onClick={cycleFontScale}
                title="Ubah ukuran teks soal"
                className="bg-white hover:bg-slate-50 rounded-xl border border-slate-200 px-2 py-3 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors"
              >
                <Type className="w-4 h-4 text-slate-700" />
                <span className="text-[11px] font-semibold">Teks</span>
                <span className="text-[10px] font-mono tabular-nums text-[#0F766E] font-bold">
                  {fontScalePercent}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleFlag}
                aria-pressed={isCurrentFlagged}
                className={`rounded-xl border px-2 py-3 flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                  isCurrentFlagged
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <Flag
                  className={`w-4 h-4 ${
                    isCurrentFlagged ? 'fill-amber-500 text-amber-600' : 'text-slate-600'
                  }`}
                />
                <span className="text-[11px] font-semibold leading-tight">
                  Tandai Ragu-ragu
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowHelpModal(true)}
                className="bg-white hover:bg-slate-50 rounded-xl border border-slate-200 px-2 py-3 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors"
              >
                <HelpCircle className="w-4 h-4 text-slate-600" />
                <span className="text-[11px] font-semibold">Panduan</span>
              </button>
            </aside>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet Fixed Bottom Thumb Navigation Bar (< 1024px) */}
      {orderedQuestions.length > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-slate-200 px-3 py-2.5">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((prev) => Math.max(0, prev - 1))}
              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 text-xs font-semibold transition-colors"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span>Sebelumnya</span>
            </button>

            <button
              type="button"
              onClick={toggleFlag}
              aria-pressed={isCurrentFlagged}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                isCurrentFlagged
                  ? 'bg-amber-100 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-amber-50'
              }`}
            >
              <Flag
                className={`w-3.5 h-3.5 shrink-0 ${
                  isCurrentFlagged ? 'fill-amber-500 text-amber-700' : 'text-amber-500'
                }`}
              />
              <span>Ragu-ragu</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
              onClick={() => {
                if (!isLastQuestion) {
                  setCurrentIdx((prev) => Math.min(orderedQuestions.length - 1, prev + 1));
                } else {
                  handleRequestSubmit();
                }
              }}
              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              {isLastQuestion ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Selesai</span>
                </>
              ) : (
                <>
                  <span>Selanjutnya</span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Enforcement Overlay */}
      <AnimatePresence>
        {fullscreenEnforced && !isFullscreen && (
          <motion.div
            key="fullscreen-guard"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-950/90 backdrop-blur-[2px] z-50 flex items-center justify-center p-6 text-center"
          >
            <div className="max-w-md">
              <div className="w-16 h-16 bg-red-600 rounded-2xl mx-auto flex items-center justify-center mb-6">
                <Maximize2 className="text-white w-8 h-8" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white mb-3">Mode Layar Penuh Wajib</h2>
              <p className="text-slate-300 text-sm mb-8 leading-relaxed">
                Demi menjaga integritas ujian, Anda harus tetap berada pada mode layar penuh. Insiden ini telah dicatat ke log pengawas.
              </p>
              <button
                type="button"
                onClick={() =>
                  document.documentElement
                    .requestFullscreen()
                    .then(() => setIsFullscreen(true))
                    .catch(() =>
                      showTemporaryAlert(
                        'Browser membatasi mode layar penuh otomatis. Tekan F11 atau izinkan layar penuh pada situs ini.',
                      ),
                    )
                }
                className="bg-white text-slate-900 px-6 py-3.5 rounded-lg font-bold flex items-center gap-2.5 mx-auto hover:bg-slate-100 transition-colors"
              >
                <Monitor className="w-5 h-5" />
                <span>Aktifkan Layar Penuh</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Violation / Sync Toast Alert */}
      <AnimatePresence>
        {alertMessage && (
          <motion.div
            key="violation-toast"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-lg px-4"
          >
            <div className="bg-slate-900 text-white p-4 rounded-xl shadow-lg shadow-slate-900/20 flex items-center gap-3 border border-slate-700">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              <p className="font-medium text-xs sm:text-sm leading-snug">{alertMessage}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile & Tablet Slide-Up Bottom Drawer Navigator (< 1024px) */}
      <AnimatePresence>
        {showMobileNavigator && (
          <div
            className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end"
            role="dialog"
            aria-modal="true"
            aria-label="Daftar Nomor Soal"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setShowMobileNavigator(false)}
              className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1px] cursor-pointer"
            />

            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 32, stiffness: 360 }}
              className="relative z-10 w-full max-w-xl mx-auto bg-white rounded-t-2xl border-t border-slate-200 shadow-xl shadow-slate-900/15 max-h-[82dvh] flex flex-col cursor-default"
            >
              <div className="pt-3 pb-2.5 px-5 border-b border-slate-200 shrink-0">
                <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mb-3" />
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Daftar Soal</h3>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      {answeredCount} Terjawab · {flagged.length} Ragu-ragu · {unansweredCount} Kosong
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMobileNavigator(false)}
                    aria-label="Tutup daftar nomor soal"
                    className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto overscroll-y-contain">
                <div className="grid grid-cols-5 gap-2.5">
                  {orderedQuestions.map((q, idx) => {
                    const isActive = currentIdx === idx;
                    const isAnswered = isQuestionAnswered(q, answers[q.id]);
                    const isFlagged = flaggedSet.has(q.id);
                    return (
                      <button
                        type="button"
                        key={`mob-${q.id}`}
                        onClick={() => handleSelectQuestion(idx)}
                        aria-label={`Soal ${idx + 1}${isAnswered ? ', sudah dijawab' : ''}${isFlagged ? ', ditandai ragu-ragu' : ''}`}
                        aria-current={isActive ? 'step' : undefined}
                        className={`relative min-h-[46px] rounded-lg flex items-center justify-center font-mono tabular-nums text-xs transition-colors ${getNavigatorTileClass(
                          isActive,
                          isAnswered,
                          isFlagged,
                        )}`}
                      >
                        <span>{idx + 1}</span>
                        {!isActive && isAnswered && !isFlagged && (
                          <span
                            aria-hidden="true"
                            className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-emerald-600 text-white flex items-center justify-center"
                          >
                            <Check className="w-2 h-2 stroke-[3]" />
                          </span>
                        )}
                        {!isActive && isFlagged && (
                          <span
                            aria-hidden="true"
                            className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-500 text-white flex items-center justify-center"
                          >
                            <Flag className="w-2 h-2 fill-white" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <NavigatorLegend compact />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-600">
                  <span>
                    Kamera:{' '}
                    <strong className={cameraStatus === 'active' ? 'text-emerald-700' : 'text-slate-700'}>
                      {cameraStatus === 'active' ? 'Aktif' : 'Nonaktif'}
                    </strong>
                  </span>
                  <span>
                    Integritas:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {violations.length}/{exam.security.maxViolations}
                    </strong>
                  </span>
                  <span>
                    Sync:{' '}
                    <strong className={isOnline ? 'text-[#0F766E]' : 'text-amber-700'}>
                      {!isOnline || syncStatus === 'offline' ? 'Offline' : 'Tersimpan'}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="p-4 pt-3 border-t border-slate-200 bg-slate-50 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileNavigator(false);
                    handleRequestSubmit();
                  }}
                  className="w-full min-h-[46px] py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Flag className="w-4 h-4" />
                  <span>Akhiri Ujian</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Exam Guide & Shortcuts Modal */}
      <AnimatedModal
        open={showHelpModal}
        onClose={() => setShowHelpModal(false)}
        maxWidthClass="max-w-md"
        ariaLabel="Panduan Pengerjaan Ujian"
      >
        <div className="flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">Panduan &amp; Pintasan Ujian</h3>
            <button
              type="button"
              onClick={() => setShowHelpModal(false)}
              aria-label="Tutup panduan"
              className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
              <p className="font-bold text-slate-800">Simpan Otomatis &amp; Pemulihan Koneksi</p>
              <p>
                Setiap jawaban disimpan di perangkat dan disinkronkan ke server secara berkala. Jika koneksi internet terputus, jawaban tetap aman dan otomatis terkirim saat terhubung kembali.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
              <p className="font-bold text-slate-800">Pintasan Keyboard (Desktop)</p>
              <ul className="space-y-1">
                <li>
                  <strong className="font-mono text-slate-900">← / →</strong> : Berpindah ke soal sebelumnya / berikutnya
                </li>
                <li>
                  <strong className="font-mono text-slate-900">A – E</strong> : Memilih opsi jawaban pada soal pilihan ganda
                </li>
              </ul>
            </div>
          </div>
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex justify-end">
            <button
              type="button"
              onClick={() => setShowHelpModal(false)}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              Mengerti
            </button>
          </div>
        </div>
      </AnimatedModal>

      {/* Submit Confirmation Modal */}
      <AnimatedModal
        open={showConfirmSubmit}
        onClose={() => !isSubmitting && setShowConfirmSubmit(false)}
        maxWidthClass="max-w-lg"
        panelClassName="bg-[#FAF9F6] rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/15 p-6 space-y-5 max-h-[90dvh] overflow-y-auto"
        ariaLabel="Konfirmasi Pengumpulan Ujian"
      >
        <div>
          <h3 className="text-lg font-bold text-[#1E293B]">
            {unansweredCount > 0 ? 'Soal Belum Lengkap' : 'Konfirmasi Selesai Ujian'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            {unansweredCount > 0
              ? 'Anda belum dapat menyelesaikan ujian sebelum seluruh soal yang tersedia dijawab.'
              : 'Periksa kembali ringkasan jawaban Anda di bawah ini. Setelah dikumpulkan, jawaban tidak dapat diubah.'}
          </p>
        </div>

        {submitError && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>Pengiriman Belum Terkonfirmasi</span>
            </p>
            <p className="leading-relaxed">{submitError}</p>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
            <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wide">
              Terjawab
            </p>
            <p className="text-xl font-mono tabular-nums font-extrabold text-emerald-900 mt-0.5">
              {answeredCount}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
            <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wide">
              Ragu-ragu
            </p>
            <p className="text-xl font-mono tabular-nums font-extrabold text-amber-900 mt-0.5">
              {flagged.length}
            </p>
          </div>
          <div
            className={`p-3.5 rounded-xl border ${
              unansweredCount > 0
                ? 'bg-red-50 border-red-200'
                : 'bg-white border-slate-200'
            }`}
          >
            <p
              className={`text-[10px] font-bold uppercase tracking-wide ${
                unansweredCount > 0 ? 'text-red-700' : 'text-slate-500'
              }`}
            >
              Belum Dijawab
            </p>
            <p
              className={`text-xl font-mono tabular-nums font-extrabold mt-0.5 ${
                unansweredCount > 0 ? 'text-red-700' : 'text-[#1E293B]'
              }`}
            >
              {unansweredCount}
            </p>
          </div>
        </div>

        {unansweredCount > 0 ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-bold text-amber-950">
                  Masih ada {unansweredCount} soal yang belum dijawab
                </p>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  Klik salah satu nomor soal di bawah untuk langsung melengkapi jawaban Anda:
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1">
              {unansweredQuestions.map((item) => (
                <button
                  key={item.question.id}
                  type="button"
                  onClick={() => handleJumpToUnanswered(item.index)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white hover:bg-teal-50 border border-amber-300 hover:border-[#0D9488] text-xs font-mono font-bold text-amber-950 hover:text-[#0F766E] transition-colors"
                >
                  No. {item.number}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Seluruh {orderedQuestions.length} soal sudah terjawab. Ujian siap dikumpulkan.</span>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
          {unansweredCount > 0 ? (
            <>
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-100 text-slate-400 border border-slate-200 text-xs font-semibold cursor-not-allowed"
                title="Jawab seluruh soal terlebih dahulu sebelum menyelesaikan ujian"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Selesaikan Ujian</span>
              </button>
              <button
                type="button"
                onClick={() => handleJumpToUnanswered(unansweredQuestions[0].index)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Kembali ke Soal Belum Dijawab (No. {unansweredQuestions[0].number})</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowConfirmSubmit(false)}
                className="min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/70 disabled:opacity-50 transition-colors"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
                onClick={() => {
                  void finalizeSubmission('manual');
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Mengirim Jawaban...</span>
                  </>
                ) : submitError ? (
                  <span>Kirim Ulang Sekarang</span>
                ) : (
                  <span>Ya, Kumpulkan Sekarang</span>
                )}
              </button>
            </>
          )}
        </div>
      </AnimatedModal>

      {/* In-Page Image Zoom Lightbox (keeps student inside fullscreen exam window) */}
      <AnimatedModal
        open={Boolean(zoomedImageUrl)}
        onClose={() => setZoomedImageUrl(null)}
        maxWidthClass="max-w-3xl"
        backdropClassName="bg-slate-900/60 backdrop-blur-[1px]"
        panelClassName="bg-[#FAF9F6] rounded-2xl border border-slate-200 p-4 space-y-3 shadow-lg shadow-slate-900/15"
        ariaLabel="Tampilan Gambar Soal"
      >
        {zoomedImageUrl && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1E293B]">Tampilan Gambar Soal / Pilihan</span>
              <button
                type="button"
                onClick={() => setZoomedImageUrl(null)}
                className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
              >
                <XCircle className="w-4 h-4" />
                <span>Tutup</span>
              </button>
            </div>
            <OptimizedImage
              src={zoomedImageUrl}
              alt="Preview Diperbesar"
              priority
              wrapperClassName="w-full rounded-xl bg-white border border-slate-200"
              className="w-full max-h-[75vh] object-contain"
            />
          </>
        )}
      </AnimatedModal>
    </div>
  );
});
