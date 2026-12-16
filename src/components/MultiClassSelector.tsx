import React, { memo, useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, X } from 'lucide-react';
import { AVAILABLE_CLASSES } from '../constants';
import { normalizeClassList, normalizeClassName } from '../utils/classAccess';

interface MultiClassSelectorProps {
  label?: string;
  selectedClasses: string[];
  onChange: (next: string[]) => void;
  availableClasses?: string[];
  allowCustomInput?: boolean;
  allowEmptySelection?: boolean;
  disabled?: boolean;
  compact?: boolean;
  emptyMessage?: string;
}

export const MultiClassSelector = memo(function MultiClassSelector({
  label,
  selectedClasses,
  onChange,
  availableClasses,
  allowCustomInput = false,
  allowEmptySelection = false,
  disabled = false,
  compact = false,
  emptyMessage,
}: MultiClassSelectorProps) {
  const [customClass, setCustomClass] = useState('');

  const normalizedAvailable = useMemo(
    () => normalizeClassList(availableClasses ?? AVAILABLE_CLASSES),
    [availableClasses],
  );

  const availableSet = useMemo(
    () => new Set(normalizedAvailable.map((cls) => cls.toLowerCase())),
    [normalizedAvailable],
  );

  const selectedSet = useMemo(
    () => new Set(selectedClasses.map((cls) => cls.toLowerCase())),
    [selectedClasses],
  );

  const staleSelected = useMemo(
    () => selectedClasses.filter((cls) => !availableSet.has(cls.toLowerCase())),
    [selectedClasses, availableSet],
  );

  const toggleClass = (cls: string) => {
    if (disabled) return;
    const clsKey = cls.toLowerCase();
    if (selectedSet.has(clsKey)) {
      if (!allowEmptySelection && selectedClasses.length <= 1) return;
      onChange(selectedClasses.filter((c) => c.toLowerCase() !== clsKey));
    } else {
      onChange([...selectedClasses, cls]);
    }
  };

  const removeSelectedClass = (cls: string) => {
    if (disabled) return;
    if (!allowEmptySelection && selectedClasses.length <= 1) return;
    const clsKey = cls.toLowerCase();
    onChange(selectedClasses.filter((c) => c.toLowerCase() !== clsKey));
  };

  const handleAddCustom = () => {
    if (!allowCustomInput || disabled) return;
    const trimmed = normalizeClassName(customClass);
    if (!trimmed) return;
    if (!selectedSet.has(trimmed.toLowerCase())) {
      onChange([...selectedClasses, trimmed]);
    }
    setCustomClass('');
  };

  const handleSelectAllPreset = () => {
    if (disabled || normalizedAvailable.length === 0) return;
    onChange([...normalizedAvailable]);
  };

  const handleReset = () => {
    if (disabled) return;
    if (allowEmptySelection) {
      onChange([]);
      return;
    }
    if (selectedClasses.length > 1) {
      const firstValid =
        selectedClasses.find((cls) => availableSet.has(cls.toLowerCase())) ??
        normalizedAvailable[0] ??
        selectedClasses[0];
      onChange(firstValid ? [firstValid] : []);
    }
  };

  return (
    <div className="space-y-2.5">
      {label && (
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
          {label}
        </label>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-500">
          {selectedClasses.length} kelas dipilih
          {allowEmptySelection ? '' : ' (minimal 1 kelas)'}
        </span>
        {!disabled && (
          <div className="flex items-center gap-2">
            {normalizedAvailable.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllPreset}
                className="text-[11px] font-bold text-emerald-700 hover:underline"
              >
                Pilih Semua
              </button>
            )}
            {(allowEmptySelection ? selectedClasses.length > 0 : selectedClasses.length > 1) && (
              <button
                type="button"
                onClick={handleReset}
                className="text-[11px] font-semibold text-slate-400 hover:text-slate-600"
              >
                {allowEmptySelection ? 'Kosongkan' : 'Reset 1'}
              </button>
            )}
          </div>
        )}
      </div>

      {normalizedAvailable.length === 0 ? (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{emptyMessage || 'Belum ada kelas tersedia sesuai pengaturan Admin.'}</span>
        </div>
      ) : (
        <div className={`flex flex-wrap gap-1.5 ${compact ? 'max-h-32 overflow-y-auto pr-1' : ''}`}>
          {normalizedAvailable.map((cls) => {
            const isSelected = selectedSet.has(cls.toLowerCase());
            return (
              <button
                key={cls}
                type="button"
                disabled={disabled}
                onClick={() => toggleClass(cls)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors disabled:opacity-50 ${
                  isSelected
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {isSelected && <Check className="w-3 h-3" />}
                <span>{cls}</span>
              </button>
            );
          })}
        </div>
      )}

      {allowCustomInput && !disabled && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={customClass}
            onChange={(e) => setCustomClass(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustom();
              }
            }}
            placeholder="Tambah kelas baru, mis: XII TKJ 1..."
            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
          />
          <button
            type="button"
            onClick={handleAddCustom}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah</span>
          </button>
        </div>
      )}

      {selectedClasses.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {selectedClasses.map((cls) => {
            const isStale = !availableSet.has(cls.toLowerCase());
            const canRemove = !disabled && (allowEmptySelection || selectedClasses.length > 1);
            return (
              <span
                key={`chosen-${cls}`}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                  isStale
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
              >
                <span>{isStale ? `${cls} (di luar penugasan Admin)` : cls}</span>
                {canRemove && (
                  <button
                    type="button"
                    onClick={() => removeSelectedClass(cls)}
                    className={
                      isStale
                        ? 'text-amber-600 hover:text-amber-900'
                        : 'text-emerald-600 hover:text-emerald-900'
                    }
                    title={`Hapus ${cls}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      {staleSelected.length > 0 && (
        <p className="text-[11px] font-medium text-amber-700">
          Beberapa kelas di atas tidak termasuk penugasan Admin saat ini. Hapus kelas tersebut sebelum menyimpan perubahan.
        </p>
      )}
    </div>
  );
});
