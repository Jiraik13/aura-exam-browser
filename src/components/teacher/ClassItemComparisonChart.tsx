import React, { memo, useEffect, useMemo, useState } from 'react';
import { BarChart3, Search } from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { compareClassLevels, extractClassLevel } from '../../utils/examRecapExport';
import type { ClassItemVisualStat } from '../../utils/questionAnalysis';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { PaginationBar } from '../ui/PaginationBar';

type ChartMode = 'accuracy' | 'difficulty';
type ChartSortOption = 'name_asc' | 'accuracy_desc' | 'accuracy_asc';

const CLASS_PAGE_SIZE_OPTIONS = [5, 10, 20, 50];

interface ClassItemComparisonChartProps {
  classStats: ClassItemVisualStat[];
  activeClassFilter: string;
  totalQuestions: number;
  onSelectClass?: (className: string) => void;
}

/**
 * Dedicated visual bar chart comparing item accuracy and difficulty distribution across classes.
 * Intentionally avoids duplicating the score summary table from Rekap Nilai,
 * and paginates/filters cleanly when there are > 10 classes.
 */
export const ClassItemComparisonChart = memo(function ClassItemComparisonChart({
  classStats,
  activeClassFilter,
  totalQuestions,
  onSelectClass,
}: ClassItemComparisonChartProps) {
  const [mode, setMode] = useState<ChartMode>('accuracy');
  const [classSearch, setClassSearch] = useState('');
  const debouncedSearch = useDebouncedValue(classSearch, 180);
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [sortOption, setSortOption] = useState<ChartSortOption>('name_asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, levelFilter, sortOption, pageSize, classStats.length]);

  const availableLevels = useMemo(() => {
    const set = new Set<string>();
    for (const cls of classStats) {
      set.add(extractClassLevel(cls.className));
    }
    return Array.from(set).sort(compareClassLevels);
  }, [classStats]);

  const effectiveLevelFilter =
    levelFilter === 'all' || availableLevels.includes(levelFilter) ? levelFilter : 'all';

  const levelOptions: DropdownOption<string>[] = useMemo(
    () => [
      { value: 'all', label: `Semua Tingkat (${availableLevels.length})` },
      ...availableLevels.map((lvl) => ({
        value: lvl,
        label: lvl === 'Lainnya' ? 'Tingkat: Lainnya' : `Tingkat ${lvl}`,
      })),
    ],
    [availableLevels],
  );

  const sortOptions: DropdownOption<ChartSortOption>[] = useMemo(
    () => [
      { value: 'name_asc', label: 'Urut: Nama Kelas (A–Z)' },
      { value: 'accuracy_desc', label: 'Urut: Ketepatan Tertinggi' },
      { value: 'accuracy_asc', label: 'Urut: Ketepatan Terendah' },
    ],
    [],
  );

  const filteredSorted = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const filtered = classStats.filter((cls) => {
      if (
        effectiveLevelFilter !== 'all' &&
        extractClassLevel(cls.className) !== effectiveLevelFilter
      ) {
        return false;
      }
      if (q && !cls.className.toLowerCase().includes(q)) return false;
      return true;
    });

    if (sortOption === 'name_asc') return filtered;

    return filtered.slice().sort((a, b) => {
      const aHas = a.submittedCount > 0;
      const bHas = b.submittedCount > 0;
      if (aHas !== bHas) return aHas ? -1 : 1;
      const diff =
        sortOption === 'accuracy_desc'
          ? b.avgAccuracyPct - a.avgAccuracyPct
          : a.avgAccuracyPct - b.avgAccuracyPct;
      if (diff !== 0) return diff;
      return a.className.localeCompare(b.className, 'id');
    });
  }, [classStats, debouncedSearch, effectiveLevelFilter, sortOption]);

  const totalFiltered = filteredSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleClasses = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSorted.slice(start, start + pageSize);
  }, [filteredSorted, safePage, pageSize]);

  if (classStats.length < 2) {
    return null;
  }

  const showManyClassControls = classStats.length > 5;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <BarChart3 className="w-4 h-4 text-emerald-700 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900">
              Visual Perbandingan Ketepatan Soal Antarkelas
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              · Total {classStats.length} kelas · Hal. {safePage}/{totalPages}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {mode === 'accuracy'
              ? 'Rata-rata persentase jawaban benar peserta pada seluruh butir soal per kelas.'
              : 'Proporsi butir soal yang tergolong Mudah, Sedang, dan Sukar di tiap kelas.'}
          </p>
        </div>

        <div
          role="group"
          aria-label="Mode visual perbandingan kelas"
          className="grid grid-cols-2 sm:inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200 w-full sm:w-auto self-start md:self-auto shrink-0 print:hidden"
        >
          <button
            type="button"
            onClick={() => setMode('accuracy')}
            className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              mode === 'accuracy'
                ? 'bg-white text-slate-900 border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900 border border-transparent'
            }`}
          >
            Ketepatan (%)
          </button>
          <button
            type="button"
            onClick={() => setMode('difficulty')}
            className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              mode === 'difficulty'
                ? 'bg-white text-slate-900 border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900 border border-transparent'
            }`}
          >
            Sebaran Kesukaran
          </button>
        </div>
      </div>

      {showManyClassControls && (
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 pt-1 print:hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 w-full xl:w-auto">
            <div className="relative w-full lg:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={classSearch}
                onChange={(e) => setClassSearch(e.target.value)}
                placeholder="Cari nama kelas..."
                aria-label="Cari kelas pada grafik perbandingan"
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs outline-none focus:border-emerald-600 transition-colors"
              />
            </div>

            <div className="w-full lg:w-auto">
              <AnimatedDropdown<string>
                fullWidth
                value={effectiveLevelFilter}
                options={levelOptions}
                ariaLabel="Filter tingkat kelas grafik"
                buttonClassName="min-h-[38px] lg:min-w-[145px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
                onChange={(val) => setLevelFilter(val)}
              />
            </div>

            <div className="w-full sm:col-span-2 lg:col-span-1 lg:w-auto">
              <AnimatedDropdown<ChartSortOption>
                fullWidth
                value={sortOption}
                options={sortOptions}
                ariaLabel="Urutkan kelas pada grafik"
                buttonClassName="min-h-[38px] lg:min-w-[185px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
                onChange={(val) => setSortOption(val)}
              />
            </div>
          </div>

          <label className="inline-flex items-center justify-end gap-1.5 text-xs text-slate-500 self-end xl:self-auto">
            <span>Per halaman:</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label="Jumlah kelas pada grafik per halaman"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 font-bold font-mono outline-none focus:border-slate-900 min-h-[36px]"
            >
              {CLASS_PAGE_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        {mode === 'accuracy' ? (
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
              <span>Daya serap tinggi (≥70%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-600" />
              <span>Sedang (40–69%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
              <span>Perlu pendalaman (&lt;40%)</span>
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
              <span>Mudah (P &gt; 0.70)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-600" />
              <span>Sedang (0.30–0.70)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-red-500" />
              <span>Sukar (P &lt; 0.30)</span>
            </span>
          </div>
        )}
        {onSelectClass && activeClassFilter !== 'all' && (
          <button
            type="button"
            onClick={() => onSelectClass('all')}
            className="font-bold text-emerald-700 hover:text-emerald-800 print:hidden"
          >
            Tampilkan semua kelas
          </button>
        )}
      </div>

      {/* Visual Horizontal Bar Comparison */}
      {visibleClasses.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
          Tidak ada kelas yang cocok dengan filter atau pencarian saat ini.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleClasses.map((cls) => {
            const isSelected = activeClassFilter === cls.className;
            const totalRated = cls.easyCount + cls.mediumCount + cls.hardCount;
            const easyPct = totalRated > 0 ? (cls.easyCount / totalRated) * 100 : 0;
            const mediumPct = totalRated > 0 ? (cls.mediumCount / totalRated) * 100 : 0;
            const hardPct = totalRated > 0 ? (cls.hardCount / totalRated) * 100 : 0;

            const barColor =
              cls.submittedCount === 0
                ? 'bg-slate-200'
                : cls.avgAccuracyPct >= 70
                  ? 'bg-emerald-500'
                  : cls.avgAccuracyPct >= 40
                    ? 'bg-sky-600'
                    : 'bg-amber-500';

            return (
              <button
                key={cls.className}
                type="button"
                onClick={() => onSelectClass?.(isSelected ? 'all' : cls.className)}
                className={`w-full text-left p-3 rounded-lg border transition-colors print-avoid-break ${
                  isSelected
                    ? 'border-emerald-600 bg-emerald-50/40'
                    : 'border-slate-200/80 hover:border-slate-300 bg-slate-50/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {cls.className}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      ({cls.submittedCount} jawaban)
                    </span>
                  </div>

                  {mode === 'accuracy' ? (
                    <span className="text-xs font-mono tabular-nums font-extrabold text-slate-900">
                      {cls.submittedCount > 0 ? `${cls.avgAccuracyPct}% benar` : 'Belum ada data'}
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums text-slate-700">
                      {cls.submittedCount > 0
                        ? `M ${cls.easyCount} · S ${cls.mediumCount} · Sk ${cls.hardCount} (${totalQuestions} soal)`
                        : 'Belum ada data'}
                    </span>
                  )}
                </div>

                {mode === 'accuracy' ? (
                  <div className="h-3 rounded-full bg-slate-200/70 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
                      style={{ width: `${cls.submittedCount > 0 ? cls.avgAccuracyPct : 0}%` }}
                    />
                  </div>
                ) : (
                  <div className="h-3 rounded-full bg-slate-200/70 overflow-hidden flex">
                    {cls.submittedCount > 0 && totalRated > 0 && (
                      <>
                        {easyPct > 0 && (
                          <div
                            className="h-full bg-emerald-500 transition-[width] duration-300"
                            style={{ width: `${easyPct}%` }}
                            title={`Mudah: ${cls.easyCount} soal`}
                          />
                        )}
                        {mediumPct > 0 && (
                          <div
                            className="h-full bg-sky-600 transition-[width] duration-300"
                            style={{ width: `${mediumPct}%` }}
                            title={`Sedang: ${cls.mediumCount} soal`}
                          />
                        )}
                        {hardPct > 0 && (
                          <div
                            className="h-full bg-red-500 transition-[width] duration-300"
                            style={{ width: `${hardPct}%` }}
                            title={`Sukar: ${cls.hardCount} soal`}
                          />
                        )}
                      </>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {totalFiltered > 5 && (
        <div className="print:hidden">
          <PaginationBar
            currentPage={safePage}
            totalItems={totalFiltered}
            pageSize={pageSize}
            pageSizeOptions={CLASS_PAGE_SIZE_OPTIONS}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="kelas"
            className="border border-slate-200 bg-slate-50/70 rounded-lg"
          />
        </div>
      )}
    </div>
  );
});

export default ClassItemComparisonChart;
