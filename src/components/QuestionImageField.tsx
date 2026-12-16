import React, { memo, useRef, useState } from 'react';
import { Eye, ImagePlus, Loader2, RefreshCw, Trash2, X } from 'lucide-react';
import { formatBytesCompact, processQuestionImageFile } from '../utils/questionImage';
import { AnimatedModal } from './ui/AnimatedModal';
import { OptimizedImage } from './ui/OptimizedImage';

interface QuestionImageFieldProps {
  examId: string;
  slot: string;
  target: 'question' | 'option';
  value?: string | null;
  label: string;
  compact?: boolean;
  onChange: (nextUrl: string | undefined) => void;
  onUploadMedia: (params: {
    examId: string;
    slot: string;
    compressedDataUrl: string;
    previousUrl?: string;
  }) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteMedia: (examId: string, url?: string | null) => Promise<void>;
}

export const QuestionImageField = memo(function QuestionImageField({
  examId,
  slot,
  target,
  value,
  label,
  compact = false,
  onChange,
  onUploadMedia,
  onDeleteMedia,
}: QuestionImageFieldProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [metaBadge, setMetaBadge] = useState<string | null>(null);
  const [previewZoomOpen, setPreviewZoomOpen] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setProcessing(true);
    try {
      const processed = await processQuestionImageFile(file, target);
      const uploaded = await onUploadMedia({
        examId,
        slot,
        compressedDataUrl: processed.dataUrl,
        previousUrl: value || undefined,
      });

      if (uploaded.ok === false) {
        setErrorMsg('error' in uploaded ? uploaded.error : 'Gagal mengunggah gambar.');
        return;
      }

      onChange(uploaded.url);
      setMetaBadge(
        `${processed.width}×${processed.height} • ${formatBytesCompact(processed.compressedBytes)} (Hemat ${processed.savedPercent}%)`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setProcessing(false);
    }
  };

  const handleRemove = () => {
    const oldUrl = value;
    setErrorMsg(null);
    setMetaBadge(null);
    onChange(undefined);
    if (oldUrl) {
      void onDeleteMedia(examId, oldUrl);
    }
  };

  return (
    <div className={compact ? 'mt-1.5' : 'mt-2'}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />

      {!value ? (
        <button
          type="button"
          disabled={processing}
          aria-busy={processing}
          onClick={() => fileInputRef.current?.click()}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/50 text-slate-600 hover:text-emerald-700 font-semibold transition-colors disabled:opacity-60 ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          }`}
        >
          {processing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
              <span>Mengompres & mengunggah...</span>
            </>
          ) : (
            <>
              <ImagePlus className="w-3.5 h-3.5 text-emerald-600" />
              <span>{label}</span>
            </>
          )}
        </button>
      ) : (
        <div
          className={`rounded-xl border border-slate-200 bg-slate-50/80 ${
            compact ? 'p-2 flex items-center gap-2.5' : 'p-2.5 space-y-2'
          }`}
        >
          <div className="relative shrink-0">
            <OptimizedImage
              src={value}
              alt={label}
              onClick={() => setPreviewZoomOpen(true)}
              wrapperClassName={`rounded-lg border border-slate-200 bg-white cursor-zoom-in ${
                compact ? 'w-16 h-12' : 'w-full min-h-[96px] max-h-44'
              }`}
              className={`w-full h-full object-contain ${
                compact ? 'max-h-12' : 'max-h-44'
              }`}
            />
          </div>

          <div className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-slate-700 truncate">
                {metaBadge || 'Gambar siap disimpan'}
              </p>
              {!compact && (
                <p className="text-[10px] text-slate-500">
                  Otomatis di-resize & dikompres di browser sebelum disimpan
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewZoomOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold"
                title="Preview Gambar"
              >
                <Eye className="w-3 h-3" />
                {!compact && <span>Preview</span>}
              </button>
              <button
                type="button"
                disabled={processing}
                aria-busy={processing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 text-[11px] font-bold disabled:opacity-50"
                title="Ganti Gambar"
              >
                {processing ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                <span>Ganti</span>
              </button>
              <button
                type="button"
                disabled={processing}
                aria-busy={processing}
                onClick={handleRemove}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 text-[11px] font-bold disabled:opacity-50"
                title="Hapus Gambar"
              >
                <Trash2 className="w-3 h-3" />
                <span>Hapus</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="mt-1 text-[11px] font-semibold text-red-600">{errorMsg}</p>
      )}

      <AnimatedModal
        open={Boolean(previewZoomOpen && value)}
        onClose={() => setPreviewZoomOpen(false)}
        maxWidthClass="max-w-2xl"
        backdropClassName="bg-slate-900/60 backdrop-blur-[1px]"
        panelClassName="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-lg shadow-slate-900/15"
        ariaLabel={`Preview ${label}`}
      >
        {value && (
          <>
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-800">{label}</p>
              <button
                type="button"
                onClick={() => setPreviewZoomOpen(false)}
                aria-label="Tutup preview gambar"
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <OptimizedImage
              src={value}
              alt={label}
              priority
              wrapperClassName="w-full rounded-xl bg-slate-50 border border-slate-200"
              className="w-full max-h-[70vh] object-contain"
            />
          </>
        )}
      </AnimatedModal>
    </div>
  );
});
