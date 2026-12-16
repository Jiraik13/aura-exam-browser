import React, { memo, useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationBarProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  embedded?: boolean;
  className?: string;
}

export const PaginationBar = memo(function PaginationBar({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
  itemLabel = 'data',
  embedded = false,
  className = '',
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(totalItems, safePage * pageSize);

  const visiblePages = useMemo(() => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, idx) => idx + 1);
    }
    const pages: (number | 'ellipsis')[] = [1];
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    if (start > 2) pages.push('ellipsis');
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }, [safePage, totalPages]);

  if (totalItems === 0) return null;
  if (totalPages === 1 && !onPageSizeChange) return null;

  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-5 py-3 text-xs ${
        embedded
          ? 'bg-slate-50/50 border-t border-slate-200 rounded-none'
          : 'bg-white border border-slate-200 rounded-xl'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center gap-3 text-slate-600">
        <span className="font-medium tabular-nums">
          Menampilkan <strong className="text-slate-900">{startIndex}</strong>–
          <strong className="text-slate-900">{endIndex}</strong> dari{' '}
          <strong className="text-slate-900">{totalItems}</strong> {itemLabel}
          <span className="text-slate-300 mx-1.5" aria-hidden="true">
            ·
          </span>
          Halaman <strong className="text-slate-900">{safePage}</strong> dari{' '}
          <strong className="text-slate-900">{totalPages}</strong>
        </span>

        {onPageSizeChange && totalItems > Math.min(...pageSizeOptions) && (
          <label className="inline-flex items-center gap-1.5 text-slate-500">
            <span>Per halaman:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label="Jumlah data per halaman"
              className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 font-semibold outline-none focus:border-slate-900 min-h-[36px]"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <nav aria-label="Navigasi halaman" className="flex items-center gap-1 self-end sm:self-auto">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Halaman sebelumnya"
            className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] px-2 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {visiblePages.map((item, idx) =>
            item === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1.5 text-slate-400 select-none"
                aria-hidden="true"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPageChange(item)}
                aria-current={item === safePage ? 'page' : undefined}
                className={`min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] px-2.5 inline-flex items-center justify-center rounded-lg font-semibold tabular-nums transition-colors ${
                  item === safePage
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Halaman berikutnya"
            className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] px-2 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </nav>
      )}
    </div>
  );
});
