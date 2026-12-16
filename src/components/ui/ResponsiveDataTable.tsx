import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  ChevronDown,
  Eye,
  Plus,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { TextTooltip } from './TextTooltip';

export type PastelStatusTone = 'emerald' | 'sky' | 'amber' | 'rose' | 'slate';

export interface TableStatusBadge {
  label: string;
  tone: PastelStatusTone;
}

export interface TableRowAction<T> {
  id: string;
  label: string | ((row: T) => string);
  tooltip?: string | ((row: T) => string);
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'primary' | 'danger' | ((row: T) => 'default' | 'primary' | 'danger');
  hidden?: (row: T) => boolean;
  disabled?: (row: T) => boolean;
  onClick: (row: T) => void;
}

export interface DesktopTableColumn<T> {
  id: string;
  header: React.ReactNode;
  align?: 'left' | 'center' | 'right';
  numeric?: boolean;
  widthClass?: string;
  render: (row: T) => React.ReactNode;
}

export interface TabletTableColumn<T> {
  id: string;
  header: React.ReactNode;
  align?: 'left' | 'center' | 'right';
  numeric?: boolean;
  minWidthClass?: string;
  render: (row: T) => React.ReactNode;
}

export interface MobileSecondaryField<T> {
  label: string;
  value: (row: T) => React.ReactNode;
  numeric?: boolean;
}

export interface ResponsiveDataTableProps<T> {
  data: T[];
  getRowKey: (row: T) => string;
  emptyTitle?: string;
  emptyDescription?: string;
  /* Mobile (< 640px) Stacked Card-List configuration */
  mobilePrimaryTitle: (row: T) => React.ReactNode;
  mobilePrimarySubtitle?: (row: T) => React.ReactNode;
  mobileStatus: (row: T) => TableStatusBadge;
  mobileSecondaryFields: MobileSecondaryField<T>[];
  mobileMetricLabel: string;
  mobileMetricValue: (row: T) => React.ReactNode;
  /* Tablet (640px - 1024px) Compact Table + Sticky First Column configuration */
  tabletStickyHeader: React.ReactNode;
  tabletStickyCell: (row: T) => React.ReactNode;
  tabletColumns: TabletTableColumn<T>[];
  /* Desktop (> 1024px) Full Minimalist Table configuration */
  desktopColumns: DesktopTableColumn<T>[];
  desktopMaxHeightClass?: string;
  /* Shared Row Actions */
  actions?: TableRowAction<T>[];
  /* Optional header bar above table & wrapper class */
  ariaLabel?: string;
  embedded?: boolean;
  className?: string;
}

const PASTEL_STATUS_CLASSES: Record<PastelStatusTone, string> = {
  emerald: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
  sky: 'bg-sky-50 text-sky-700 border border-sky-200/80',
  amber: 'bg-amber-50 text-amber-800 border border-amber-200/80',
  rose: 'bg-rose-50 text-rose-700 border border-rose-200/80',
  slate: 'bg-slate-100 text-slate-600 border border-slate-200/80',
};

