import React, { memo } from 'react';
import { Loader2 } from 'lucide-react';

interface LoadingIndicatorProps {
  label?: string;
  size?: 'xs' | 'sm' | 'md';
  tone?: 'slate' | 'emerald' | 'indigo' | 'amber';
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<LoadingIndicatorProps['tone']>, string> = {
  slate: 'text-slate-600 bg-slate-100 border-slate-200',
  emerald: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  indigo: 'text-indigo-700 bg-indigo-50 border-indigo-200',
  amber: 'text-amber-700 bg-amber-50 border-amber-200',
};

const ICON_SIZE: Record<NonNullable<LoadingIndicatorProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
};

export const LoadingIndicator = memo(function LoadingIndicator({
  label = 'Memuat data...',
  size = 'sm',
  tone = 'slate',
  className = '',
}: LoadingIndicatorProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${TONE_CLASSES[tone]} ${className}`}
    >
      <Loader2 className={`${ICON_SIZE[size]} animate-spin shrink-0`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
});

interface SyncStatusBannerProps {
  active: boolean;
  label?: string;
}

export const SyncStatusBanner = memo(function SyncStatusBanner({
  active,
  label = 'Menyinkronkan data terbaru dari server...',
}: SyncStatusBannerProps) {
  if (!active) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-sm print:hidden"
    >
      <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
});
