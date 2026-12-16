import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ListChecks,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import { Question, QuestionType } from '../../types';
import {
  getDefaultQuestionCode,
  parseComplexAnswers,
  serializeComplexAnswers,
} from '../../utils/questionMeta';
import { containsArabic, isDominantlyArabic } from '../../utils/richQuestionContent';
import { QuestionImageField } from '../QuestionImageField';
import { RichInlineText, RichQuestionContent } from '../RichQuestionContent';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { MathArabicAuthoringBar, TextDirectionMode } from './MathArabicAuthoringBar';

const QUESTION_TYPE_OPTIONS: DropdownOption<QuestionType>[] = [
  { value: 'multiple-choice', label: 'PG (Pilihan Ganda)' },
  { value: 'complex-multiple-choice', label: 'PG Kompleks (Multi Jawaban)' },
  { value: 'essay', label: 'Esai (Uraian)' },
  { value: 'true-false', label: 'Benar / Salah' },
];

export interface TeacherQuestionInputPageProps {
  examId: string;
  examTitle: string;
  examSubject: string;
  examTargetClasses: string[];
  totalQuestions: number;
  editTarget: { question: Question; nonce: number } | null;
  onClearEditTarget: () => void;
  onGoToQuestionList: () => void;
  onAddQuestion: (examId: string, question: Omit<Question, 'id'>) => void | Promise<void>;
  onUpdateQuestion: (examId: string, question: Question) => void | Promise<void>;
  onUploadQuestionMedia: (params: {
    examId: string;
    slot: string;
    compressedDataUrl: string;
    previousUrl?: string;
  }) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteQuestionMedia: (examId: string, url?: string | null) => Promise<void>;
  onShowToast: (msg: string) => void;
}

interface SavedNoticeState {
  mode: 'created' | 'updated';
  snippet: string;
  totalAfterSave: number;
}