export function PastelStatusPill({ badge }: { badge: TableStatusBadge }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${PASTEL_STATUS_CLASSES[badge.tone]}`}
    >
      {badge.label}
    </span>
  );
}

export function ResponsiveDataTable<T>({
  data,
  getRowKey,
  emptyTitle = 'Belum ada data untuk ditampilkan',
  emptyDescription = 'Data akan muncul secara otomatis setelah tersedia.',
  mobilePrimaryTitle,
  mobilePrimarySubtitle,
  mobileStatus,
  mobileSecondaryFields,
  mobileMetricLabel,
  mobileMetricValue,
  tabletStickyHeader,
  tabletStickyCell,
  tabletColumns,
  desktopColumns,
  desktopMaxHeightClass = 'max-h-[620px]',
  actions = [],
  ariaLabel = 'Tabel Data Responsif',
  embedded = false,
  className = '',
}: ResponsiveDataTableProps<T>) {
  const [tabletScrolledX, setTabletScrolledX] = useState(false);
  const [openActionRowKey, setOpenActionRowKey] = useState<string | null>(null);
  const [expandedRowKeys, setExpandedRowKeys] = useState<Record<string, boolean>>({});

  const handleTabletScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const next = e.currentTarget.scrollLeft > 2;
    setTabletScrolledX((prev) => (prev === next ? prev : next));
  }, []);

  const toggleExpandedRow = useCallback((rowKey: string) => {
    setExpandedRowKeys((prev) => ({
      ...prev,
      [rowKey]: !prev[rowKey],
    }));
  }, []);

  useEffect(() => {
    if (!openActionRowKey) return;

    const handlePointerDown = (e: PointerEvent) => {
      const targetEl = e.target instanceof Element ? e.target : null;
      const menuHost = targetEl?.closest('[data-card-action-key]');
      if (!menuHost || menuHost.getAttribute('data-card-action-key') !== openActionRowKey) {
        setOpenActionRowKey(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenActionRowKey(null);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openActionRowKey]);

  const getVisibleActions = useCallback(
    (row: T) => actions.filter((action) => !action.hidden?.(row)),
    [actions],
  );

  const resolveLabel = (action: TableRowAction<T>, row: T) =>
    typeof action.label === 'function' ? action.label(row) : action.label;
  const resolveTooltip = (action: TableRowAction<T>, row: T) =>
    typeof action.tooltip === 'function'
      ? action.tooltip(row)
      : action.tooltip || resolveLabel(action, row);
  const resolveTone = (action: TableRowAction<T>, row: T) =>
    typeof action.tone === 'function' ? action.tone(row) : action.tone ?? 'default';

  if (data.length === 0) {
    return (
      <div
        className={`py-12 px-6 text-center space-y-1.5 ${
          embedded
            ? 'bg-white border-t border-slate-200'
            : 'bg-white rounded-xl border border-dashed border-slate-200'
        } ${className}`}
      >
        <p className="text-sm font-semibold text-slate-700">{emptyTitle}</p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">{emptyDescription}</p>
      </div>
    );
  }

  return (
    <div className={`w-full ${className}`} aria-label={ariaLabel}>
      {/* 1. MOBILE (< 640px): Stacked Card-List + Interactive Dropdowns (Zero horizontal scroll) */}
      <div className={`sm:hidden space-y-2.5 ${embedded ? 'p-3 bg-slate-50/40 border-t border-slate-200' : ''}`}>
        {data.map((row, rowIndex) => {
          const rowKey = getRowKey(row);
          const status = mobileStatus(row);
          const rowActions = getVisibleActions(row);
          const isActionOpen = openActionRowKey === rowKey;
          const isDetailOpen = Boolean(expandedRowKeys[rowKey]);
          const openUpward = data.length > 1 && rowIndex === data.length - 1;

          return (
            <article
              key={`mob-${rowKey}`}
              onClick={() => toggleExpandedRow(rowKey)}
              className={`relative bg-white rounded-xl border p-3.5 transition-colors cursor-pointer select-none ${
                isActionOpen
                  ? 'z-30 border-slate-300 shadow-sm'
                  : isDetailOpen
                    ? 'z-10 border-slate-300/90'
                    : 'z-0 border-slate-200/90 hover:border-slate-300'
              }`}
            >
              {/* Area Utama Kartu (Selalu Terlihat) */}
              <div className="flex items-start justify-between gap-2.5">
                {/* Kiri: Kolom Utama (Tebal) + Sub-teks kecil */}
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="text-sm font-bold text-slate-900 leading-snug line-clamp-2 break-words">
                    {mobilePrimaryTitle(row)}
                  </div>
                  {mobilePrimarySubtitle && (
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {mobilePrimarySubtitle(row)}
                    </div>
                  )}
                </div>

                {/* Kanan: Pill Badge Pastel + Tombol Tambah (Dropdown Aksi) + Tombol Chevron (Dropdown Detail) */}
                <div className="flex items-center gap-1 shrink-0">
                  <PastelStatusPill badge={status} />

                  {rowActions.length > 0 && (
                    <div className="relative" data-card-action-key={rowKey}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenActionRowKey((prev) => (prev === rowKey ? null : rowKey));
                        }}
                        aria-haspopup="menu"
                        aria-expanded={isActionOpen}
                        aria-label="Buka menu tindakan"
                        className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors ${
                          isActionOpen
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Plus
                          className={`w-3.5 h-3.5 transition-transform duration-150 ${
                            isActionOpen ? 'rotate-45' : ''
                          }`}
                        />
                      </button>

                      {/* Dropdown 1 — Floating Menu Aksi Minimalis */}
                      <AnimatePresence>
                        {isActionOpen && (
                          <motion.div
                            role="menu"
                            aria-label="Menu Aksi"
                            initial={{ opacity: 0, scale: 0.96, y: openUpward ? 4 : -4 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.96, y: openUpward ? 4 : -4 }}
                            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                            onClick={(e) => e.stopPropagation()}
                            className={`absolute right-0 z-40 min-w-[192px] max-w-[calc(100vw-3rem)] bg-white rounded-lg border border-slate-200 shadow-lg py-1 cursor-default ${
                              openUpward
                                ? 'bottom-full mb-1.5 origin-bottom-right'
                                : 'top-full mt-1.5 origin-top-right'
                            }`}
                          >
                            {rowActions.map((action) => {
                              const Icon = action.icon;
                              const isDisabled = Boolean(action.disabled?.(row));
                              const label = resolveLabel(action, row);
                              const tone = resolveTone(action, row);
                              return (
                                <button
                                  key={`mob-act-${action.id}`}
                                  type="button"
                                  role="menuitem"
                                  disabled={isDisabled}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenActionRowKey(null);
                                    action.onClick(row);
                                  }}
                                  className={`w-full px-3 py-2 flex items-center gap-2.5 text-left text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                    tone === 'danger'
                                      ? 'text-rose-600 hover:bg-rose-50'
                                      : tone === 'primary'
                                        ? 'text-slate-900 font-semibold hover:bg-slate-50'
                                        : 'text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate">{label}</span>
                                </button>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpandedRow(rowKey);
                    }}
                    aria-expanded={isDetailOpen}
                    aria-label={isDetailOpen ? 'Tutup detail baris' : 'Buka detail baris'}
                    className={`w-8 h-8 inline-flex items-center justify-center rounded-lg transition-colors ${
                      isDetailOpen
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        isDetailOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Dropdown 2 — Accordion Detail Baris */}
              <AnimatePresence initial={false}>
                {isDetailOpen && (
                  <motion.div
                    key={`detail-${rowKey}`}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 select-text">
                      {mobileSecondaryFields.map((field) => (
                        <div
                          key={field.label}
                          className="flex items-start justify-between gap-3 text-xs"
                        >
                          <span className="text-slate-400 font-medium shrink-0">
                            {field.label}
                          </span>
                          <span
                            className={`text-slate-700 font-medium text-right break-words min-w-0 ${
                              field.numeric ? 'font-mono tabular-nums' : ''
                            }`}
                          >
                            {field.value(row)}
                          </span>
                        </div>
                      ))}

                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100/90 text-xs">
                        <span className="text-slate-500 font-semibold shrink-0">
                          {mobileMetricLabel}
                        </span>
                        <span className="text-sm font-bold text-slate-900 font-mono tabular-nums text-right">
                          {mobileMetricValue(row)}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </article>
          );
        })}
      </div>

      {/* 2. TABLET (640px - 1024px): Compact Table + Sticky First Column */}
      <div
        onScroll={handleTabletScroll}
        className={`hidden sm:block lg:hidden bg-white overflow-x-auto overscroll-x-contain ${
          embedded ? 'border-t border-slate-200' : 'rounded-xl border border-slate-200/90'
        }`}
      >
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th
                scope="col"
                className={`sticky left-0 z-20 bg-slate-50 py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap transition-shadow ${
                  tabletScrolledX
                    ? 'shadow-[6px_0_12px_-6px_rgba(15,23,42,0.16)]'
                    : ''
                }`}
              >
                {tabletStickyHeader}
              </th>
              {tabletColumns.map((col) => (
                <th
                  key={`tab-h-${col.id}`}
                  scope="col"
                  className={`py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  } ${col.minWidthClass ?? ''}`}
                >
                  {col.header}
                </th>
              ))}
              {actions.length > 0 && (
                <th
                  scope="col"
                  className="py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                >
                  Aksi
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((row) => {
              const rowActions = getVisibleActions(row);
              return (
                <tr
                  key={`tab-${getRowKey(row)}`}
                  className="group hover:bg-slate-50/90 transition-colors"
                >
                  <td
                    className={`sticky left-0 z-10 bg-white group-hover:bg-slate-50 py-3 px-4 align-middle transition-colors ${
                      tabletScrolledX
                        ? 'shadow-[6px_0_12px_-6px_rgba(15,23,42,0.16)]'
                        : ''
                    }`}
                  >
                    {tabletStickyCell(row)}
                  </td>
                  {tabletColumns.map((col) => (
                    <td
                      key={`tab-c-${col.id}`}
                      className={`py-3 px-4 text-xs text-slate-700 align-middle ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      } ${col.numeric ? 'font-mono tabular-nums' : ''} ${
                        col.minWidthClass ?? ''
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                  {actions.length > 0 && (
                    <td className="py-3 px-4 text-right align-middle whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        {rowActions.map((action) => {
                          const Icon = action.icon;
                          const isDisabled = Boolean(action.disabled?.(row));
                          const label = resolveLabel(action, row);
                          const tooltip = resolveTooltip(action, row);
                          const tone = resolveTone(action, row);
                          return (
                            <button
                              key={`tab-act-${action.id}`}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => action.onClick(row)}
                              title={tooltip}
                              aria-label={label}
                              className={`min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                tone === 'danger'
                                  ? 'text-rose-600 hover:bg-rose-50'
                                  : tone === 'primary'
                                    ? 'text-slate-800 hover:bg-slate-200/70'
                                    : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 3. DESKTOP (> 1024px): Full Minimalist Borderless-Vertical Table + Sticky Header */}
      <div
        className={`hidden lg:block bg-white overflow-y-auto overflow-x-auto ${
          embedded ? 'border-t border-slate-200' : 'rounded-xl border border-slate-200/90'
        } ${desktopMaxHeightClass}`}
      >
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-20 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200">
            <tr>
              {desktopColumns.map((col) => (
                <th
                  key={`dsk-h-${col.id}`}
                  scope="col"
                  className={`py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  } ${col.widthClass ?? ''}`}
                >
                  {col.header}
                </th>
              ))}
              {actions.length > 0 && (
                <th
                  scope="col"
                  className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                >
                  Aksi
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/75">
            {data.map((row) => {
              const rowActions = getVisibleActions(row);
              return (
                <tr
                  key={`dsk-${getRowKey(row)}`}
                  className="hover:bg-slate-50/80 transition-colors"
                >
                  {desktopColumns.map((col) => (
                    <td
                      key={`dsk-c-${col.id}`}
                      className={`py-3.5 px-5 text-[13px] text-slate-700 align-middle ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      } ${col.numeric ? 'font-mono tabular-nums' : ''} ${
                        col.widthClass ?? ''
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                  {actions.length > 0 && (
                    <td className="py-3.5 px-5 text-right align-middle whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        {rowActions.map((action) => {
                          const Icon = action.icon;
                          const isDisabled = Boolean(action.disabled?.(row));
                          const label = resolveLabel(action, row);
                          const tooltip = resolveTooltip(action, row);
                          const tone = resolveTone(action, row);
                          return (
                            <React.Fragment key={`dsk-act-${action.id}`}>
                              <TextTooltip content={tooltip} onlyWhenTruncated={false}>
                                {(triggerProps) => (
                                  <button
                                    type="button"
                                    ref={triggerProps.ref as React.RefObject<HTMLButtonElement>}
                                    onMouseEnter={triggerProps.onMouseEnter}
                                    onMouseLeave={triggerProps.onMouseLeave}
                                    onFocus={triggerProps.onFocus}
                                    onBlur={triggerProps.onBlur}
                                    aria-describedby={triggerProps['aria-describedby']}
                                    disabled={isDisabled}
                                    onClick={() => action.onClick(row)}
                                    aria-label={label}
                                    className={`min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                      tone === 'danger'
                                        ? 'text-rose-600 hover:bg-rose-50'
                                        : tone === 'primary'
                                          ? 'text-slate-800 hover:bg-slate-200/70'
                                          : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                                    }`}
                                  >
                                    <Icon className="w-4 h-4" />
                                  </button>
                                )}
                              </TextTooltip>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

    </div>
  );
}

/* ============================================================================
 * 5-Row CBT Dummy Dataset & Ready-to-Use Demo Component
 * Theme: Monitoring Peserta Ujian CBT & Rekap Nilai Siswa
 * ========================================================================== */

export interface CbtParticipantSampleRow {
  id: string;
  studentName: string;
  nisn: string;
  className: string;
  examTitle: string;
  status: 'Sedang Ujian' | 'Selesai' | 'Terkunci' | 'Online' | 'Belum Masuk';
  statusTone: PastelStatusTone;
  answeredCount: number;
  totalQuestions: number;
  durationMinutes: number;
  violations: number;
  score: number | null;
}

export const CBT_MONITOR_SAMPLE_ROWS: CbtParticipantSampleRow[] = [
  {
    id: 'cbt-01',
    studentName: 'Nadia Putri Maharani',
    nisn: '0074829104',
    className: 'XII IPA 1',
    examTitle: 'UAS Informatika & Arsitektur Web',
    status: 'Selesai',
    statusTone: 'emerald',
    answeredCount: 40,
    totalQuestions: 40,
    durationMinutes: 42,
    violations: 0,
    score: 95,
  },
  {
    id: 'cbt-02',
    studentName: 'Muhammad Rafi Pratama',
    nisn: '0075193820',
    className: 'XII IPA 1',
    examTitle: 'UAS Informatika & Arsitektur Web',
    status: 'Sedang Ujian',
    statusTone: 'sky',
    answeredCount: 28,
    totalQuestions: 40,
    durationMinutes: 31,
    violations: 1,
    score: null,
  },
  {
    id: 'cbt-03',
    studentName: 'Alya Zahra Ramadhani',
    nisn: '0076012845',
    className: 'XII IPA 2',
    examTitle: 'Evaluasi Kalkulus & Aljabar Linear',
    status: 'Terkunci',
    statusTone: 'rose',
    answeredCount: 19,
    totalQuestions: 35,
    durationMinutes: 22,
    violations: 3,
    score: null,
  },
  {
    id: 'cbt-04',
    studentName: 'Dimas Aditya Saputra',
    nisn: '0073948122',
    className: 'XII IPS 1',
    examTitle: 'Penilaian Akhir Bahasa Arab',
    status: 'Online',
    statusTone: 'amber',
    answeredCount: 0,
    totalQuestions: 30,
    durationMinutes: 0,
    violations: 0,
    score: null,
  },
  {
    id: 'cbt-05',
    studentName: 'Siti Nurhaliza Fauziah',
    nisn: '0074281933',
    className: 'XII IPA 2',
    examTitle: 'UAS Informatika & Arsitektur Web',
    status: 'Selesai',
    statusTone: 'emerald',
    answeredCount: 40,
    totalQuestions: 40,
    durationMinutes: 38,
    violations: 0,
    score: 88,
  },
];

export function CbtMonitoringSampleTable({
  rows = CBT_MONITOR_SAMPLE_ROWS,
  onInspect,
  onResetSession,
  onViewCamera,
}: {
  rows?: CbtParticipantSampleRow[];
  onInspect?: (row: CbtParticipantSampleRow) => void;
  onResetSession?: (row: CbtParticipantSampleRow) => void;
  onViewCamera?: (row: CbtParticipantSampleRow) => void;
}) {
  return (
    <ResponsiveDataTable<CbtParticipantSampleRow>
      data={rows}
      getRowKey={(row) => row.id}
      ariaLabel="Tabel Monitoring Peserta Ujian CBT"
      mobilePrimaryTitle={(row) => row.studentName}
      mobilePrimarySubtitle={(row) => `${row.nisn} · ${row.className}`}
      mobileStatus={(row) => ({ label: row.status, tone: row.statusTone })}
      mobileSecondaryFields={[
        { label: 'Paket Ujian', value: (row) => row.examTitle },
        {
          label: 'Progres Soal',
          value: (row) => `${row.answeredCount}/${row.totalQuestions} terjawab`,
          numeric: true,
        },
        {
          label: 'Pelanggaran',
          value: (row) => (
            <span className={row.violations > 0 ? 'text-rose-600 font-semibold' : ''}>
              {row.violations}x
            </span>
          ),
          numeric: true,
        },
      ]}
      mobileMetricLabel="Durasi / Nilai"
      mobileMetricValue={(row) =>
        row.score !== null ? `${row.score}% (${row.durationMinutes}m)` : `${row.durationMinutes}m berjalan`
      }
      tabletStickyHeader="Peserta"
      tabletStickyCell={(row) => (
        <div className="min-w-[160px] max-w-[200px]">
          <p className="text-xs font-semibold text-slate-900 truncate">{row.studentName}</p>
          <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
            {row.nisn} · {row.className}
          </p>
        </div>
      )}
      tabletColumns={[
        {
          id: 'status',
          header: 'Status',
          render: (row) => <PastelStatusPill badge={{ label: row.status, tone: row.statusTone }} />,
        },
        {
          id: 'exam',
          header: 'Ujian & Progres',
          minWidthClass: 'min-w-[200px]',
          render: (row) => (
            <div className="max-w-[220px]">
              <p className="font-medium text-slate-800 truncate">{row.examTitle}</p>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                {row.answeredCount}/{row.totalQuestions} soal · {row.durationMinutes}m
              </p>
            </div>
          ),
        },
        {
          id: 'violations',
          header: 'Pelanggaran',
          align: 'right',
          numeric: true,
          render: (row) => (
            <span className={row.violations > 0 ? 'text-rose-600 font-semibold' : 'text-slate-500'}>
              {row.violations}x
            </span>
          ),
        },
        {
          id: 'score',
          header: 'Nilai',
          align: 'right',
          numeric: true,
          render: (row) =>
            row.score !== null ? (
              <span className="font-semibold text-slate-900">{row.score}%</span>
            ) : (
              <span className="text-slate-400">—</span>
            ),
        },
      ]}
      desktopColumns={[
        {
          id: 'participant',
          header: 'Peserta Ujian',
          render: (row) => (
            <div>
              <p className="font-semibold text-slate-900">{row.studentName}</p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {row.nisn} · {row.className}
              </p>
            </div>
          ),
        },
        {
          id: 'exam',
          header: 'Paket Ujian',
          widthClass: 'max-w-[260px]',
          render: (row) => <span className="truncate block max-w-[250px]">{row.examTitle}</span>,
        },
        {
          id: 'status',
          header: 'Status',
          render: (row) => <PastelStatusPill badge={{ label: row.status, tone: row.statusTone }} />,
        },
        {
          id: 'progress',
          header: 'Progres',
          align: 'right',
          numeric: true,
          render: (row) => `${row.answeredCount}/${row.totalQuestions}`,
        },
        {
          id: 'duration',
          header: 'Durasi',
          align: 'right',
          numeric: true,
          render: (row) => `${row.durationMinutes} mnt`,
        },
        {
          id: 'violations',
          header: 'Pelanggaran',
          align: 'right',
          numeric: true,
          render: (row) => (
            <span className={row.violations > 0 ? 'text-rose-600 font-semibold' : 'text-slate-500'}>
              {row.violations}x
            </span>
          ),
        },
        {
          id: 'score',
          header: 'Nilai',
          align: 'right',
          numeric: true,
          render: (row) =>
            row.score !== null ? (
              <span className="font-semibold text-slate-900">{row.score}%</span>
            ) : (
              <span className="text-slate-400">—</span>
            ),
        },
      ]}
      actions={[
        {
          id: 'inspect',
          label: 'Detail Sesi',
          tooltip: 'Lihat detail sesi peserta',
          icon: Eye,
          onClick: (row) => onInspect?.(row),
        },
        {
          id: 'camera',
          label: 'Kamera Pengawas',
          tooltip: 'Pratinjau kamera pengawas',
          icon: Camera,
          hidden: (row) => row.status !== 'Sedang Ujian',
          onClick: (row) => onViewCamera?.(row),
        },
        {
          id: 'reset',
          label: 'Reset Kunci Ujian',
          tooltip: 'Buka kembali sesi yang terkunci',
          icon: RotateCcw,
          tone: 'danger',
          hidden: (row) => row.status !== 'Terkunci',
          onClick: (row) => onResetSession?.(row),
        },
        {
          id: 'flag',
          label: 'Log Pelanggaran',
          tooltip: 'Periksa catatan pelanggaran',
          icon: ShieldAlert,
          hidden: (row) => row.violations === 0,
          onClick: (row) => onInspect?.(row),
        },
      ]}
    />
  );
}
