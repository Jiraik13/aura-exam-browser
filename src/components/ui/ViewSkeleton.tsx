import React from 'react';

export type ViewSkeletonVariant =
  | 'dashboard'
  | 'table'
  | 'cards'
  | 'traffic'
  | 'user_edit'
  | 'form'
  | 'questions';

interface ViewSkeletonProps {
  fullScreen?: boolean;
  withShell?: boolean;
  role?: 'admin' | 'guru' | 'siswa';
  immediate?: boolean;
  variant?: ViewSkeletonVariant;
  label?: string;
}

const SIDEBAR_COLLAPSE_STORAGE_KEY = 'aura_sidebar_collapsed_v1';

function readInitialSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat data tabel..."
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 grid grid-cols-4 gap-4">
        <div className="h-3.5 rounded skeleton-shimmer" />
        <div className="h-3.5 rounded skeleton-shimmer" />
        <div className="h-3.5 rounded skeleton-shimmer" />
        <div className="h-3.5 rounded skeleton-shimmer" />
      </div>
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="px-5 py-4 grid grid-cols-4 gap-4 items-center">
            <div className="space-y-2">
              <div className="h-3.5 w-3/4 rounded skeleton-shimmer" />
              <div className="h-2.5 w-1/2 rounded skeleton-shimmer" />
            </div>
            <div className="h-3.5 w-2/3 rounded skeleton-shimmer" />
            <div className="h-5 w-20 rounded-md skeleton-shimmer" />
            <div className="h-8 w-24 rounded-lg skeleton-shimmer justify-self-end" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function QuestionBankTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat daftar soal..."
      className="space-y-4"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="h-[42px] w-full max-w-md rounded-lg skeleton-shimmer border border-slate-200/80" />
        <div className="flex items-center gap-2">
          <div className="h-[40px] w-36 rounded-lg skeleton-shimmer border border-slate-200/80" />
          <div className="h-[40px] w-36 rounded-lg skeleton-shimmer border border-slate-200/80" />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[1120px] table-fixed text-left border-collapse">
            <colgroup>
              <col className="w-[52px]" />
              <col className="w-[104px]" />
              <col className="w-[118px]" />
              <col className="w-[108px]" />
              <col className="w-[132px]" />
              <col className="w-[126px]" />
              <col />
              <col className="w-[112px]" />
              <col className="w-[196px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90">
                {Array.from({ length: 9 }).map((_, colIdx) => (
                  <th key={colIdx} className="py-3.5 px-2.5">
                    <div className="h-3 rounded skeleton-shimmer w-4/5" />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }).map((_, rowIdx) => (
                <tr key={rowIdx} className="border-b border-slate-100 last:border-b-0">
                  <td className="py-3.5 pl-4 pr-2.5">
                    <div className="h-3.5 w-5 rounded skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 px-2.5">
                    <div className="h-3.5 w-16 rounded skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 px-2.5">
                    <div className="h-3.5 w-20 rounded skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 px-2.5">
                    <div className="h-3.5 w-16 rounded skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 px-2.5">
                    <div className="h-3.5 w-24 rounded skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 px-2.5">
                    <div className="h-5 w-20 rounded-md skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 px-2.5">
                    <div className="h-3.5 w-11/12 rounded skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 px-2.5">
                    <div className="h-5 w-16 rounded-md skeleton-shimmer" />
                  </td>
                  <td className="py-3.5 pl-2.5 pr-4">
                    <div className="flex items-center justify-end gap-1.5">
                      <div className="h-7 w-14 rounded-lg skeleton-shimmer" />
                      <div className="h-7 w-12 rounded-lg skeleton-shimmer" />
                      <div className="h-7 w-14 rounded-lg skeleton-shimmer" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat daftar paket..."
      className="grid md:grid-cols-2 gap-4"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="h-4 w-24 rounded-md skeleton-shimmer" />
              <div className="h-5 w-3/4 rounded skeleton-shimmer" />
            </div>
            <div className="h-8 w-20 rounded-lg skeleton-shimmer" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="h-9 rounded-lg skeleton-shimmer" />
            <div className="h-9 rounded-lg skeleton-shimmer" />
            <div className="h-9 rounded-lg skeleton-shimmer" />
          </div>
          <div className="h-10 rounded-lg skeleton-shimmer" />
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div aria-busy="true" aria-label="Memuat formulir..." className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
          <div className="w-12 h-12 rounded-xl skeleton-shimmer shrink-0" />
          <div className="space-y-2 flex-1">
            <div className="h-4 w-48 max-w-full rounded skeleton-shimmer" />
            <div className="h-3 w-64 max-w-full rounded skeleton-shimmer" />
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="h-3 w-28 rounded skeleton-shimmer" />
              <div className="h-[42px] w-full rounded-lg skeleton-shimmer" />
            </div>
          ))}
        </div>
        <div className="flex justify-end pt-2">
          <div className="h-10 w-36 rounded-lg skeleton-shimmer" />
        </div>
      </div>
    </div>
  );
}

