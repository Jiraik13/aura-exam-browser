import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Copy,
  Eye,
  FileSpreadsheet,
  Search,
  X,
} from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { Exam, ExamAttempt } from '../../types';
import {
  compareClassLevels,
  extractClassLevel,
  type ClassRecapGroup,
} from '../../utils/examRecapExport';
import { formatExamScheduleLabel } from '../../utils/examSchedule';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PaginationBar } from '../ui/PaginationBar';
import {
  PastelStatusPill,
  ResponsiveDataTable,
  TableStatusBadge,
} from '../ui/ResponsiveDataTable';

type ClassSortOption = 'name_asc' | 'avg_desc' | 'avg_asc' | 'pass_desc' | 'pass_asc';

const CLASS_PAGE_SIZE_OPTIONS = [5, 10, 20, 50];

interface TeacherScoreRecapPageProps {
  analyticsExam: Exam;
  activeClassFilter: string;
  classGroups: ClassRecapGroup[];
  totalParticipants: number;
  submittedCount: number;
  avg: number;
  highest: number;
  lowest: number;
  passedCount: number;
  passRate: number;
  expandedClasses: Record<string, boolean>;
  classPreviewRows: number;
  onToggleExpandClass: (className: string) => void;
  onCopyRecapTable: (targetClass?: string) => void;
  onExportExcelTable: (targetClass?: string) => void;
}

