import React from 'react';

interface LoginSkeletonProps {
  label?: string;
}

/**
 * Pixel-matched skeleton screen for LoginView (split-screen on desktop >=1024px,
 * single-column card on tablet/mobile) with zero layout shift on reveal.
 */
export function LoginSkeleton({
  label = 'Memuat halaman masuk...',
}: LoginSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden w-full max-w-full min-w-0 bg-[#F8FAFC] flex flex-col sm:items-center sm:px-6 sm:py-8 lg:p-0 lg:block overflow-x-clip"
    >
      <span className="sr-only">{label}</span>

      {/* Responsive Container matching LoginView 1:1 */}
      <div className="w-full max-w-full min-w-0 flex-1 flex flex-col sm:flex-none sm:my-auto sm:max-w-[460px] sm:rounded-2xl sm:bg-white sm:border sm:border-slate-200/90 sm:shadow-md sm:shadow-slate-900/5 sm:overflow-hidden lg:my-0 lg:max-w-none lg:h-full lg:min-h-0 lg:rounded-none lg:border-0 lg:shadow-none lg:overflow-visible lg:grid lg:grid-cols-[minmax(0,52%)_minmax(0,48%)] lg:grid-rows-[minmax(0,1fr)]">
        {/* Left / Top Brand & Information Panel Skeleton */}
        <section
          aria-hidden="true"
          className="relative w-full max-w-full min-w-0 h-[168px] shrink-0 overflow-hidden rounded-b-2xl bg-emerald-950 text-white sm:h-[184px] sm:rounded-none lg:sticky lg:top-0 lg:h-[100dvh] lg:min-h-0"
        >
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-emerald-950/60 to-slate-950/70 lg:bg-gradient-to-tr lg:from-slate-950/92 lg:via-emerald-950/65 lg:to-emerald-900/35" />

          <div className="relative z-10 h-full w-full min-w-0 px-5 pt-5 pb-8 sm:p-6 lg:p-12 flex flex-col justify-between">
            {/* Institution Identity Placeholder */}
            <div className="flex items-center gap-3">
              <div className="p-1.5 rounded-xl bg-white/15 shrink-0">
                <div className="w-8 h-8 sm:w-9 sm:h-9 lg:w-11 lg:h-11 rounded-lg skeleton-shimmer-dark" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <div className="h-2.5 w-32 max-w-full rounded skeleton-shimmer-dark" />
                <div className="h-4 sm:h-5 w-40 max-w-full rounded skeleton-shimmer-dark" />
                <div className="lg:hidden h-3 w-48 max-w-full rounded skeleton-shimmer-dark" />
              </div>
            </div>

            {/* Desktop Application Overview & 3-Column Highlights Placeholder */}
            <div className="hidden lg:block w-full max-w-lg min-w-0 space-y-6">
              <div className="space-y-3 min-w-0">
                <div className="h-3 w-52 rounded skeleton-shimmer-dark" />
                <div className="space-y-2">
                  <div className="h-9 xl:h-10 w-11/12 rounded-lg skeleton-shimmer-dark" />
                  <div className="h-9 xl:h-10 w-3/4 rounded-lg skeleton-shimmer-dark" />
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="h-3.5 w-full rounded skeleton-shimmer-dark" />
                  <div className="h-3.5 w-5/6 rounded skeleton-shimmer-dark" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-5 border-t border-white/15 min-w-0">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="space-y-2 min-w-0">
                    <div className="h-3.5 w-24 max-w-full rounded skeleton-shimmer-dark" />
                    <div className="h-2.5 w-full rounded skeleton-shimmer-dark" />
                    <div className="h-2.5 w-4/5 rounded skeleton-shimmer-dark" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Right / Bottom Form Card Skeleton */}
        <main
          aria-hidden="true"
          className="relative z-10 min-w-0 max-w-full mx-3.5 -mt-6 mb-6 bg-white rounded-2xl border border-slate-200/90 shadow-lg shadow-slate-900/5 p-5 pb-6 overflow-x-clip sm:mx-0 sm:mt-0 sm:mb-0 sm:rounded-none sm:border-0 sm:shadow-none sm:p-7 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overflow-x-hidden lg:overscroll-y-contain lg:bg-[#F8FAFC] lg:flex lg:flex-col lg:p-10"
        >
          <div className="relative w-full min-w-0 overflow-x-clip lg:shrink-0 lg:my-auto lg:max-w-[420px] lg:mx-auto lg:bg-white lg:rounded-2xl lg:border lg:border-slate-200/90 lg:shadow-sm lg:p-8">
            {/* Form Identity & Title Placeholder */}
            <div className="mb-5 flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl border border-emerald-200/70 skeleton-shimmer-emerald shrink-0" />
              <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                <div className="h-5 sm:h-6 w-48 max-w-full rounded-lg skeleton-shimmer" />
                <div className="h-3.5 w-64 max-w-full rounded skeleton-shimmer" />
              </div>
            </div>

            {/* Form Fields Placeholder */}
            <div className="space-y-4">
              {/* Email / Username Field */}
              <div>
                <div className="h-3.5 w-32 rounded skeleton-shimmer mb-2" />
                <div className="h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 flex items-center gap-2.5">
                  <div className="w-4 h-4 rounded skeleton-shimmer shrink-0" />
                  <div className="h-3.5 w-44 max-w-full rounded skeleton-shimmer" />
                </div>
              </div>

              {/* Password Field */}
              <div>
                <div className="h-3.5 w-20 rounded skeleton-shimmer mb-2" />
                <div className="h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-4 h-4 rounded skeleton-shimmer shrink-0" />
                    <div className="h-3.5 w-32 max-w-full rounded skeleton-shimmer" />
                  </div>
                  <div className="w-5 h-5 rounded-md skeleton-shimmer shrink-0" />
                </div>
              </div>

              {/* Remember Me & Forgot Password Row */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-h-[44px] flex items-center gap-2">
                  <div className="w-4 h-4 rounded skeleton-shimmer shrink-0" />
                  <div className="h-3.5 w-16 rounded skeleton-shimmer" />
                </div>
                <div className="min-h-[44px] flex items-center">
                  <div className="h-3.5 w-28 rounded skeleton-shimmer" />
                </div>
              </div>

              {/* Primary Login CTA Placeholder */}
              <div className="h-[46px] w-full rounded-xl border border-emerald-600/20 skeleton-shimmer-emerald flex items-center justify-center">
                <div className="h-3.5 w-20 rounded bg-emerald-700/20" />
              </div>
            </div>

            {/* Additional Info / Footer Placeholder */}
            <div className="mt-5 pt-4 border-t border-slate-200/80 flex items-center justify-between gap-2">
              <div className="h-3 w-36 max-w-full rounded skeleton-shimmer" />
              <div className="h-3 w-24 max-w-full rounded skeleton-shimmer shrink-0" />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