export function ViewSkeleton({
  fullScreen = true,
  withShell = false,
  role,
  immediate = false,
  variant = 'dashboard',
  label = 'Memuat tampilan...',
}: ViewSkeletonProps) {
  const revealClass = immediate ? '' : 'skeleton-delayed-reveal';
  const useLockedShell = fullScreen && withShell;
  const isCollapsedOnDesktop = useLockedShell ? readInitialSidebarCollapsed() : false;
  const outerClass = fullScreen
    ? 'h-[100dvh] w-full max-w-full min-w-0 overflow-hidden bg-[#F8FAFC] p-4 sm:p-8'
    : 'w-full max-w-full min-w-0 overflow-x-hidden';
  const innerClass = fullScreen
    ? 'max-w-7xl w-full min-w-0 mx-auto space-y-5 sm:space-y-6'
    : 'w-full min-w-0 space-y-5 sm:space-y-6';

  const wrapWithShell = (content: React.ReactNode) => {
    if (!useLockedShell) return content;

    const accentTone = role === 'guru' ? 'bg-emerald-600/80' : 'bg-indigo-600/80';

    return (
      <div
        aria-busy="true"
        aria-label={label}
        className={`${revealClass} h-[100dvh] w-full max-w-full overflow-hidden flex bg-[#F8FAFC]`}
      >
        {/* Desktop Sidebar Skeleton matching AppSidebarLayout width (72px or 256px) */}
        <aside
          aria-hidden="true"
          className={`hidden lg:flex lg:flex-col lg:h-full lg:shrink-0 bg-white border-r border-slate-200 select-none ${
            isCollapsedOnDesktop ? 'lg:w-[72px]' : 'lg:w-64'
          }`}
        >
          <div
            className={`h-16 shrink-0 border-b border-slate-200/80 flex items-center ${
              isCollapsedOnDesktop ? 'justify-center px-2' : 'justify-between px-4'
            }`}
          >
            {!isCollapsedOnDesktop && (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`w-9 h-9 rounded-lg shrink-0 ${accentTone}`} />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-20 rounded skeleton-shimmer" />
                  <div className="h-3 w-16 rounded skeleton-shimmer" />
                </div>
              </div>
            )}
            <div className="w-9 h-9 rounded-lg skeleton-shimmer shrink-0" />
          </div>

          <div className={`flex-1 overflow-hidden py-4 space-y-5 ${isCollapsedOnDesktop ? 'px-2' : 'px-3'}`}>
            {Array.from({ length: 3 }).map((_, groupIdx) => (
              <div key={groupIdx} className="space-y-2">
                {!isCollapsedOnDesktop && <div className="mx-3 h-2.5 w-16 rounded skeleton-shimmer" />}
                <div className="space-y-1.5">
                  {Array.from({ length: groupIdx === 0 ? 3 : 2 }).map((__, itemIdx) => (
                    <div
                      key={itemIdx}
                      className={`h-10 rounded-lg skeleton-shimmer ${
                        isCollapsedOnDesktop ? 'w-11 mx-auto' : 'w-full'
                      }`}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className={`shrink-0 border-t border-slate-200/80 bg-slate-50/70 ${isCollapsedOnDesktop ? 'p-2 flex flex-col items-center gap-1.5' : 'p-3 space-y-2'}`}>
            <div className={`${isCollapsedOnDesktop ? 'w-11 h-11' : 'w-full h-12'} rounded-lg bg-white border border-slate-200/80`} />
            <div className={`${isCollapsedOnDesktop ? 'w-11' : 'w-full'} h-11 rounded-lg bg-white border border-slate-200`} />
          </div>
        </aside>

        {/* Right Column matching AppSidebarLayout Header + <main> */}
        <div className="flex-1 flex flex-col min-w-0 w-full max-w-full h-full overflow-hidden">
          <div className="sticky top-0 z-30 h-16 shrink-0 bg-white/95 border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="lg:hidden w-10 h-10 rounded-lg skeleton-shimmer shrink-0" />
              <div className="space-y-1.5 min-w-0">
                <div className="h-4 w-36 max-w-full rounded skeleton-shimmer" />
                <div className="h-3 w-48 max-w-full rounded skeleton-shimmer hidden sm:block" />
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="h-9 w-24 rounded-lg skeleton-shimmer hidden sm:block" />
              <div className="h-9 w-9 rounded-lg skeleton-shimmer" />
            </div>
          </div>

          <main className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden bg-slate-50 p-4 sm:p-6 lg:p-8">
            <div className="max-w-7xl w-full min-w-0 mx-auto space-y-6">{content}</div>
          </main>
        </div>
      </div>
    );
  };

  if (variant === 'table') {
    const body = (
      <div className={innerClass}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-2 min-w-0">
            <div className="h-6 w-52 max-w-full rounded-md skeleton-shimmer" />
            <div className="h-3.5 w-80 max-w-full rounded skeleton-shimmer" />
          </div>
          <div className="h-10 w-40 rounded-lg skeleton-shimmer shrink-0" />
        </div>
        <div className="flex flex-col sm:flex-row justify-between gap-3">
          <div className="h-[42px] w-full sm:max-w-sm rounded-lg skeleton-shimmer border border-slate-200" />
          <div className="h-[42px] w-full sm:w-52 rounded-lg skeleton-shimmer border border-slate-200" />
        </div>
        <TableSkeleton rows={6} />
      </div>
    );
    return useLockedShell ? (
      wrapWithShell(body)
    ) : (
      <div aria-busy="true" aria-label={label} className={`${revealClass} ${outerClass}`}>
        {body}
      </div>
    );
  }

  if (variant === 'questions') {
    const body = (
      <div className={innerClass}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-2 min-w-0">
            <div className="h-6 w-60 max-w-full rounded-md skeleton-shimmer" />
            <div className="h-3.5 w-80 max-w-full rounded skeleton-shimmer" />
          </div>
          <div className="h-10 w-36 rounded-lg skeleton-shimmer shrink-0" />
        </div>
        <QuestionBankTableSkeleton rows={6} />
      </div>
    );
    return useLockedShell ? (
      wrapWithShell(body)
    ) : (
      <div aria-busy="true" aria-label={label} className={`${revealClass} ${outerClass}`}>
        {body}
      </div>
    );
  }

  if (variant === 'form') {
    const body = (
      <div className={innerClass}>
        <div className="space-y-2 min-w-0">
          <div className="h-6 w-56 max-w-full rounded-md skeleton-shimmer" />
          <div className="h-3.5 w-80 max-w-full rounded skeleton-shimmer" />
        </div>
        <FormSkeleton />
      </div>
    );
    return useLockedShell ? (
      wrapWithShell(body)
    ) : (
      <div aria-busy="true" aria-label={label} className={`${revealClass} ${outerClass}`}>
        {body}
      </div>
    );
  }

  if (variant === 'cards') {
    const body = (
      <div className={innerClass}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="h-6 w-52 max-w-full rounded-md skeleton-shimmer" />
            <div className="h-3.5 w-72 max-w-full rounded skeleton-shimmer" />
          </div>
          <div className="h-10 w-44 rounded-lg skeleton-shimmer shrink-0" />
        </div>
        <div className="flex flex-col sm:flex-row justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="h-[42px] w-full sm:max-w-sm rounded-lg skeleton-shimmer border border-slate-200" />
          <div className="h-[42px] w-full sm:w-52 rounded-lg skeleton-shimmer border border-slate-200" />
        </div>
        <CardGridSkeleton count={4} />
      </div>
    );
    return useLockedShell ? (
      wrapWithShell(body)
    ) : (
      <div aria-busy="true" aria-label={label} className={`${revealClass} ${outerClass}`}>
        {body}
      </div>
    );
  }

  if (variant === 'traffic') {
    const body = (
      <div className={innerClass}>
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-2.5">
          <div className="h-5 w-40 rounded-md skeleton-shimmer" />
          <div className="h-7 w-64 max-w-full rounded-md skeleton-shimmer" />
          <div className="h-3.5 w-96 max-w-full rounded skeleton-shimmer" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-[120px] rounded-xl bg-white border border-slate-200 p-5 flex flex-col justify-between"
            >
              <div className="h-3.5 w-24 rounded skeleton-shimmer" />
              <div className="h-7 w-16 rounded skeleton-shimmer" />
              <div className="h-3 w-32 rounded skeleton-shimmer" />
            </div>
          ))}
        </div>
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="h-60 rounded-xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="h-4 w-40 rounded skeleton-shimmer" />
            <div className="h-44 rounded-lg skeleton-shimmer" />
          </div>
          <div className="h-60 rounded-xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="h-4 w-40 rounded skeleton-shimmer" />
            <div className="h-44 rounded-lg skeleton-shimmer" />
          </div>
        </div>
      </div>
    );
    return useLockedShell ? (
      wrapWithShell(body)
    ) : (
      <div aria-busy="true" aria-label={label} className={`${revealClass} ${outerClass}`}>
        {body}
      </div>
    );
  }

  if (variant === 'user_edit') {
    const body = (
      <div className={innerClass}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-2 min-w-0">
            <div className="h-7 w-72 max-w-full rounded-md skeleton-shimmer" />
            <div className="h-3.5 w-96 max-w-full rounded skeleton-shimmer" />
          </div>
          <div className="h-10 w-32 rounded-lg skeleton-shimmer shrink-0" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 xl:col-span-4 min-w-0 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="h-[42px] rounded-lg skeleton-shimmer" />
              <div className="h-10 rounded-lg skeleton-shimmer" />
            </div>
            <div className="divide-y divide-slate-100">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="px-4 py-3.5 min-h-[68px] flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg skeleton-shimmer shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="h-3.5 w-2/3 rounded skeleton-shimmer" />
                    <div className="h-3 w-4/5 rounded skeleton-shimmer" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="lg:col-span-7 xl:col-span-8 min-w-0 space-y-5">
            <div className="h-72 rounded-xl bg-white border border-slate-200 p-6 space-y-4">
              <div className="h-5 w-44 rounded skeleton-shimmer" />
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="h-[42px] rounded-lg skeleton-shimmer" />
                <div className="h-[42px] rounded-lg skeleton-shimmer" />
                <div className="h-[42px] rounded-lg skeleton-shimmer" />
                <div className="h-[42px] rounded-lg skeleton-shimmer" />
              </div>
            </div>
            <div className="h-48 rounded-xl bg-white border border-slate-200 p-6 space-y-3">
              <div className="h-5 w-40 rounded skeleton-shimmer" />
              <div className="h-[42px] rounded-lg skeleton-shimmer" />
            </div>
          </div>
        </div>
      </div>
    );
    return useLockedShell ? (
      wrapWithShell(body)
    ) : (
      <div aria-busy="true" aria-label={label} className={`${revealClass} ${outerClass}`}>
        {body}
      </div>
    );
  }

  const dashboardBody = (
    <div className={innerClass}>
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="h-5 w-36 rounded-md skeleton-shimmer" />
          <div className="h-3.5 w-32 rounded skeleton-shimmer" />
        </div>
        <div className="h-7 w-64 max-w-full rounded-md skeleton-shimmer" />
        <div className="h-4 w-96 max-w-full rounded skeleton-shimmer" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="h-[120px] min-w-0 rounded-xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-28 rounded skeleton-shimmer" />
              <div className="w-8 h-8 rounded-lg skeleton-shimmer" />
            </div>
            <div className="h-7 w-16 rounded skeleton-shimmer" />
            <div className="h-3 w-36 max-w-full rounded skeleton-shimmer" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 min-w-0 h-72 rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="h-4 w-48 rounded skeleton-shimmer" />
          <div className="h-52 rounded-lg skeleton-shimmer" />
        </div>
        <div className="lg:col-span-5 min-w-0 h-72 rounded-xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="h-4 w-40 rounded skeleton-shimmer" />
          <div className="h-52 rounded-lg skeleton-shimmer" />
        </div>
      </div>
      <TableSkeleton rows={4} />
    </div>
  );

  return useLockedShell ? (
    wrapWithShell(dashboardBody)
  ) : (
    <div aria-busy="true" aria-label={label} className={`${revealClass} ${outerClass}`}>
      {dashboardBody}
    </div>
  );
}

