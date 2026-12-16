import React, { memo, useEffect, useMemo, useState } from 'react';
import { Eye, Search, X } from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { AuditLogEntry } from '../../types';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PaginationBar } from '../ui/PaginationBar';
import {
  PastelStatusPill,
  ResponsiveDataTable,
  TableStatusBadge,
} from '../ui/ResponsiveDataTable';

interface AdminAuditPanelProps {
  auditLogs: AuditLogEntry[];
}

function getAuditSeverityBadge(severity: AuditLogEntry['severity']): TableStatusBadge {
  if (severity === 'critical') return { label: 'Kritis', tone: 'rose' };
  if (severity === 'warning') return { label: 'Peringatan', tone: 'amber' };
  return { label: 'Info', tone: 'sky' };
}

export const AdminAuditPanel = memo(function AdminAuditPanel({
  auditLogs,
}: AdminAuditPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 220);
  const [severityFilter, setSeverityFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, severityFilter, pageSize]);

  const filteredLogs = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (severityFilter !== 'all' && log.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.target.toLowerCase().includes(q) ||
        log.actorRole.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, debouncedSearch, severityFilter]);

  const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredLogs.length / pageSize)));

  const paginatedLogs = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, safePage, pageSize]);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 rounded-t-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">Log Audit &amp; Integritas Platform</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Rekaman kronologis seluruh peristiwa sistem, perubahan kebijakan, dan penguncian sesi
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md self-start sm:self-auto tabular-nums">
            {filteredLogs.length} rekaman
          </span>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'info', label: 'Info' },
                { id: 'warning', label: 'Peringatan' },
                { id: 'critical', label: 'Kritis' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSeverityFilter(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  severityFilter === item.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari aktor, aksi, atau detail..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:border-indigo-600 outline-none"
            />
          </div>
        </div>

          <ResponsiveDataTable<AuditLogEntry>
            embedded
            data={paginatedLogs}
            getRowKey={(log) => log.id}
            ariaLabel="Tabel Log Audit Platform"
            emptyTitle="Tidak ada log audit ditemukan"
            emptyDescription="Tidak ada rekaman audit yang cocok dengan filter tingkat peristiwa atau kata kunci pencarian."
            mobilePrimaryTitle={(log) => log.action}
            mobilePrimarySubtitle={(log) =>
              `${log.actorName} (${log.actorRole.toUpperCase()})`
            }
            mobileStatus={(log) => getAuditSeverityBadge(log.severity)}
            mobileSecondaryFields={[
              {
                label: 'Aktor',
                value: (log) => `${log.actorName} · ${log.actorRole.toUpperCase()}`,
              },
              {
                label: 'Target',
                value: (log) => log.target,
              },
            ]}
            mobileMetricLabel="Waktu Peristiwa"
            mobileMetricValue={(log) =>
              new Date(log.timestamp).toLocaleString('id-ID', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })
            }
            tabletStickyHeader="Aksi & Waktu"
            tabletStickyCell={(log) => (
              <div className="min-w-[165px] max-w-[210px]">
                <p className="text-xs font-mono font-semibold text-slate-900 truncate">
                  {log.action}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                  {new Date(log.timestamp).toLocaleString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            )}
            tabletColumns={[
              {
                id: 'severity',
                header: 'Tingkat',
                render: (log) => (
                  <PastelStatusPill badge={getAuditSeverityBadge(log.severity)} />
                ),
              },
              {
                id: 'actor',
                header: 'Aktor',
                minWidthClass: 'min-w-[150px]',
                render: (log) => (
                  <div className="max-w-[180px]">
                    <p className="font-semibold text-slate-800 truncate">{log.actorName}</p>
                    <p className="text-[11px] font-mono uppercase text-slate-400">
                      {log.actorRole}
                    </p>
                  </div>
                ),
              },
              {
                id: 'target',
                header: 'Detail Target',
                minWidthClass: 'min-w-[220px]',
                render: (log) => (
                  <p className="text-slate-600 truncate max-w-[260px]">{log.target}</p>
                ),
              },
            ]}
            desktopColumns={[
              {
                id: 'time',
                header: 'Waktu',
                numeric: true,
                render: (log) => (
                  <span className="text-slate-500 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString('id-ID')}
                  </span>
                ),
              },
              {
                id: 'actor',
                header: 'Aktor',
                render: (log) => (
                  <div>
                    <span className="font-semibold text-slate-900">{log.actorName}</span>{' '}
                    <span className="uppercase text-[11px] font-mono text-slate-400">
                      ({log.actorRole})
                    </span>
                  </div>
                ),
              },
              {
                id: 'severity',
                header: 'Tingkat',
                render: (log) => (
                  <PastelStatusPill badge={getAuditSeverityBadge(log.severity)} />
                ),
              },
              {
                id: 'action',
                header: 'Aksi',
                render: (log) => (
                  <span className="font-mono text-xs font-semibold text-slate-800">
                    {log.action}
                  </span>
                ),
              },
              {
                id: 'target',
                header: 'Detail Target',
                widthClass: 'max-w-[320px]',
                render: (log) => (
                  <span className="text-slate-600 truncate block max-w-[300px]">
                    {log.target}
                  </span>
                ),
              },
            ]}
            actions={[
              {
                id: 'detail',
                label: 'Detail Log',
                tooltip: 'Lihat detail lengkap log audit',
                icon: Eye,
                onClick: (log) => setSelectedLog(log),
              },
            ]}
          />
      </div>

      <PaginationBar
        currentPage={currentPage}
        totalItems={filteredLogs.length}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        itemLabel="log audit"
      />

      <AnimatedModal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        maxWidthClass="max-w-md"
        ariaLabel="Detail Log Audit"
      >
        {selectedLog && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 text-sm truncate">
                  {selectedLog.action}
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                  {new Date(selectedLog.timestamp).toLocaleString('id-ID')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                aria-label="Tutup modal detail log"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">Tingkat Peristiwa</span>
                <PastelStatusPill badge={getAuditSeverityBadge(selectedLog.severity)} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">Aktor</span>
                <span className="font-semibold text-slate-900">
                  {selectedLog.actorName} ({selectedLog.actorRole.toUpperCase()})
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Detail Target
                </p>
                <p className="text-slate-700 leading-relaxed break-words">
                  {selectedLog.target}
                </p>
              </div>
            </div>
          </>
        )}
      </AnimatedModal>
    </div>
  );
});

export default AdminAuditPanel;