export const TeacherQuestionInputPage = memo(function TeacherQuestionInputPage({
  examId,
  examTitle,
  examSubject,
  examTargetClasses,
  totalQuestions,
  editTarget,
  onClearEditTarget,
  onGoToQuestionList,
  onAddQuestion,
  onUpdateQuestion,
  onUploadQuestionMedia,
  onDeleteQuestionMedia,
  onShowToast,
}: TeacherQuestionInputPageProps) {
  const defaultClassLabel = useMemo(
    () => (examTargetClasses.length > 0 ? examTargetClasses.join(', ') : ''),
    [examTargetClasses],
  );
  const suggestedCode = useMemo(
    () => getDefaultQuestionCode(totalQuestions, examSubject),
    [totalQuestions, examSubject],
  );

  const [qCode, setQCode] = useState(() => suggestedCode);
  const [qSubject, setQSubject] = useState(() => examSubject);
  const [qClassLevel, setQClassLevel] = useState(() => defaultClassLabel);
  const [qTopic, setQTopic] = useState('');
  const [qActive, setQActive] = useState(true);
  const [qType, setQType] = useState<QuestionType>('multiple-choice');
  const [qText, setQText] = useState('');
  const [qImageUrl, setQImageUrl] = useState<string | undefined>(undefined);
  const [qOptions, setQOptions] = useState<string[]>(['', '', '', '', '']);
  const [qOptionImages, setQOptionImages] = useState<(string | null)[]>([
    null,
    null,
    null,
    null,
    null,
  ]);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number | null>(null);
  const [complexCorrectIndices, setComplexCorrectIndices] = useState<number[]>([]);
  const [trueFalseCorrect, setTrueFalseCorrect] = useState<'Benar' | 'Salah'>('Benar');
  const [essayAnswerKey, setEssayAnswerKey] = useState('');
  const [qPoints, setQPoints] = useState(20);
  const [qExplanation, setQExplanation] = useState('');
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<SavedNoticeState | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [directionMode, setDirectionMode] = useState<TextDirectionMode>(() =>
    /arab/i.test(examSubject) ? 'rtl' : 'auto',
  );
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [activeField, setActiveField] = useState<
    { kind: 'question' } | { kind: 'option'; index: number } | { kind: 'essayKey' } | { kind: 'explanation' }
  >({ kind: 'question' });

  const questionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const optionInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const essayKeyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const explanationTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const pendingUploadedUrlsRef = useRef<Set<string>>(new Set<string>());

  const cleanupPendingUploads = useCallback(() => {
    const urls: string[] = Array.from(pendingUploadedUrlsRef.current);
    pendingUploadedUrlsRef.current.clear();
    urls.forEach((url) => {
      void onDeleteQuestionMedia(examId, url);
    });
  }, [examId, onDeleteQuestionMedia]);

  const clearFormFields = useCallback(
    (nextIndexOffset = 0) => {
      setQCode(getDefaultQuestionCode(totalQuestions + nextIndexOffset, examSubject));
      setQSubject(examSubject);
      setQClassLevel(defaultClassLabel);
      setQTopic('');
      setQActive(true);
      setQType('multiple-choice');
      setQText('');
      setQImageUrl(undefined);
      setQOptions(['', '', '', '', '']);
      setQOptionImages([null, null, null, null, null]);
      setCorrectOptionIndex(null);
      setComplexCorrectIndices([]);
      setTrueFalseCorrect('Benar');
      setEssayAnswerKey('');
      setQPoints(20);
      setQExplanation('');
      setEditingQuestionId(null);
      setValidationError(null);
    },
    [totalQuestions, examSubject, defaultClassLabel],
  );

  const handleResetForm = useCallback(() => {
    cleanupPendingUploads();
    clearFormFields(0);
    setSavedNotice(null);
    onClearEditTarget();
  }, [cleanupPendingUploads, clearFormFields, onClearEditTarget]);

  useEffect(() => {
    pendingUploadedUrlsRef.current.clear();
    clearFormFields(0);
    setSavedNotice(null);
  }, [examId, clearFormFields]);

  useEffect(() => {
    if (!editTarget) return;
    const q = editTarget.question;
    pendingUploadedUrlsRef.current.clear();
    setSavedNotice(null);
    setValidationError(null);
    setEditingQuestionId(q.id);
    setQCode(q.code?.trim() || getDefaultQuestionCode(0, q.subject || examSubject));
    setQSubject(q.subject?.trim() || examSubject);
    setQClassLevel(q.classLevel?.trim() || defaultClassLabel);
    setQTopic(q.topic ?? '');
    setQActive(q.active !== false);
    setQType(q.type);
    setQText(q.text);
    setQImageUrl(q.imageUrl);

    if (q.type === 'multiple-choice' || q.type === 'complex-multiple-choice') {
      const paddedOpts = Array.from({ length: 5 }, (_, i) => q.options[i] ?? '');
      const paddedImgs = Array.from({ length: 5 }, (_, i) => q.optionImages?.[i] ?? null);
      setQOptions(paddedOpts);
      setQOptionImages(paddedImgs);

      if (q.type === 'complex-multiple-choice') {
        const expectedList = parseComplexAnswers(q.correctAnswer);
        const indices: number[] = [];
        paddedOpts.forEach((opt, i) => {
          const letter = String.fromCharCode(65 + i);
          const effective = opt.trim() || (paddedImgs[i] ? `Gambar ${letter}` : '');
          if (effective && expectedList.includes(effective)) {
            indices.push(i);
          }
        });
        setComplexCorrectIndices(indices);
        setCorrectOptionIndex(null);
      } else {
        const matchedIdx = paddedOpts.findIndex((opt, i) => {
          const letter = String.fromCharCode(65 + i);
          const effective = opt.trim() || (paddedImgs[i] ? `Gambar ${letter}` : '');
          return effective !== '' && (opt === q.correctAnswer || effective === q.correctAnswer);
        });
        setCorrectOptionIndex(matchedIdx >= 0 ? matchedIdx : 0);
        setComplexCorrectIndices([]);
      }
      setEssayAnswerKey('');
    } else if (q.type === 'essay') {
      setQOptions([]);
      setQOptionImages([null, null, null, null, null]);
      setCorrectOptionIndex(null);
      setComplexCorrectIndices([]);
      setEssayAnswerKey(q.correctAnswer ?? '');
    } else {
      setQOptions(['Benar', 'Salah']);
      setQOptionImages([null, null]);
      setTrueFalseCorrect(q.correctAnswer === 'Salah' ? 'Salah' : 'Benar');
      setCorrectOptionIndex(null);
      setComplexCorrectIndices([]);
      setEssayAnswerKey('');
    }
    setQPoints(q.points);
    setQExplanation(q.explanation ?? '');
  }, [editTarget, examSubject, defaultClassLabel]);

  const handleTrackedUploadMedia = useCallback(
    async (params: {
      examId: string;
      slot: string;
      compressedDataUrl: string;
      previousUrl?: string;
    }) => {
      const result = await onUploadQuestionMedia(params);
      if (result.ok) {
        if (params.previousUrl) {
          pendingUploadedUrlsRef.current.delete(params.previousUrl);
        }
        pendingUploadedUrlsRef.current.add(result.url);
      }
      return result;
    },
    [onUploadQuestionMedia],
  );

  const handleTrackedDeleteMedia = useCallback(
    async (targetExamId: string, url?: string | null) => {
      if (url) {
        pendingUploadedUrlsRef.current.delete(url);
      }
      await onDeleteQuestionMedia(targetExamId, url);
    },
    [onDeleteQuestionMedia],
  );

  const optionAvailability = useMemo(
    () =>
      qOptions.map((opt, idx) => {
        const letter = String.fromCharCode(65 + idx);
        const imgVal = qOptionImages[idx] ?? null;
        const textVal = opt.trim();
        const effective = textVal || (imgVal ? `Gambar ${letter}` : '');
        return {
          idx,
          letter,
          hasContent: Boolean(textVal || imgVal),
          effective,
        };
      }),
    [qOptions, qOptionImages],
  );

  const activeTargetLabel = useMemo(() => {
    if (activeField.kind === 'option') {
      return `Pilihan ${String.fromCharCode(65 + activeField.index)}`;
    }
    if (activeField.kind === 'essayKey') return 'Kunci Jawaban Esai';
    if (activeField.kind === 'explanation') return 'Pembahasan Soal';
    return 'Pertanyaan Utama';
  }, [activeField]);

  const handleInsertSnippet = useCallback(
    (snippet: string) => {
      const insertIntoElement = (
        el: HTMLTextAreaElement | HTMLInputElement | null,
        currentValue: string,
        applyValue: (nextVal: string) => void,
      ) => {
        const start =
          el && typeof el.selectionStart === 'number'
            ? el.selectionStart
            : currentValue.length;
        const end =
          el && typeof el.selectionEnd === 'number'
            ? el.selectionEnd
            : start;
        const nextVal =
          currentValue.slice(0, start) + snippet + currentValue.slice(end);
        applyValue(nextVal);
        const nextCursor = start + snippet.length;
        if (el) {
          requestAnimationFrame(() => {
            el.focus();
            try {
              el.setSelectionRange(nextCursor, nextCursor);
            } catch {
              // Ignore if input type doesn't support selection range
            }
          });
        }
      };

      if (
        activeField.kind === 'option' &&
        (qType === 'multiple-choice' || qType === 'complex-multiple-choice')
      ) {
        const idx = activeField.index;
        insertIntoElement(
          optionInputRefs.current[idx] ?? null,
          qOptions[idx] ?? '',
          (nextVal) => {
            setQOptions((prev) => {
              const copy = [...prev];
              copy[idx] = nextVal;
              return copy;
            });
          },
        );
        return;
      }

      if (activeField.kind === 'essayKey' && qType === 'essay') {
        insertIntoElement(essayKeyTextareaRef.current, essayAnswerKey, setEssayAnswerKey);
        return;
      }

      if (activeField.kind === 'explanation') {
        insertIntoElement(explanationTextareaRef.current, qExplanation, setQExplanation);
        return;
      }

      insertIntoElement(questionTextareaRef.current, qText, (nextVal) => {
        setQText(nextVal);
        if (validationError) setValidationError(null);
      });
    },
    [activeField, essayAnswerKey, qExplanation, qOptions, qText, qType, validationError],
  );

  const effectiveQuestionDir: 'ltr' | 'rtl' | 'auto' =
    directionMode === 'auto'
      ? isDominantlyArabic(qText)
        ? 'rtl'
        : 'auto'
      : directionMode;

  const handleQuestionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setValidationError(null);

    if (!qText.trim() && !qImageUrl) {
      setValidationError('Isi teks pertanyaan atau unggah gambar soal terlebih dahulu.');
      return;
    }

    let finalOptions: string[] = [];
    let finalOptionImages: (string | null)[] | undefined;
    let finalCorrect = '';

    if (qType === 'true-false') {
      finalOptions = ['Benar', 'Salah'];
      finalCorrect = trueFalseCorrect;
    } else if (qType === 'essay') {
      finalOptions = [];
      finalCorrect = essayAnswerKey.trim() || 'Penilaian Uraian';
    } else {
      const paired: Array<{ origIdx: number; text: string; image: string | null }> = [];
      qOptions.forEach((opt, idx) => {
        const letter = String.fromCharCode(65 + idx);
        const textVal = opt.trim();
        const imgVal = qOptionImages[idx] ?? null;
        if (!textVal && !imgVal) return;
        paired.push({
          origIdx: idx,
          text: textVal || `Gambar ${letter}`,
          image: imgVal,
        });
      });

      if (paired.length < 2) {
        setValidationError('Minimal 2 pilihan jawaban (teks atau gambar) harus diisi.');
        return;
      }

      if (qType === 'complex-multiple-choice') {
        const selectedPairs = paired.filter((item) =>
          complexCorrectIndices.includes(item.origIdx),
        );
        if (selectedPairs.length === 0) {
          setValidationError('Pilih minimal 1 kunci jawaban benar untuk soal PG Kompleks.');
          return;
        }
        finalCorrect = serializeComplexAnswers(selectedPairs.map((p) => p.text));
      } else {
        if (correctOptionIndex === null) {
          setValidationError('Pilih kunci jawaban yang benar sebelum menyimpan soal.');
          return;
        }
        const selectedPair = paired.find((item) => item.origIdx === correctOptionIndex);
        if (!selectedPair) {
          setValidationError('Kunci jawaban yang dipilih harus memiliki teks atau gambar.');
          return;
        }
        finalCorrect = selectedPair.text;
      }

      finalOptions = paired.map((p) => p.text);
      if (paired.some((p) => Boolean(p.image))) {
        finalOptionImages = paired.map((p) => p.image);
      }
    }

    const questionTextClean = qText.trim() || 'Perhatikan gambar berikut dengan saksama.';
    const payloadBase: Omit<Question, 'id'> = {
      code: qCode.trim() || suggestedCode,
      subject: qSubject.trim() || examSubject,
      classLevel: qClassLevel.trim() || defaultClassLabel || undefined,
      topic: qTopic.trim() || undefined,
      active: qActive,
      type: qType,
      text: questionTextClean,
      imageUrl: qImageUrl,
      options: finalOptions,
      optionImages: finalOptionImages,
      correctAnswer: finalCorrect,
      points: Math.max(1, Number(qPoints) || 1),
      explanation: qExplanation.trim() || undefined,
    };

    const wasEditing = Boolean(editingQuestionId);
    setIsSaving(true);
    try {
      if (editingQuestionId) {
        await onUpdateQuestion(examId, {
          id: editingQuestionId,
          ...payloadBase,
        });
      } else {
        await onAddQuestion(examId, payloadBase);
      }

      pendingUploadedUrlsRef.current.clear();

      const nextTotal = wasEditing ? totalQuestions : totalQuestions + 1;
      const snippet =
        questionTextClean.length > 90
          ? `${questionTextClean.slice(0, 90)}...`
          : questionTextClean;

      clearFormFields(wasEditing ? 0 : 1);
      onClearEditTarget();
      setSavedNotice({
        mode: wasEditing ? 'updated' : 'created',
        snippet,
        totalAfterSave: nextTotal,
      });
      onShowToast(
        wasEditing
          ? 'Perubahan soal berhasil disimpan.'
          : `Soal baru berhasil disimpan ke "${examTitle}".`,
      );
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : 'Gagal menyimpan soal. Silakan coba lagi.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Page Top Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">
            {editingQuestionId ? 'Edit Soal Ujian' : 'Input Soal Baru'}
          </h2>
          <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Paket: <strong className="text-slate-700">{examTitle}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Total tersimpan: <strong className="text-slate-800">{totalQuestions}</strong> soal
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onClearEditTarget();
            onGoToQuestionList();
          }}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
        >
          <ListChecks className="w-4 h-4 text-emerald-600" />
          <span>Lihat Daftar Soal ({totalQuestions})</span>
        </button>
      </div>

      {/* Inline Success Notification after saving */}
      {savedNotice && (
        <div
          role="status"
          className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs sm:text-sm font-bold text-emerald-950">
                {savedNotice.mode === 'updated'
                  ? 'Perubahan soal berhasil disimpan.'
                  : 'Soal baru berhasil disimpan ke Bank Soal.'}
              </p>
              <p className="text-xs text-emerald-800 truncate">
                {savedNotice.snippet} · Total saat ini:{' '}
                <span className="font-mono font-bold tabular-nums">
                  {savedNotice.totalAfterSave}
                </span>{' '}
                soal
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onGoToQuestionList}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>Buka Daftar Soal</span>
            </button>
            <button
              type="button"
              onClick={() => setSavedNotice(null)}
              aria-label="Tutup notifikasi keberhasilan"
              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Dedicated Question Input Form */}
      <form
        onSubmit={handleQuestionSubmit}
        className="bg-white rounded-xl border border-slate-200 p-5 sm:p-7 space-y-6"
      >
        {validationError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{validationError}</span>
            </span>
            <button
              type="button"
              onClick={() => setValidationError(null)}
              aria-label="Tutup pesan validasi"
              className="p-1 rounded-lg hover:bg-red-100 text-red-600 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Metadata: Kode Soal, Mapel, Kelas, Materi, Jenis Soal, Status */}
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label htmlFor="qb-code" className="block text-xs font-bold text-slate-700 mb-1.5">
                Kode Soal
              </label>
              <input
                id="qb-code"
                type="text"
                value={qCode}
                onChange={(e) => setQCode(e.target.value)}
                placeholder="Mis: MTK-001"
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono font-semibold focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
            </div>

            <div>
              <label htmlFor="qb-subject" className="block text-xs font-bold text-slate-700 mb-1.5">
                Mata Pelajaran
              </label>
              <input
                id="qb-subject"
                type="text"
                value={qSubject}
                onChange={(e) => setQSubject(e.target.value)}
                placeholder="Mis: Matematika"
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
            </div>

            <div>
              <label htmlFor="qb-class" className="block text-xs font-bold text-slate-700 mb-1.5">
                Kelas
              </label>
              <input
                id="qb-class"
                type="text"
                value={qClassLevel}
                onChange={(e) => setQClassLevel(e.target.value)}
                placeholder="Mis: XII IPA 1"
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
            </div>

            <div>
              <label htmlFor="qb-topic" className="block text-xs font-bold text-slate-700 mb-1.5">
                Materi / Topik
              </label>
              <input
                id="qb-topic"
                type="text"
                value={qTopic}
                onChange={(e) => setQTopic(e.target.value)}
                placeholder="Mis: Turunan Fungsi"
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Jenis Soal</label>
              <AnimatedDropdown<QuestionType>
                fullWidth
                value={qType}
                options={QUESTION_TYPE_OPTIONS}
                ariaLabel="Jenis Soal"
                buttonClassName="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800"
                onChange={(nextType) => {
                  setQType(nextType);
                  setValidationError(null);
                  if (nextType === 'true-false') {
                    setQOptions(['Benar', 'Salah']);
                    setQOptionImages([null, null]);
                    setTrueFalseCorrect('Benar');
                    setCorrectOptionIndex(null);
                    setComplexCorrectIndices([]);
                  } else if (nextType === 'essay') {
                    setQOptions([]);
                    setQOptionImages([null, null, null, null, null]);
                    setCorrectOptionIndex(null);
                    setComplexCorrectIndices([]);
                  } else {
                    if (qOptions.length < 2) {
                      setQOptions(['', '', '', '', '']);
                      setQOptionImages([null, null, null, null, null]);
                    }
                    setCorrectOptionIndex(null);
                    setComplexCorrectIndices([]);
                  }
                }}
              />
            </div>

            <div>
              <label htmlFor="qb-points" className="block text-xs font-bold text-slate-700 mb-1.5">
                Bobot Poin
              </label>
              <input
                id="qb-points"
                type="number"
                min={1}
                max={100}
                value={qPoints}
                onChange={(e) => setQPoints(Number(e.target.value))}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-mono tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Status Soal</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setQActive(true)}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    qActive
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Aktif
                </button>
                <button
                  type="button"
                  onClick={() => setQActive(false)}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    !qActive
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Nonaktif
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Question Text, Rich Math/Arabic Toolbar & Image */}
        <div className="pt-5 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="qb-question-text" className="block text-xs font-bold text-slate-700">
              Pertanyaan, Rumus Matematika &amp; Teks Bacaan
            </label>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {qText.length} karakter
            </span>
          </div>

          <MathArabicAuthoringBar
            activeTargetLabel={activeTargetLabel}
            directionMode={directionMode}
            showLivePreview={showLivePreview}
            onChangeDirectionMode={setDirectionMode}
            onToggleLivePreview={() => setShowLivePreview((prev) => !prev)}
            onInsertSnippet={handleInsertSnippet}
          />

          <textarea
            ref={questionTextareaRef}
            id="qb-question-text"
            rows={6}
            dir={effectiveQuestionDir}
            lang={effectiveQuestionDir === 'rtl' ? 'ar' : undefined}
            value={qText}
            onFocus={() => setActiveField({ kind: 'question' })}
            onChange={(e) => {
              setQText(e.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder={
              directionMode === 'rtl'
                ? 'اكتب نص السؤال أو القراءة العربية هنا...'
                : 'Tuliskan pertanyaan, rumus Matematika ($...$ atau $$...$$), atau teks bacaan Bahasa Arab panjang...'
            }
            className={`w-full px-3.5 py-3 rounded-lg border border-slate-200 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none resize-y ${
              effectiveQuestionDir === 'rtl' || containsArabic(qText)
                ? 'font-arabic text-base sm:text-lg leading-[2.05]'
                : 'text-sm leading-relaxed'
            }`}
          />

          {showLivePreview && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-emerald-100 pb-2">
                <span className="text-xs font-bold text-slate-800">
                  Pratinjau Tampilan di Layar Siswa
                </span>
                <span className="text-[11px] text-slate-500">
                  Rumus LaTeX &amp; teks Arab otomatis terformat
                </span>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 p-4 text-sm sm:text-base font-semibold text-slate-900">
                {qText.trim() ? (
                  <RichQuestionContent content={qText} allowExpandPassage />
                ) : (
                  <p className="text-xs font-normal text-slate-400">
                    Belum ada teks pertanyaan untuk dipratinjau.
                  </p>
                )}
              </div>

              {(qType === 'multiple-choice' || qType === 'complex-multiple-choice') &&
                optionAvailability.some((o) => o.hasContent) && (
                  <div className="grid sm:grid-cols-2 gap-2">
                    {optionAvailability.map((info) =>
                      info.hasContent ? (
                        <div
                          key={`preview-opt-${info.letter}`}
                          className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800"
                        >
                          <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-700 font-mono font-bold flex items-center justify-center shrink-0">
                            {info.letter}
                          </span>
                          <div className="flex-1 min-w-0 pt-0.5 font-semibold">
                            <RichInlineText content={qOptions[info.idx] || info.effective} />
                          </div>
                        </div>
                      ) : null,
                    )}
                  </div>
                )}
            </div>
          )}

          <QuestionImageField
            examId={examId}
            slot="question"
            target="question"
            value={qImageUrl}
            label="Unggah Gambar Soal (Otomatis Kompres & Resize WebP)"
            onChange={setQImageUrl}
            onUploadMedia={handleTrackedUploadMedia}
            onDeleteMedia={handleTrackedDeleteMedia}
          />
        </div>

        {/* Answer Options & Answer Key */}
        <div className="pt-5 border-t border-slate-100 space-y-4">
          {qType === 'multiple-choice' || qType === 'complex-multiple-choice' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-700">
                  Pilihan Jawaban (A–E) & Gambar Pilihan
                </label>
                <span className="text-[11px] text-slate-500">
                  {qType === 'complex-multiple-choice'
                    ? 'Centang lebih dari 1 opsi yang benar sebagai Kunci Jawaban'
                    : 'Opsi E opsional · Pilih 1 Kunci Jawaban yang benar'}
                </span>
              </div>

              <div className="space-y-3">
                {qOptions.map((opt, idx) => {
                  const info = optionAvailability[idx];
                  const optImg = qOptionImages[idx] ?? null;
                  const isComplex = qType === 'complex-multiple-choice';
                  const isSelectedCorrect = isComplex
                    ? info.hasContent && complexCorrectIndices.includes(idx)
                    : info.hasContent && correctOptionIndex === idx;

                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border transition-colors space-y-2 ${
                        isSelectedCorrect
                          ? 'border-emerald-300 bg-emerald-50/40'
                          : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {isComplex ? (
                          <label
                            className={`inline-flex items-center justify-center min-w-[36px] min-h-[36px] shrink-0 ${
                              info.hasContent ? 'cursor-pointer' : 'cursor-not-allowed'
                            }`}
                            title={`Tandai opsi ${info.letter} sebagai salah satu kunci jawaban`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelectedCorrect}
                              disabled={!info.hasContent}
                              onChange={(e) => {
                                if (validationError) setValidationError(null);
                                if (e.target.checked) {
                                  setComplexCorrectIndices((prev) =>
                                    Array.from(new Set([...prev, idx])),
                                  );
                                } else {
                                  setComplexCorrectIndices((prev) =>
                                    prev.filter((i) => i !== idx),
                                  );
                                }
                              }}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed"
                            />
                          </label>
                        ) : (
                          <label
                            className={`inline-flex items-center justify-center min-w-[36px] min-h-[36px] shrink-0 ${
                              info.hasContent ? 'cursor-pointer' : 'cursor-not-allowed'
                            }`}
                            title={`Tandai opsi ${info.letter} sebagai kunci jawaban`}
                          >
                            <input
                              type="radio"
                              name="correctOption"
                              checked={isSelectedCorrect}
                              disabled={!info.hasContent}
                              onChange={() => {
                                setCorrectOptionIndex(idx);
                                if (validationError) setValidationError(null);
                              }}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed"
                            />
                          </label>
                        )}
                        <span
                          className={`w-7 h-7 rounded-lg text-xs font-mono font-bold flex items-center justify-center shrink-0 ${
                            isSelectedCorrect
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {info.letter}
                        </span>
                        <input
                          ref={(el) => {
                            optionInputRefs.current[idx] = el;
                          }}
                          type="text"
                          dir={
                            directionMode === 'auto'
                              ? isDominantlyArabic(opt)
                                ? 'rtl'
                                : 'auto'
                              : directionMode
                          }
                          lang={
                            directionMode === 'rtl' || isDominantlyArabic(opt) ? 'ar' : undefined
                          }
                          value={opt}
                          onFocus={() => setActiveField({ kind: 'option', index: idx })}
                          onChange={(e) => {
                            const next = [...qOptions];
                            next[idx] = e.target.value;
                            setQOptions(next);
                            if (validationError) setValidationError(null);
                            if (!e.target.value.trim() && !optImg) {
                              if (correctOptionIndex === idx) setCorrectOptionIndex(null);
                              setComplexCorrectIndices((prev) => prev.filter((i) => i !== idx));
                            }
                          }}
                          placeholder={
                            idx === 4
                              ? `Teks pilihan ${info.letter} (Opsional · dukung rumus $...$ & Arab)`
                              : `Teks pilihan ${info.letter}${optImg ? ' (opsional jika memakai gambar)' : ' (dukung rumus $...$ & Arab)'}`
                          }
                          className={`flex-1 min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none ${
                            containsArabic(opt) || directionMode === 'rtl'
                              ? 'font-arabic text-base'
                              : 'text-sm'
                          }`}
                        />
                      </div>

                      <div className="pl-11">
                        <QuestionImageField
                          compact
                          examId={examId}
                          slot={`opt-${info.letter.toLowerCase()}`}
                          target="option"
                          value={optImg}
                          label={`Unggah Gambar Pilihan ${info.letter}`}
                          onChange={(nextUrl) => {
                            const nextImgs = [...qOptionImages];
                            nextImgs[idx] = nextUrl ?? null;
                            setQOptionImages(nextImgs);
                            if (!opt.trim() && !nextUrl) {
                              if (correctOptionIndex === idx) setCorrectOptionIndex(null);
                              setComplexCorrectIndices((prev) => prev.filter((i) => i !== idx));
                            }
                          }}
                          onUploadMedia={handleTrackedUploadMedia}
                          onDeleteMedia={handleTrackedDeleteMedia}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2">
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  {qType === 'complex-multiple-choice'
                    ? 'Kunci Jawaban Benar (Pilih 1 atau lebih)'
                    : 'Kunci Jawaban Benar'}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {optionAvailability.map((info) => {
                    const active =
                      qType === 'complex-multiple-choice'
                        ? info.hasContent && complexCorrectIndices.includes(info.idx)
                        : info.hasContent && correctOptionIndex === info.idx;
                    return (
                      <button
                        key={`key-${info.letter}`}
                        type="button"
                        disabled={!info.hasContent}
                        onClick={() => {
                          if (validationError) setValidationError(null);
                          if (qType === 'complex-multiple-choice') {
                            setComplexCorrectIndices((prev) =>
                              prev.includes(info.idx)
                                ? prev.filter((i) => i !== info.idx)
                                : [...prev, info.idx],
                            );
                          } else {
                            setCorrectOptionIndex(info.idx);
                          }
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 min-w-[68px] min-h-[42px] px-4 py-2 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>Opsi {info.letter}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : qType === 'essay' ? (
            <div>
              <label htmlFor="qb-essay-key" className="block text-xs font-bold text-slate-700 mb-1.5">
                Kunci Jawaban / Pedoman Penskoran Esai
              </label>
              <textarea
                ref={essayKeyTextareaRef}
                id="qb-essay-key"
                rows={3}
                dir={
                  directionMode === 'auto'
                    ? isDominantlyArabic(essayAnswerKey)
                      ? 'rtl'
                      : 'auto'
                    : directionMode
                }
                value={essayAnswerKey}
                onFocus={() => setActiveField({ kind: 'essayKey' })}
                onChange={(e) => setEssayAnswerKey(e.target.value)}
                placeholder="Tuliskan kata kunci jawaban singkat atau pedoman penilaian uraian..."
                className={`w-full px-3.5 py-2.5 rounded-lg border border-slate-200 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none ${
                  containsArabic(essayAnswerKey) || directionMode === 'rtl'
                    ? 'font-arabic text-base leading-relaxed'
                    : 'text-sm'
                }`}
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Kunci Jawaban (Benar / Salah)
              </label>
              <div className="grid grid-cols-2 gap-3 max-w-sm">
                {(['Benar', 'Salah'] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTrueFalseCorrect(val)}
                    className={`min-h-[42px] py-2.5 px-4 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                      trueFalseCorrect === val
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Pembahasan */}
        <div className="pt-5 border-t border-slate-100">
          <label htmlFor="qb-explanation" className="block text-xs font-bold text-slate-700 mb-1.5">
            Pembahasan Soal (Opsional)
          </label>
          <textarea
            ref={explanationTextareaRef}
            id="qb-explanation"
            rows={3}
            dir={
              directionMode === 'auto'
                ? isDominantlyArabic(qExplanation)
                  ? 'rtl'
                  : 'auto'
                : directionMode
            }
            value={qExplanation}
            onFocus={() => setActiveField({ kind: 'explanation' })}
            onChange={(e) => setQExplanation(e.target.value)}
            placeholder="Tuliskan penjelasan atau langkah penyelesaian soal (mendukung rumus Matematika $...$ & teks Arab)"
            className={`w-full px-3.5 py-2.5 rounded-lg border border-slate-200 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none resize-y ${
              containsArabic(qExplanation) || directionMode === 'rtl'
                ? 'font-arabic text-base leading-relaxed'
                : 'text-sm'
            }`}
          />
        </div>

        {/* Footer Buttons */}
        <div className="pt-5 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onClearEditTarget();
              onGoToQuestionList();
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
          >
            <ListChecks className="w-4 h-4" />
            <span>Menuju Daftar Soal</span>
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleResetForm}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Form</span>
            </button>

            <button
              type="submit"
              disabled={isSaving}
              aria-busy={isSaving}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>
                {isSaving
                  ? 'Menyimpan...'
                  : editingQuestionId
                    ? 'Simpan Perubahan'
                    : 'Simpan Soal'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
});

export default TeacherQuestionInputPage;
