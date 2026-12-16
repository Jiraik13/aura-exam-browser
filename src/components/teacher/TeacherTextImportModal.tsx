import React, { memo, useEffect, useState } from 'react';
import { Check, Copy, Sparkles, Upload, X } from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { Exam, Question } from '../../types';
import { getExamQuestionCount } from '../../utils/questionMeta';
import { SAMPLE_QUESTION_TEXT } from '../../utils/questionText';
import { parseQuestionsTextAsync, serializeQuestionsTextAsync } from '../../utils/workerClient';
import { RichInlineText, RichQuestionContent } from '../RichQuestionContent';
import { AnimatedModal } from '../ui/AnimatedModal';
import { LoadingIndicator } from '../ui/LoadingIndicator';

interface TeacherTextImportModalProps {
  open: boolean;
  editingExam: Exam;
  onClose: () => void;
  onEnsureExamQuestions: (examId: string, force?: boolean) => Promise<Question[]>;
  onAddQuestionsBatch: (
    examId: string,
    questions: Omit<Question, 'id'>[],
    sourceLabel?: string,
  ) => Promise<void>;
  onShowToast: (msg: string) => void;
}

export const TeacherTextImportModal = memo(function TeacherTextImportModal({
  open,
  editingExam,
  onClose,
  onEnsureExamQuestions,
  onAddQuestionsBatch,
  onShowToast,
}: TeacherTextImportModalProps) {
  const [textModalTab, setTextModalTab] = useState<'import' | 'export'>('import');
  const [rawImportText, setRawImportText] = useState('');
  const debouncedRawText = useDebouncedValue(rawImportText, 220);
  const [parsedImportPreview, setParsedImportPreview] = useState<Omit<Question, 'id'>[]>([]);
  const [isParsingText, setIsParsingText] = useState(false);
  const [exportedExamText, setExportedExamText] = useState('');
  const [isSerializingExport, setIsSerializingExport] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [copiedAllText, setCopiedAllText] = useState(false);

  const totalQuestionCount = getExamQuestionCount(editingExam);

  useEffect(() => {
    let cancelled = false;
    if (!debouncedRawText.trim()) {
      setParsedImportPreview([]);
      setIsParsingText(false);
      return;
    }
    setIsParsingText(true);
    void parseQuestionsTextAsync(debouncedRawText).then((result) => {
      if (!cancelled) {
        setParsedImportPreview(result);
        setIsParsingText(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedRawText]);

  useEffect(() => {
    if (!open || textModalTab !== 'export') return;
    let cancelled = false;
    setIsSerializingExport(true);

    const runExport = async () => {
      const questions =
        editingExam.questions.length > 0 || totalQuestionCount === 0
          ? editingExam.questions
          : await onEnsureExamQuestions(editingExam.id);
      if (cancelled) return;
      const text = await serializeQuestionsTextAsync(questions);
      if (!cancelled) {
        setExportedExamText(text);
        setIsSerializingExport(false);
      }
    };

    void runExport();

    return () => {
      cancelled = true;
    };
  }, [open, textModalTab, editingExam.id, editingExam.questions, totalQuestionCount, onEnsureExamQuestions]);

  const handleConfirmImportText = async () => {
    if (parsedImportPreview.length === 0 || isImporting) return;
    setIsImporting(true);
    try {
      await onAddQuestionsBatch(editingExam.id, parsedImportPreview, 'Import Teks Soal');
      setRawImportText('');
      onClose();
      onShowToast(`${parsedImportPreview.length} soal berhasil diimpor dari teks.`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      ariaLabel="Import & Salin Soal Berbasis Teks"
    >
      <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
        <div className="min-w-0 pr-3">
          <h3 className="font-bold text-slate-900">Import & Salin Soal Berbasis Teks</h3>
          <p className="text-xs text-slate-500">
            Salin seluruh soal sebagai teks biasa atau tempel teks soal dari guru lain / dokumen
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

      <div className="px-6 pt-3 border-b border-slate-200 flex gap-2 shrink-0 overflow-x-auto">
        <button
          type="button"
          onClick={() => setTextModalTab('import')}
          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap ${
            textModalTab === 'import'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Import dari Teks (Tempel Soal)</span>
        </button>
        <button
          type="button"
          onClick={() => setTextModalTab('export')}
          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap ${
            textModalTab === 'export'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Salin Teks Soal ({totalQuestionCount})</span>
        </button>
      </div>

      {textModalTab === 'import' ? (
        <>
          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Format: Nomor soal (`1.`), opsi (`A.`, `B.`, ...), `Kunci: B`, opsional `Poin: 20` & `Pembahasan: ...`
              </p>
              <button
                type="button"
                onClick={() => setRawImportText(SAMPLE_QUESTION_TEXT)}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold"
              >
                <Sparkles className="w-3 h-3" />
                <span>Muat Contoh Format</span>
              </button>
            </div>

            <textarea
              rows={8}
              value={rawImportText}
              onChange={(e) => setRawImportText(e.target.value)}
              placeholder={SAMPLE_QUESTION_TEXT}
              className="w-full px-3.5 py-3 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none font-mono text-xs leading-relaxed"
            />

            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Pratinjau Hasil Parsing
                </span>
                <div className="flex items-center gap-2">
                  {isParsingText && (
                    <LoadingIndicator label="Memproses..." size="xs" tone="emerald" />
                  )}
                  <span className="font-mono text-xs font-bold text-emerald-700">
                    {parsedImportPreview.length} soal terdeteksi
                  </span>
                </div>
              </div>

              {parsedImportPreview.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Tempel teks soal di atas untuk melihat pratinjau soal yang siap diimpor.
                </p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {parsedImportPreview.map((pq, i) => (
                    <div
                      key={`preview-${i}`}
                      className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs"
                    >
                      <div className="font-bold text-slate-900 flex items-start gap-1.5">
                        <span className="shrink-0">{i + 1}.</span>
                        <div className="flex-1 min-w-0">
                          <RichQuestionContent content={pq.text} compact />
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-1">
                        <span>
                          Tipe: {pq.type === 'true-false' ? 'Benar/Salah' : 'Pilihan Ganda'} ·
                          Opsi: {pq.options.length} · Kunci:
                        </span>
                        <span className="font-bold text-emerald-700">
                          <RichInlineText content={pq.correctAnswer} />
                        </span>
                        <span>· {pq.points} poin</span>
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2 bg-slate-50 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={parsedImportPreview.length === 0 || isImporting}
              aria-busy={isImporting}
              onClick={() => void handleConfirmImportText()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-40 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {isImporting ? 'Mengimpor...' : `Import ${parsedImportPreview.length} Soal`}
              </span>
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="p-6 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Bagikan teks soal ini ke guru lain (WhatsApp/Docs/Email), lalu guru lain cukup menempelkannya di tab <strong>Import dari Teks</strong>.
              </p>
              {isSerializingExport && (
                <LoadingIndicator label="Menyiapkan teks..." size="xs" tone="slate" />
              )}
            </div>
            <textarea
              readOnly
              rows={12}
              value={
                isSerializingExport
                  ? 'Sedang menyiapkan teks soal...'
                  : exportedExamText ||
                    'Belum ada soal pada paket ujian ini untuk disalin.'
              }
              className="w-full px-3.5 py-3 rounded-lg border border-slate-200 bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed"
            />
          </div>

          <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2 bg-slate-50 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={!exportedExamText || isSerializingExport}
              aria-busy={isSerializingExport}
              onClick={() => {
                navigator.clipboard?.writeText(exportedExamText).catch(() => {});
                setCopiedAllText(true);
                setTimeout(() => setCopiedAllText(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-40 transition-colors"
            >
              {copiedAllText ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Semua Teks Tersalin!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Semua Teks Soal</span>
                </>
              )}
            </button>
          </div>
        </>
      )}
    </AnimatedModal>
  );
});

export default TeacherTextImportModal;