export const TeacherScoreRecapPage = memo(function TeacherScoreRecapPage({
  analyticsExam,
  activeClassFilter,
  classGroups,
  totalParticipants,
  submittedCount,
  avg,
  highest,
  lowest,
  passedCount,
  passRate,
  expandedClasses,
  classPreviewRows,
  onToggleExpandClass,
  onCopyRecapTable,
  onExportExcelTable,
}: TeacherScoreRecapPageProps) {
  const [classSearch, setClassSearch] = useState('');
  const debouncedClassSearch = useDebouncedValue(classSearch, 180);
  const [classLevelFilter, setClassLevelFilter] = useState<string>('all');
  const [sortOption, setSortOption] = useState<ClassSortOption>('name_asc');
  const [classPage, setClassPage] = useState(1);
  const [classPageSize, setClassPageSize] = useState<number>(10);
  const [selectedAttemptDetail, setSelectedAttemptDetail] = useState<ExamAttempt | null>(null);

  useEffect(() => {
    setClassSearch('');
    setClassLevelFilter('all');
    setClassPage(1);
  }, [analyticsExam.id]);

  useEffect(() => {
    setClassPage(1);
  }, [activeClassFilter, debouncedClassSearch, classLevelFilter, sortOption, classPageSize]);

  const availableLevels = useMemo(() => {
    const levelSet = new Set<string>();
    for (const grp of classGroups) {
      levelSet.add(extractClassLevel(grp.className));
    }
    return Array.from(levelSet).sort(compareClassLevels);
  }, [classGroups]);

  const effectiveLevelFilter =
    classLevelFilter === 'all' || availableLevels.includes(classLevelFilter)
      ? classLevelFilter
      : 'all';

  const levelOptions: DropdownOption<string>[] = useMemo(
    () => [
      {
        value: 'all',
        label: `Semua Tingkat (${availableLevels.length})`,
      },
      ...availableLevels.map((lvl) => ({
        value: lvl,
        label: lvl === 'Lainnya' ? 'Tingkat: Lainnya' : `Tingkat ${lvl}`,
      })),
    ],
    [availableLevels],
  );

  const sortOptions: DropdownOption<ClassSortOption>[] = useMemo(
    () => [
      { value: 'name_asc', label: 'Urut: Nama Kelas (A–Z)' },
      { value: 'avg_desc', label: 'Urut: Nilai Rata-Rata Tertinggi' },
      { value: 'avg_asc', label: 'Urut: Nilai Rata-Rata Terendah' },
      { value: 'pass_desc', label: 'Urut: Ketuntasan Tertinggi' },
      { value: 'pass_asc', label: 'Urut: Ketuntasan Terendah' },
    ],
    [],
  );

  const filteredSortedClasses = useMemo(() => {
    const q = debouncedClassSearch.trim().toLowerCase();
    const filtered = classGroups.filter((grp) => {
      if (effectiveLevelFilter !== 'all' && extractClassLevel(grp.className) !== effectiveLevelFilter) {
        return false;
      }
      if (q && !grp.className.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    if (sortOption === 'name_asc') {
      return filtered;
    }

    return filtered.slice().sort((a, b) => {
      const aHas = a.summary.submittedCount > 0;
      const bHas = b.summary.submittedCount > 0;
      if (aHas !== bHas) return aHas ? -1 : 1;

      if (sortOption === 'avg_desc' || sortOption === 'avg_asc') {
        const diff =
          sortOption === 'avg_desc'
            ? b.summary.averagePercentage - a.summary.averagePercentage
            : a.summary.averagePercentage - b.summary.averagePercentage;
        if (diff !== 0) return diff;
      } else {
        const diff =
          sortOption === 'pass_desc'
            ? b.summary.passRate - a.summary.passRate
            : a.summary.passRate - b.summary.passRate;
        if (diff !== 0) return diff;
      }
      return a.className.localeCompare(b.className, 'id');
    });
  }, [classGroups, debouncedClassSearch, effectiveLevelFilter, sortOption]);

  const totalFilteredClasses = filteredSortedClasses.length;
  const totalClassPages = Math.max(1, Math.ceil(totalFilteredClasses / classPageSize));
  const safeClassPage = Math.min(classPage, totalClassPages);
  const paginatedClasses = useMemo(() => {
    const start = (safeClassPage - 1) * classPageSize;
    return filteredSortedClasses.slice(start, start + classPageSize);
  }, [filteredSortedClasses, safeClassPage, classPageSize]);

  const handleToggleColumnSort = (field: 'avg' | 'pass') => {
    if (field === 'avg') {
      setSortOption((prev) => (prev === 'avg_desc' ? 'avg_asc' : 'avg_desc'));
    } else {
      setSortOption((prev) => (prev === 'pass_desc' ? 'pass_asc' : 'pass_desc'));
    }
  };

  const showClassToolbar = classGroups.length > 1;

  return (
    <div className="space-y-6">
      {/* KPI Strip: 2-col on mobile, 3-col on tablet, 5-col on desktop */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 print:grid-cols-5 gap-3 sm:gap-4 print:gap-2 print-avoid-break">
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Jumlah Peserta</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {totalParticipants}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums print:text-[10px] print:text-slate-700">
            {submittedCount} selesai dinilai
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Nilai Rata-Rata</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-sky-700 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {submittedCount > 0 ? `${avg}%` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 truncate print:text-[10px] print:text-slate-700">
            {activeClassFilter === 'all' ? 'Semua kelas' : `Kelas ${activeClassFilter}`}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Nilai Tertinggi</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {submittedCount > 0 ? `${highest}%` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 print:text-[10px] print:text-slate-700">Capaian maksimal</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Nilai Terendah</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-amber-700 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {submittedCount > 0 ? `${lowest}%` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 print:text-[10px] print:text-slate-700">Capaian minimal</p>
        </div>
        <div className="col-span-2 sm:col-span-2 lg:col-span-1 bg-white rounded-xl border border-slate-200 p-4 sm:p-5 min-w-0 print:col-span-1 print:rounded-none print:border-slate-400 print:p-2.5">
          <p className="text-xs font-semibold text-slate-500 print:text-[10px] print:text-black">Tingkat Ketuntasan</p>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1.5 sm:mt-2 print:text-base print:mt-0.5 print:text-black">
            {submittedCount > 0 ? `${passRate}%` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums print:text-[10px] print:text-slate-700">
            {passedCount} lulus · KKM {analyticsExam.passingScore}%
          </p>
        </div>
      </div>

      {/* Class Comparison Summary (Exclusive to Rekap Nilai) */}
      {classGroups.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden print:rounded-none print:border-0 print:overflow-visible">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 rounded-t-xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 print:hidden">
            <div className="min-w-0">
              <h3 className="text-sm font-bold">Ringkasan Perbandingan Nilai Berdasarkan Kelas</h3>
              <p className="text-xs text-slate-300 mt-0.5 truncate">
                {analyticsExam.title} · {analyticsExam.subject} · Jadwal:{' '}
                {formatExamScheduleLabel(analyticsExam)}
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums font-bold text-emerald-300 shrink-0">
              Total {classGroups.length} Kelas · Halaman {safeClassPage} dari {totalClassPages}
            </div>
          </div>

          {showClassToolbar && (
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col xl:flex-row xl:items-center justify-between gap-3 print:hidden">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 w-full xl:w-auto">
                <div className="relative w-full lg:w-56">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={classSearch}
                    onChange={(e) => setClassSearch(e.target.value)}
                    placeholder="Cari nama kelas..."
                    aria-label="Cari berdasarkan nama kelas"
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs outline-none focus:border-slate-900"
                  />
                </div>

                <div className="w-full lg:w-auto">
                  <AnimatedDropdown<string>
                    fullWidth
                    value={effectiveLevelFilter}
                    options={levelOptions}
                    ariaLabel="Filter berdasarkan tingkat kelas"
                    buttonClassName="min-h-[40px] lg:min-w-[155px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800"
                    onChange={(val) => setClassLevelFilter(val)}
                  />
                </div>

                <div className="w-full sm:col-span-2 lg:col-span-1 lg:w-auto">
                  <AnimatedDropdown<ClassSortOption>
                    fullWidth
                    value={sortOption}
                    options={sortOptions}
                    ariaLabel="Urutkan ringkasan kelas"
                    buttonClassName="min-h-[40px] lg:min-w-[215px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800"
                    onChange={(val) => setSortOption(val)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 text-xs text-slate-600 font-mono tabular-nums">
                <span>
                  {totalFilteredClasses === classGroups.length
                    ? `${totalFilteredClasses} kelas`
                    : `${totalFilteredClasses} dari ${classGroups.length} kelas`}
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <label className="inline-flex items-center gap-1.5 font-sans text-slate-500">
                  <span>Tampil:</span>
                  <select
                    value={classPageSize}
                    onChange={(e) => setClassPageSize(Number(e.target.value))}
                    aria-label="Jumlah kelas per halaman"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-bold font-mono outline-none focus:border-slate-900 min-h-[36px]"
                  >
                    {CLASS_PAGE_SIZE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt} kelas
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* Responsive Screen Table (Mobile Card-List / Tablet Compact Sticky / Desktop Minimalist) */}
          <div className="print:hidden">
            <ResponsiveDataTable<ClassRecapGroup>
              embedded
              data={paginatedClasses}
              getRowKey={(grp) => grp.className}
              ariaLabel="Tabel Ringkasan Perbandingan Nilai Berdasarkan Kelas"
              emptyTitle="Tidak ada kelas ditemukan"
              emptyDescription="Tidak ada kelas yang sesuai dengan pencarian atau filter tingkat saat ini."
              mobilePrimaryTitle={(grp) => grp.className}
              mobilePrimarySubtitle={(grp) =>
                `${grp.summary.submittedCount}/${grp.summary.totalParticipants} selesai · ${grp.summary.passedCount} lulus KKM`
              }
              mobileStatus={(grp): TableStatusBadge =>
                grp.summary.submittedCount === 0
                  ? { label: 'Belum Ada Nilai', tone: 'slate' }
                  : grp.summary.passRate >= 75
                    ? { label: `Tuntas ${grp.summary.passRate}%`, tone: 'emerald' }
                    : { label: `Tuntas ${grp.summary.passRate}%`, tone: 'amber' }
              }
              mobileSecondaryFields={[
                {
                  label: 'Rata-Rata',
                  numeric: true,
                  value: (grp) =>
                    grp.summary.submittedCount > 0
                      ? `${grp.summary.averagePercentage}%`
                      : '—',
                },
                {
                  label: 'Nilai Tertinggi',
                  numeric: true,
                  value: (grp) =>
                    grp.summary.submittedCount > 0
                      ? `${grp.summary.highestPercentage}%`
                      : '—',
                },
                {
                  label: 'Nilai Terendah',
                  numeric: true,
                  value: (grp) =>
                    grp.summary.submittedCount > 0
                      ? `${grp.summary.lowestPercentage}%`
                      : '—',
                },
              ]}
              mobileMetricLabel="Ketuntasan & Lulus KKM"
              mobileMetricValue={(grp) =>
                grp.summary.submittedCount > 0
                  ? `${grp.summary.passRate}% (${grp.summary.passedCount} siswa)`
                  : 'Belum ada nilai'
              }
              tabletStickyHeader="Kelas"
              tabletStickyCell={(grp) => (
                <div className="min-w-[130px] max-w-[170px]">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {grp.className}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500">
                    {grp.summary.submittedCount}/{grp.summary.totalParticipants} selesai
                  </p>
                </div>
              )}
              tabletColumns={[
                {
                  id: 'avg',
                  header: 'Rata-Rata',
                  align: 'right',
                  numeric: true,
                  render: (grp) =>
                    grp.summary.submittedCount > 0 ? (
                      <span className="font-semibold text-sky-700">
                        {grp.summary.averagePercentage}%
                      </span>
                    ) : (
                      '—'
                    ),
                },
                {
                  id: 'range',
                  header: 'Tertinggi / Terendah',
                  align: 'right',
                  numeric: true,
                  render: (grp) =>
                    grp.summary.submittedCount > 0
                      ? `${grp.summary.highestPercentage}% / ${grp.summary.lowestPercentage}%`
                      : '—',
                },
                {
                  id: 'pass',
                  header: 'Ketuntasan',
                  align: 'right',
                  numeric: true,
                  render: (grp) => (
                    <PastelStatusPill
                      badge={
                        grp.summary.submittedCount === 0
                          ? { label: '—', tone: 'slate' }
                          : grp.summary.passRate >= 75
                            ? { label: `${grp.summary.passRate}%`, tone: 'emerald' }
                            : { label: `${grp.summary.passRate}%`, tone: 'amber' }
                      }
                    />
                  ),
                },
              ]}
              desktopColumns={[
                {
                  id: 'className',
                  header: (
                    <button
                      type="button"
                      onClick={() => setSortOption('name_asc')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 uppercase whitespace-nowrap"
                    >
                      <span>Kelas</span>
                      {sortOption === 'name_asc' && <ArrowUp className="w-3 h-3 text-slate-700" />}
                    </button>
                  ),
                  render: (grp) => (
                    <span className="font-semibold text-slate-900">{grp.className}</span>
                  ),
                },
                {
                  id: 'total',
                  header: 'Peserta',
                  align: 'right',
                  numeric: true,
                  render: (grp) => grp.summary.totalParticipants,
                },
                {
                  id: 'submitted',
                  header: 'Selesai',
                  align: 'right',
                  numeric: true,
                  render: (grp) => grp.summary.submittedCount,
                },
                {
                  id: 'avg',
                  header: (
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('avg')}
                      className="inline-flex items-center justify-end gap-1 hover:text-slate-900 uppercase whitespace-nowrap"
                    >
                      <span>Rata-Rata</span>
                      {sortOption === 'avg_desc' ? (
                        <ArrowDown className="w-3 h-3 text-sky-700" />
                      ) : sortOption === 'avg_asc' ? (
                        <ArrowUp className="w-3 h-3 text-sky-700" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  ),
                  align: 'right',
                  numeric: true,
                  render: (grp) => (
                    <span className="font-semibold text-sky-700">
                      {grp.summary.submittedCount > 0 ? `${grp.summary.averagePercentage}%` : '—'}
                    </span>
                  ),
                },
                {
                  id: 'high',
                  header: 'Tertinggi',
                  align: 'right',
                  numeric: true,
                  render: (grp) => (
                    <span className="font-semibold text-emerald-700">
                      {grp.summary.submittedCount > 0 ? `${grp.summary.highestPercentage}%` : '—'}
                    </span>
                  ),
                },
                {
                  id: 'low',
                  header: 'Terendah',
                  align: 'right',
                  numeric: true,
                  render: (grp) => (
                    <span className="font-semibold text-amber-700">
                      {grp.summary.submittedCount > 0 ? `${grp.summary.lowestPercentage}%` : '—'}
                    </span>
                  ),
                },
                {
                  id: 'passed',
                  header: 'Lulus KKM',
                  align: 'right',
                  numeric: true,
                  render: (grp) => grp.summary.passedCount,
                },
                {
                  id: 'passRate',
                  header: (
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('pass')}
                      className="inline-flex items-center justify-end gap-1 hover:text-slate-900 uppercase whitespace-nowrap"
                    >
                      <span>Ketuntasan</span>
                      {sortOption === 'pass_desc' ? (
                        <ArrowDown className="w-3 h-3 text-emerald-700" />
                      ) : sortOption === 'pass_asc' ? (
                        <ArrowUp className="w-3 h-3 text-emerald-700" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  ),
                  align: 'right',
                  numeric: true,
                  render: (grp) => (
                    <PastelStatusPill
                      badge={
                        grp.summary.submittedCount === 0
                          ? { label: '—', tone: 'slate' }
                          : grp.summary.passRate >= 75
                            ? { label: `${grp.summary.passRate}%`, tone: 'emerald' }
                            : { label: `${grp.summary.passRate}%`, tone: 'amber' }
                      }
                    />
                  ),
                },
              ]}
              actions={[
                {
                  id: 'export-xls',
                  label: 'Ekspor Kelas (.xls)',
                  tooltip: 'Ekspor rekap nilai kelas ini ke format Excel (.xls)',
                  icon: FileSpreadsheet,
                  tone: 'primary',
                  onClick: (grp) => onExportExcelTable(grp.className),
                },
              ]}
            />
          </div>

          {/* Print-only Full Class Summary Table (Sharp B&W Borders) */}
          <div className="hidden print-show-table print-expand space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-black">
              A. Ringkasan Perbandingan Nilai Per Kelas
            </h3>
            <table className="w-full text-left text-[11px] border-collapse border border-slate-400 text-black">
              <thead className="bg-slate-100 text-[10px] uppercase text-black print-static">
                <tr className="print-avoid-break">
                  <th className="py-1.5 px-2.5 border border-slate-400 font-bold">Kelas</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Peserta</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Selesai</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Rata-Rata</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Tertinggi</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Terendah</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Lulus KKM</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Ketuntasan</th>
                </tr>
              </thead>
              <tbody>
                {filteredSortedClasses.map((grp) => (
                  <tr key={`print-sum-${grp.className}`} className="print-avoid-break">
                    <td className="py-1.5 px-2.5 border border-slate-400 font-bold text-black">
                      {grp.className}
                    </td>
                    <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                      {grp.summary.totalParticipants}
                    </td>
                    <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                      {grp.summary.submittedCount}
                    </td>
                    <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums font-bold">
                      {grp.summary.submittedCount > 0 ? `${grp.summary.averagePercentage}%` : '—'}
                    </td>
                    <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                      {grp.summary.submittedCount > 0 ? `${grp.summary.highestPercentage}%` : '—'}
                    </td>
                    <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                      {grp.summary.submittedCount > 0 ? `${grp.summary.lowestPercentage}%` : '—'}
                    </td>
                    <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                      {grp.summary.passedCount}
                    </td>
                    <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums font-bold">
                      {grp.summary.submittedCount > 0 ? `${grp.summary.passRate}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalFilteredClasses > 5 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/40 print:hidden">
              <PaginationBar
                currentPage={safeClassPage}
                totalItems={totalFilteredClasses}
                pageSize={classPageSize}
                pageSizeOptions={CLASS_PAGE_SIZE_OPTIONS}
                onPageChange={setClassPage}
                onPageSizeChange={setClassPageSize}
                itemLabel="kelas"
                className="border-0 bg-transparent px-0 py-0 rounded-none"
              />
            </div>
          )}
        </div>
      )}

      {/* Separate Structured Recap Table Per Class (Screen Paginated) */}
      <div className="space-y-5 print:hidden">
        {paginatedClasses.map((group) => {
          const isExpanded = Boolean(expandedClasses[group.className]);
          const visibleAttempts =
            isExpanded || group.attempts.length <= classPreviewRows
              ? group.attempts
              : group.attempts.slice(0, classPreviewRows);
          const hiddenCount = group.attempts.length - visibleAttempts.length;

          return (
            <div
              key={`tbl-${group.className}`}
              className="cv-card bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden"
            >
              <div className="px-4 sm:px-6 py-4 border-b border-slate-200 rounded-t-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-emerald-50/60">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-xs font-extrabold text-emerald-900">
                      Kelas {group.className}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 truncate">
                      {analyticsExam.title}
                    </h3>
                  </div>
                  <div className="text-xs text-slate-600 mt-1.5 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      Peserta: <strong className="text-slate-900">{group.summary.totalParticipants}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Selesai: <strong className="text-slate-900">{group.summary.submittedCount}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Rata-rata:{' '}
                      <strong className="text-sky-700">
                        {group.summary.submittedCount > 0
                          ? `${group.summary.averagePercentage}%`
                          : '—'}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Tertinggi:{' '}
                      <strong className="text-emerald-700">
                        {group.summary.submittedCount > 0
                          ? `${group.summary.highestPercentage}%`
                          : '—'}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Terendah:{' '}
                      <strong className="text-amber-700">
                        {group.summary.submittedCount > 0
                          ? `${group.summary.lowestPercentage}%`
                          : '—'}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Ketuntasan:{' '}
                      <strong className="text-emerald-700">
                        {group.summary.submittedCount > 0 ? `${group.summary.passRate}%` : '—'}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto print:hidden">
                  <button
                    type="button"
                    onClick={() => onCopyRecapTable(group.className)}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportExcelTable(group.className)}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Ekspor {group.className} (.xls)</span>
                  </button>
                </div>
              </div>

              {/* Responsive Screen Table (Mobile Card-List / Tablet Compact Sticky / Desktop Minimalist) */}
              <div className="print:hidden">
                <ResponsiveDataTable<ExamAttempt>
                  embedded
                  data={visibleAttempts}
                  getRowKey={(att) => att.id}
                  ariaLabel={`Tabel Rekap Nilai Kelas ${group.className}`}
                  emptyTitle={`Belum ada peserta di kelas ${group.className}`}
                  emptyDescription={`Belum ada peserta dari kelas ${group.className} yang mengerjakan ujian ini.`}
                  mobilePrimaryTitle={(att) => att.studentName}
                  mobilePrimarySubtitle={(att) => att.studentIdentifier}
                  mobileStatus={(att): TableStatusBadge =>
                    att.status !== 'submitted'
                      ? att.status === 'locked'
                        ? { label: 'Terkunci', tone: 'rose' }
                        : { label: 'Berjalan', tone: 'sky' }
                      : att.passed
                        ? { label: 'LULUS KKM', tone: 'emerald' }
                        : { label: 'BELUM LULUS', tone: 'amber' }
                  }
                  mobileSecondaryFields={[
                    {
                      label: 'Durasi',
                      numeric: true,
                      value: (att) => {
                        const durMin = Math.floor(att.elapsedSeconds / 60);
                        const durSec = String(att.elapsedSeconds % 60).padStart(2, '0');
                        return `${durMin}m ${durSec}d`;
                      },
                    },
                    {
                      label: 'Pelanggaran',
                      numeric: true,
                      value: (att) => (
                        <span
                          className={
                            att.violations.length > 0
                              ? 'text-rose-600 font-semibold'
                              : 'text-emerald-700 font-semibold'
                          }
                        >
                          {att.violations.length}x
                        </span>
                      ),
                    },
                    {
                      label: 'Skor Mentah',
                      numeric: true,
                      value: (att) => `${att.score}/${att.maxScore}`,
                    },
                  ]}
                  mobileMetricLabel="Nilai Akhir"
                  mobileMetricValue={(att) =>
                    att.status === 'submitted' ? `${att.percentage}%` : 'Belum Selesai'
                  }
                  tabletStickyHeader="Nama Siswa"
                  tabletStickyCell={(att) => {
                    const rowNo = group.attempts.indexOf(att) + 1;
                    return (
                      <div className="min-w-[165px] max-w-[215px]">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          <span className="font-mono tabular-nums text-slate-400 mr-1.5">
                            #{rowNo}
                          </span>
                          {att.studentName}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                          {att.studentIdentifier}
                        </p>
                      </div>
                    );
                  }}
                  tabletColumns={[
                    {
                      id: 'status',
                      header: 'Status & KKM',
                      render: (att) => (
                        <PastelStatusPill
                          badge={
                            att.status !== 'submitted'
                              ? att.status === 'locked'
                                ? { label: 'Terkunci', tone: 'rose' }
                                : { label: 'Berjalan', tone: 'sky' }
                              : att.passed
                                ? { label: 'LULUS KKM', tone: 'emerald' }
                                : { label: 'BELUM LULUS', tone: 'amber' }
                          }
                        />
                      ),
                    },
                    {
                      id: 'dur-viol',
                      header: 'Durasi & Pelanggaran',
                      numeric: true,
                      render: (att) => {
                        const durMin = Math.floor(att.elapsedSeconds / 60);
                        const durSec = String(att.elapsedSeconds % 60).padStart(2, '0');
                        return (
                          <span className="text-[11px] text-slate-600 whitespace-nowrap">
                            {durMin}m {durSec}d ·{' '}
                            <span
                              className={
                                att.violations.length > 0
                                  ? 'text-rose-600 font-semibold'
                                  : 'text-emerald-700'
                              }
                            >
                              {att.violations.length}x
                            </span>
                          </span>
                        );
                      },
                    },
                    {
                      id: 'score',
                      header: 'Skor',
                      align: 'right',
                      numeric: true,
                      render: (att) => `${att.score}/${att.maxScore}`,
                    },
                    {
                      id: 'pct',
                      header: 'Nilai',
                      align: 'right',
                      numeric: true,
                      render: (att) =>
                        att.status === 'submitted' ? (
                          <span className="font-semibold text-slate-900">
                            {att.percentage}%
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        ),
                    },
                  ]}
                  desktopColumns={[
                    {
                      id: 'no',
                      header: 'No',
                      numeric: true,
                      widthClass: 'w-[56px]',
                      render: (att) => (
                        <span className="font-semibold text-slate-500">
                          {group.attempts.indexOf(att) + 1}
                        </span>
                      ),
                    },
                    {
                      id: 'student',
                      header: 'Nama & Identitas',
                      render: (att) => (
                        <div>
                          <p className="font-semibold text-slate-900">{att.studentName}</p>
                          <p className="text-xs font-mono tabular-nums text-slate-500">
                            {att.studentIdentifier}
                          </p>
                        </div>
                      ),
                    },
                    {
                      id: 'status',
                      header: 'Status',
                      render: (att) => (
                        <PastelStatusPill
                          badge={
                            att.status === 'submitted'
                              ? { label: 'Selesai', tone: 'emerald' }
                              : att.status === 'locked'
                                ? { label: 'Terkunci', tone: 'rose' }
                                : { label: 'Berjalan', tone: 'sky' }
                          }
                        />
                      ),
                    },
                    {
                      id: 'duration',
                      header: 'Durasi',
                      align: 'right',
                      numeric: true,
                      render: (att) => {
                        const durMin = Math.floor(att.elapsedSeconds / 60);
                        const durSec = String(att.elapsedSeconds % 60).padStart(2, '0');
                        return `${durMin}m ${durSec}d`;
                      },
                    },
                    {
                      id: 'violations',
                      header: 'Pelanggaran',
                      align: 'right',
                      numeric: true,
                      render: (att) => (
                        <span
                          className={
                            att.violations.length > 0
                              ? 'text-rose-600 font-semibold'
                              : 'text-emerald-700 font-semibold'
                          }
                        >
                          {att.violations.length}x
                        </span>
                      ),
                    },
                    {
                      id: 'raw',
                      header: 'Skor',
                      align: 'right',
                      numeric: true,
                      render: (att) => `${att.score}/${att.maxScore}`,
                    },
                    {
                      id: 'pct',
                      header: 'Nilai',
                      align: 'right',
                      numeric: true,
                      render: (att) =>
                        att.status === 'submitted' ? (
                          <span className="font-semibold text-slate-900">
                            {att.percentage}%
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        ),
                    },
                    {
                      id: 'kkm',
                      header: 'Keterangan KKM',
                      render: (att) => (
                        <PastelStatusPill
                          badge={
                            att.status !== 'submitted'
                              ? { label: 'Belum Selesai', tone: 'slate' }
                              : att.passed
                                ? { label: 'LULUS KKM', tone: 'emerald' }
                                : { label: 'BELUM LULUS', tone: 'amber' }
                          }
                        />
                      ),
                    },
                  ]}
                  actions={[
                    {
                      id: 'detail',
                      label: 'Detail Hasil Peserta',
                      tooltip: 'Lihat rincian pengerjaan dan pelanggaran peserta',
                      icon: Eye,
                      onClick: (att) => setSelectedAttemptDetail(att),
                    },
                  ]}
                />
              </div>

              {group.attempts.length > classPreviewRows && (
                <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs print:hidden">
                  <span className="text-slate-500 font-mono tabular-nums">
                    Menampilkan {visibleAttempts.length} dari {group.attempts.length} peserta kelas{' '}
                    {group.className}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleExpandClass(group.className)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-700 whitespace-nowrap shrink-0 self-start sm:self-auto"
                  >
                    {isExpanded
                      ? `Ringkas ke ${classPreviewRows} baris`
                      : `Tampilkan ${hiddenCount} baris lainnya`}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Print-only Complete Per-Class Student Tables (All Filtered Classes, Sharp B&W Borders) */}
      <div className="hidden print-show-table print-expand space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wide text-black">
          B. Daftar Nilai Peserta Per Kelas
        </h3>
        {filteredSortedClasses.map((group) => (
          <div key={`print-cls-${group.className}`} className="space-y-0">
            <div className="border border-b-0 border-slate-400 bg-slate-100 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-black print-avoid-break">
              <span className="font-bold">Kelas {group.className}</span>
              <span className="font-mono tabular-nums text-[10px]">
                Peserta: {group.summary.totalParticipants} · Selesai: {group.summary.submittedCount} · Rata-rata:{' '}
                {group.summary.submittedCount > 0 ? `${group.summary.averagePercentage}%` : '—'} · Ketuntasan:{' '}
                {group.summary.submittedCount > 0 ? `${group.summary.passRate}%` : '—'}
              </span>
            </div>
            <table className="w-full text-left text-[11px] border-collapse border border-slate-400 text-black">
              <thead className="bg-slate-50 text-[10px] uppercase text-black print-static">
                <tr className="print-avoid-break">
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center w-9">No</th>
                  <th className="py-1.5 px-2.5 border border-slate-400 font-bold">Nama Siswa</th>
                  <th className="py-1.5 px-2.5 border border-slate-400 font-bold">NISN / Identitas</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Status</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Durasi</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Pelanggaran</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Skor</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Nilai</th>
                  <th className="py-1.5 px-2 border border-slate-400 font-bold text-center">Keterangan KKM</th>
                </tr>
              </thead>
              <tbody>
                {group.attempts.length === 0 ? (
                  <tr className="print-avoid-break">
                    <td colSpan={9} className="py-4 border border-slate-400 text-center text-slate-600">
                      Belum ada peserta dari kelas {group.className} yang mengerjakan ujian ini.
                    </td>
                  </tr>
                ) : (
                  group.attempts.map((att: ExamAttempt, idx: number) => {
                    const durMin = Math.floor(att.elapsedSeconds / 60);
                    const durSec = String(att.elapsedSeconds % 60).padStart(2, '0');
                    return (
                      <tr key={`print-att-${att.id}`} className="print-avoid-break">
                        <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-1.5 px-2.5 border border-slate-400 font-bold text-black">
                          {att.studentName}
                        </td>
                        <td className="py-1.5 px-2.5 border border-slate-400 font-mono tabular-nums">
                          {att.studentIdentifier}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-400 text-center">
                          {att.status === 'submitted'
                            ? 'Selesai'
                            : att.status === 'locked'
                              ? 'Terkunci'
                              : 'Berjalan'}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                          {durMin}m {durSec}d
                        </td>
                        <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                          {att.violations.length}x
                        </td>
                        <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums">
                          {att.score}/{att.maxScore}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-400 text-center font-mono tabular-nums font-bold">
                          {att.status === 'submitted' ? `${att.percentage}%` : '—'}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-400 text-center font-bold">
                          {att.status === 'submitted'
                            ? att.passed
                              ? 'LULUS KKM'
                              : 'BELUM LULUS'
                            : 'Belum Selesai'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      {totalClassPages > 1 && (
        <div className="print:hidden">
          <PaginationBar
            currentPage={safeClassPage}
            totalItems={totalFilteredClasses}
            pageSize={classPageSize}
            pageSizeOptions={CLASS_PAGE_SIZE_OPTIONS}
            onPageChange={setClassPage}
            onPageSizeChange={setClassPageSize}
            itemLabel="kelas"
          />
        </div>
      )}

      <AnimatedModal
        open={Boolean(selectedAttemptDetail)}
        onClose={() => setSelectedAttemptDetail(null)}
        maxWidthClass="max-w-lg"
        ariaLabel="Detail Hasil Peserta"
      >
        {selectedAttemptDetail && (
          <div className="flex flex-col max-h-[88dvh]">
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Detail Hasil Peserta
                </p>
                <h3 className="text-base font-bold text-slate-900 truncate mt-0.5">
                  {selectedAttemptDetail.studentName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {selectedAttemptDetail.studentIdentifier} · Kelas {selectedAttemptDetail.studentClass}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAttemptDetail(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
                aria-label="Tutup modal detail peserta"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">Paket Ujian</p>
                  <p className="font-semibold text-slate-800 truncate">{analyticsExam.title}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <PastelStatusPill
                    badge={
                      selectedAttemptDetail.status === 'submitted'
                        ? { label: 'Selesai', tone: 'emerald' }
                        : selectedAttemptDetail.status === 'locked'
                          ? { label: 'Terkunci', tone: 'rose' }
                          : { label: 'Berjalan', tone: 'sky' }
                    }
                  />
                  <PastelStatusPill
                    badge={
                      selectedAttemptDetail.status !== 'submitted'
                        ? { label: 'Belum Selesai', tone: 'slate' }
                        : selectedAttemptDetail.passed
                          ? { label: 'LULUS KKM', tone: 'emerald' }
                          : { label: 'BELUM LULUS', tone: 'amber' }
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Nilai Akhir
                  </p>
                  <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {selectedAttemptDetail.status === 'submitted'
                      ? `${selectedAttemptDetail.percentage}%`
                      : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Skor Mentah
                  </p>
                  <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {selectedAttemptDetail.score}/{selectedAttemptDetail.maxScore}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Durasi
                  </p>
                  <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {Math.floor(selectedAttemptDetail.elapsedSeconds / 60)}m{' '}
                    {String(selectedAttemptDetail.elapsedSeconds % 60).padStart(2, '0')}d
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Pelanggaran
                  </p>
                  <p
                    className={`text-lg font-bold tabular-nums mt-0.5 ${
                      selectedAttemptDetail.violations.length > 0
                        ? 'text-rose-600'
                        : 'text-emerald-700'
                    }`}
                  >
                    {selectedAttemptDetail.violations.length}x
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">KKM Ujian</span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {analyticsExam.passingScore}%
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Soal Terjawab</span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {Object.keys(selectedAttemptDetail.answers || {}).length} butir
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Waktu Mulai</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {new Date(selectedAttemptDetail.startedAt).toLocaleString('id-ID')}
                  </span>
                </div>
                {selectedAttemptDetail.submittedAt && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Waktu Selesai</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {new Date(selectedAttemptDetail.submittedAt).toLocaleString('id-ID')}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Catatan Pelanggaran ({selectedAttemptDetail.violations.length})
                </h4>
                {selectedAttemptDetail.violations.length === 0 ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-800">
                    Tidak ada pelanggaran tercatat selama sesi ujian.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {selectedAttemptDetail.violations.map((v, idx) => (
                      <div
                        key={v.id || `viol-${idx}`}
                        className="rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold text-rose-800">
                          <span>{v.type.replace(/_/g, ' ').toUpperCase()}</span>
                          <span className="font-mono tabular-nums text-[11px] text-rose-600">
                            {new Date(v.timestamp).toLocaleTimeString('id-ID')}
                          </span>
                        </div>
                        <p className="text-rose-700 mt-0.5">{v.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedAttemptDetail(null)}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
});

export default TeacherScoreRecapPage;
