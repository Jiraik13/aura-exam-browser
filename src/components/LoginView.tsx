import React, { memo, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  X,
} from "lucide-react";
import loginHeroImg from "../assets/images/Ujian_Online.png";
import schoolBgWebp from "../assets/school-bg.webp";
import { DatabaseStatus } from "../store/useExamStore";
import { GlobalSecurityConfig, UserAccount, UserRole } from "../types";
import { KemenagLogo } from "./KemenagLogo";
import { AnimatedModal } from "./ui/AnimatedModal";

interface LoginViewProps {
  users: UserAccount[];
  activeExamsCount?: number;
  globalConfig: GlobalSecurityConfig;
  dbStatus?: DatabaseStatus;
  onLoginWithCredentials: (
    email: string,
    password: string,
  ) => Promise<{ ok: true; user: UserAccount } | { ok: false; error: string }>;
  onLoginAsUser: (
    userId: string,
  ) => { ok: true } | { ok: false; error: string };
}

interface FieldErrors {
  identifier?: string;
  password?: string;
}

const REMEMBER_LOGIN_STORAGE_KEY = "aura_remembered_login_v1";
const GENERIC_AUTH_ERROR =
  "Email atau kata sandi salah. Silakan periksa kembali dan coba lagi.";
{*/
const DEMO_ROLES: {
  role: UserRole;
  shortTitle: string;
  subtitle: string;
  accent: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    role: "admin",
    shortTitle: "Admin",
    subtitle: "Kelola user & sistem",
    accent: "border-slate-300 bg-slate-900 text-white hover:bg-slate-800",
    icon: UserCog,
  },
  {
    role: "guru",
    shortTitle: "Guru",
    subtitle: "Bank soal & nilai",
    accent:
      "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100",
    icon: BookOpen,
  },
  {
    role: "siswa",
    shortTitle: "Siswa",
    subtitle: "Ruang ujian CBT",
    accent: "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100",
    icon: GraduationCap,
  },
];

export const LoginView = memo(function LoginView({
  users,
  activeExamsCount = 0,
  globalConfig,
  dbStatus,
  onLoginWithCredentials,
  onLoginAsUser,
}: LoginViewProps) {
  const isMysqlMode = dbStatus?.mode === "mysql";
  const isCheckingDb = dbStatus?.mode === "checking";
  const isLocalDemoMode = dbStatus?.mode === "local" || !dbStatus;

  const [identifier, setIdentifier] = useState(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_LOGIN_STORAGE_KEY);
      if (saved) return saved;
    } catch {
      // ignore storage failure
    }
    return isLocalDemoMode ? "siswa@auraexam.sch.id" : "";
  });
  const [password, setPassword] = useState(() =>
    isLocalDemoMode ? "password123" : "",
  );
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBER_LOGIN_STORAGE_KEY));
    } catch {
      return false;
    }
  }); */}
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);

  const identifierInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const hasTouchedFieldsRef = useRef(false);
  const hasInitializedDemoDefaultsRef = useRef(isLocalDemoMode);

  useEffect(() => {
    if (authError && errorBannerRef.current) {
      errorBannerRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [authError]);

  useEffect(() => {
    if (
      isLocalDemoMode &&
      !hasInitializedDemoDefaultsRef.current &&
      !hasTouchedFieldsRef.current
    ) {
      hasInitializedDemoDefaultsRef.current = true;
      setIdentifier((prev) => {
        if (prev) return prev;
        try {
          const saved = window.localStorage.getItem(REMEMBER_LOGIN_STORAGE_KEY);
          if (saved) return saved;
        } catch {
          // ignore
        }
        return "siswa@auraexam.sch.id";
      });
      setPassword((prev) => (prev ? prev : "password123"));
    } else if (isMysqlMode) {
      setIdentifier((prev) => {
        try {
          if (window.localStorage.getItem(REMEMBER_LOGIN_STORAGE_KEY))
            return prev;
        } catch {
          // ignore
        }
        return prev === "siswa@auraexam.sch.id" && !hasTouchedFieldsRef.current
          ? ""
          : prev;
      });
      setPassword((prev) =>
        prev === "password123" && !hasTouchedFieldsRef.current ? "" : prev,
      );
    }
  }, [isLocalDemoMode, isMysqlMode]);

  const authenticate = async (rawIdentifier: string, rawPassword: string) => {
    const trimmedIdentifier = rawIdentifier.trim();
    const nextFieldErrors: FieldErrors = {};

    if (!trimmedIdentifier) {
      nextFieldErrors.identifier = "Email atau username wajib diisi.";
    } else if (
      trimmedIdentifier.includes("@") &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedIdentifier)
    ) {
      nextFieldErrors.identifier =
        "Format email belum valid. Contoh: nama@auraexam.sch.id.";
    }

    if (!rawPassword) {
      nextFieldErrors.password = "Kata sandi wajib diisi.";
    }

    if (nextFieldErrors.identifier || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      setAuthError(null);
      if (nextFieldErrors.identifier) {
        identifierInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setAuthError(null);
    setIsSubmitting(true);

    try {
      const res = await onLoginWithCredentials(trimmedIdentifier, rawPassword);
      if ("error" in res) {
        setAuthError(res.error || GENERIC_AUTH_ERROR);
      } else {
        try {
          if (rememberMe) {
            window.localStorage.setItem(
              REMEMBER_LOGIN_STORAGE_KEY,
              trimmedIdentifier,
            );
          } else {
            window.localStorage.removeItem(REMEMBER_LOGIN_STORAGE_KEY);
          }
        } catch {
          // ignore storage failure
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    await authenticate(identifier, password);
  };

  const handleQuickLogin = (role: UserRole) => {
    if (isSubmitting) return;
    setFieldErrors({});
    setAuthError(null);
    const demoUser = users.find((u) => u.role === role && u.active);
    if (!demoUser) {
      setAuthError("Akun demo untuk peran ini tidak tersedia saat ini.");
      return;
    }
    const res = onLoginAsUser(demoUser.id);
    if ("error" in res) {
      setAuthError(res.error);
    }
  };

  const handleSimulateAuthScenario = async (
    scenario: "unknown_email" | "wrong_password",
  ) => {
    if (isSubmitting) return;
    const simIdentifier =
      scenario === "unknown_email"
        ? "tidak.terdaftar@auraexam.sch.id"
        : "siswa@auraexam.sch.id";
    const simPassword =
      scenario === "unknown_email" ? "password123" : "sandi-keliru-999";

    setIdentifier(simIdentifier);
    setPassword(simPassword);
    await authenticate(simIdentifier, simPassword);
  };

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden w-full max-w-full min-w-0 bg-[#F8FAFC] flex flex-col sm:items-center sm:px-6 sm:py-8 lg:p-0 lg:block overflow-x-clip">
      {/* Responsive Container: 1-column on Mobile & Tablet (<1024px), Fixed-Height Split-Screen on Desktop (>=1024px) */}
      <div className="w-full max-w-full min-w-0 flex-1 flex flex-col sm:flex-none sm:my-auto sm:max-w-[460px] sm:rounded-2xl sm:bg-white sm:border sm:border-slate-200/90 sm:shadow-md sm:shadow-slate-900/5 sm:overflow-hidden lg:my-0 lg:max-w-none lg:h-full lg:min-h-0 lg:rounded-none lg:border-0 lg:shadow-none lg:overflow-visible lg:grid lg:grid-cols-[minmax(0,52%)_minmax(0,48%)] lg:grid-rows-[minmax(0,1fr)]">
        {/* Visual & Information Panel: Top Banner on HP & Tablet, Stationary Sticky Full-Height Panel on Desktop */}
        <section
          aria-label="Informasi Portal Ujian"
          className="relative w-full max-w-full min-w-0 h-[168px] shrink-0 overflow-hidden rounded-b-2xl bg-emerald-950 text-white sm:h-[184px] sm:rounded-none lg:sticky lg:top-0 lg:h-[100dvh] lg:min-h-0"
        >
          <img
            src={loginHeroImg}
            alt="Suasana belajar digital dan ujian berbasis komputer di lingkungan sekolah"
            width={1200}
            height={800}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onError={(e) => {
              if (e.currentTarget.src !== schoolBgWebp) {
                e.currentTarget.src = schoolBgWebp;
              }
            }}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />

          {/* Contrast scrim ensuring WCAG AA readability over photography */}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-emerald-950/60 to-slate-950/70 lg:bg-gradient-to-tr lg:from-slate-950/92 lg:via-emerald-950/65 lg:to-emerald-900/35" />

          <div className="relative z-10 h-full w-full min-w-0 px-5 pt-5 pb-8 sm:p-6 lg:p-12 flex flex-col justify-between">
            {/* Institution Identity */}
            <div className="flex items-center gap-3">
              <div className="p-1.5 rounded-lg bg-white/95 shadow-sm shrink-0">
                <KemenagLogo className="w-8 h-8 sm:w-9 sm:h-9 lg:w-11 lg:h-11" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-emerald-300 truncate">
                  Kementerian Agama RI
                </p>
                <p className="text-sm sm:text-base font-extrabold text-white tracking-tight truncate">
                  Aura Exam Browser
                </p>
                <p className="lg:hidden text-[11px] text-slate-200/90 truncate mt-0.5">
                  Portal Ujian Digital Sekolah Terpadu
                </p>
              </div>
            </div>

            {/* Desktop Application Overview & Trust Highlights */}
            <div className="hidden lg:block w-full max-w-lg min-w-0 space-y-6">
              <div className="space-y-3 min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  Sistem Evaluasi Berbasis Komputer
                </p>
                <h2 className="text-3xl xl:text-4xl font-extrabold tracking-tight leading-tight text-white text-balance">
                  Ujian Digital Aman, Terstruktur, dan Nyaman
                </h2>
                <p className="text-sm text-slate-200/95 leading-relaxed">
                  Akses terpusat untuk pengerjaan ujian siswa, penyusunan bank
                  soal guru, dan pemantauan integritas secara langsung.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-5 border-t border-white/15 text-xs min-w-0">
                <div className="space-y-1 min-w-0">
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>Sesi Terlindungi</span>
                  </p>
                  <p className="text-slate-300 leading-snug">
                    Deteksi fokus &amp; simpan jawaban otomatis.
                  </p>
                </div>
                <div className="space-y-1 min-w-0">
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>Bank Soal &amp; KKM</span>
                  </p>
                  <p className="text-slate-300 leading-snug tabular-nums">
                    {activeExamsCount > 0
                      ? `${activeExamsCount} paket ujian aktif siap diakses.`
                      : "Evaluasi nilai & analisis butir soal."}
                  </p>
                </div>
                <div className="space-y-1 min-w-0">
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>Rekap Otomatis</span>
                  </p>
                  <p className="text-slate-300 leading-snug">
                    Ekspor Excel &amp; cetak laporan A4 siap pakai.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Form Panel: Single-Column Card (Independently Scrollable on Desktop) */}
        <main className="relative z-10 min-w-0 max-w-full mx-3.5 -mt-6 mb-6 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 pb-6 overflow-x-clip sm:mx-0 sm:mt-0 sm:mb-0 sm:rounded-none sm:border-0 sm:shadow-none sm:p-7 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overflow-x-hidden lg:overscroll-y-contain lg:bg-[#F8FAFC] lg:flex lg:flex-col lg:p-10">
          <div className="relative w-full min-w-0 overflow-x-clip lg:shrink-0 lg:my-auto lg:max-w-[420px] lg:mx-auto lg:bg-white lg:rounded-2xl lg:border lg:border-slate-200/90 lg:shadow-sm lg:p-8">
            {isCheckingDb && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 right-0 h-0.5 overflow-hidden rounded-t-2xl bg-slate-100"
              >
                <div className="h-full w-1/2 rounded-full bg-emerald-600/80 topbar-progress-bar" />
              </div>
            )}

            {/* Form Identity & Title */}
            <div className="mb-5 flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center shrink-0">
                <ShieldCheck
                  className="w-5 h-5 text-emerald-700"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                  Masuk ke Portal Ujian
                </h1>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Gunakan email atau username sekolah Anda untuk melanjutkan.
                </p>
              </div>
            </div>

            {globalConfig.maintenanceMode && (
              <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-amber-900">
                    Mode Pemeliharaan Aktif
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Saat ini hanya akun Administrator yang dapat mengakses
                    portal.
                  </p>
                </div>
              </div>
            )}

            {/* Unified Anti-Enumeration Error Alert Banner */}
            <AnimatePresence>
              {authError && (
                <motion.div
                  ref={errorBannerRef}
                  key="login-auth-error"
                  role="alert"
                  aria-live="assertive"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-800 text-xs font-medium leading-relaxed"
                >
                  <AlertCircle
                    className="w-4 h-4 text-rose-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{authError}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* Email / Username Input */}
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Email atau Username
                </label>
                <div className="relative">
                  <Mail
                    aria-hidden="true"
                    className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                      fieldErrors.identifier
                        ? "text-rose-500"
                        : "text-slate-400"
                    }`}
                  />
                  <input
                    ref={identifierInputRef}
                    id="login-identifier"
                    name="identifier"
                    type="text"
                    inputMode="email"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => {
                      hasTouchedFieldsRef.current = true;
                      setIdentifier(e.target.value);
                      if (fieldErrors.identifier) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          identifier: undefined,
                        }));
                      }
                      if (authError) setAuthError(null);
                    }}
                    placeholder="nama@auraexam.sch.id atau username"
                    aria-invalid={Boolean(fieldErrors.identifier)}
                    aria-describedby={
                      fieldErrors.identifier
                        ? "login-identifier-error"
                        : undefined
                    }
                    className={`w-full min-h-[44px] scroll-my-16 pl-10 pr-3.5 py-2.5 rounded-xl border bg-white text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all ${
                      fieldErrors.identifier
                        ? "border-rose-400 focus:border-rose-600 focus:ring-4 focus:ring-rose-100"
                        : "border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100/70"
                    }`}
                  />
                </div>
                {fieldErrors.identifier && (
                  <p
                    id="login-identifier-error"
                    className="mt-1.5 text-xs font-medium text-rose-600"
                  >
                    {fieldErrors.identifier}
                  </p>
                )}
              </div>

              {/* Password Input with Show/Hide Toggle */}
              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                      fieldErrors.password ? "text-rose-500" : "text-slate-400"
                    }`}
                  />
                  <input
                    ref={passwordInputRef}
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      hasTouchedFieldsRef.current = true;
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          password: undefined,
                        }));
                      }
                      if (authError) setAuthError(null);
                    }}
                    placeholder="Masukkan kata sandi"
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={
                      fieldErrors.password ? "login-password-error" : undefined
                    }
                    className={`w-full min-h-[44px] scroll-my-16 pl-10 pr-12 py-2.5 rounded-xl border bg-white text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all ${
                      fieldErrors.password
                        ? "border-rose-400 focus:border-rose-600 focus:ring-4 focus:ring-rose-100"
                        : "border-slate-200 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100/70"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 transition-colors"
                    aria-label={
                      showPassword
                        ? "Sembunyikan kata sandi"
                        : "Lihat kata sandi"
                    }
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p
                    id="login-password-error"
                    className="mt-1.5 text-xs font-medium text-rose-600"
                  >
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {/* Utility Row: Remember Me & Forgot Password */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer select-none text-xs text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setRememberMe(next);
                      if (!next) {
                        try {
                          window.localStorage.removeItem(
                            REMEMBER_LOGIN_STORAGE_KEY,
                          );
                        } catch {
                          // ignore
                        }
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-2 focus:ring-emerald-600 focus:ring-offset-1 cursor-pointer"
                  />
                  <span>Ingat saya</span>
                </label>

                <button
                  type="button"
                  onClick={() => setIsHelpModalOpen(true)}
                  className="min-h-[44px] px-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-lg"
                >
                  <HelpCircle
                    className="w-3.5 h-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Lupa kata sandi?</span>
                </button>
              </div>

              {/* Primary Submit CTA */}
              <button
                type="submit"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
                className="w-full min-h-[46px] scroll-my-16 bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-600 disabled:cursor-not-allowed text-white font-semibold text-sm py-2.5 px-4 rounded-xl transition-all shadow-sm shadow-emerald-900/10 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 active:scale-[0.99]"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="w-4 h-4 animate-spin shrink-0"
                      aria-hidden="true"
                    />
                    <span>Memverifikasi...</span>
                  </>
                ) : (
                  <>
                    <span>Masuk</span>
                    <ArrowRight
                      className="w-4 h-4 shrink-0"
                      aria-hidden="true"
                    />
                  </>
                )}
              </button>
            </form>

            {/* Demo Quick Access & Error Simulation (Local Testing Mode Only) */}
            {isLocalDemoMode && (
              <div className="mt-5 pt-4 border-t border-slate-200/80 space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Akses Cepat Akun Demo
                  </p>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    Sandi: password123
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 min-w-0">
                  {DEMO_ROLES.map((item) => {
                    const Icon = item.icon;
                    const sampleUser = users.find(
                      (u) => u.role === item.role && u.active,
                    );
                    return (
                      <button
                        key={item.role}
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => handleQuickLogin(item.role)}
                        className={`min-w-0 overflow-hidden min-h-[44px] p-2.5 rounded-xl border text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50 ${item.accent}`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-0.5 min-w-0">
                          <Icon
                            className="w-3.5 h-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <ArrowRight
                            className="w-3 h-3 opacity-60 shrink-0"
                            aria-hidden="true"
                          />
                        </div>
                        <p className="font-bold text-xs truncate">
                          {item.shortTitle}
                        </p>
                        <p className="text-[10px] opacity-80 truncate">
                          {sampleUser ? sampleUser.username : item.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Built-in Security Validation Simulation Triggers 
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <span className="text-[11px] text-slate-500">
                    Simulasi uji error:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() =>
                        void handleSimulateAuthScenario("unknown_email")
                      }
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
                    >
                      Email Tidak Terdaftar
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() =>
                        void handleSimulateAuthScenario("wrong_password")
                      }
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
                    >
                      Sandi Salah
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Account Recovery / Forgot Password Modal */}
      <AnimatedModal
        open={isHelpModalOpen}
        onClose={() => setIsHelpModalOpen(false)}
        maxWidthClass="max-w-md"
        ariaLabel="Bantuan Akses dan Reset Kata Sandi"
      >
        <div className="flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  Bantuan Akses Akun
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  Prosedur pemulihan kata sandi portal ujian
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsHelpModalOpen(false)}
              aria-label="Tutup dialog bantuan akun"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-3.5 text-xs text-slate-600 leading-relaxed">
            <p>
              Demi keamanan akun ujian sekolah, pemulihan atau pengaturan ulang
              kata sandi dikelola terpusat oleh{" "}
              <strong className="text-slate-900">
                Administrator / Proktor Sekolah
              </strong>
              .
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <p className="font-bold text-slate-800">
                Langkah Pemulihan Cepat:
              </p>
              <ol className="list-decimal list-inside space-y-1 text-slate-600">
                <li>
                  Siapkan identitas resmi Anda (NISN untuk Siswa atau NIP untuk
                  Guru).
                </li>
                <li>
                  Hubungi Proktor / Panitia Ujian di ruang server atau grup
                  kelas resmi.
                </li>
                <li>
                  Minta verifikasi akun dan reset kata sandi sementara sebelum
                  sesi ujian dimulai.
                </li>
              </ol>
            </div>
            {isLocalDemoMode && (
              <p className="text-[11px] text-slate-500">
                Untuk pengujian mode demo, gunakan kata sandi standar{" "}
                <code className="font-mono font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded">
                  password123
                </code>{" "}
                atau pilih akses cepat peran di halaman login.
              </p>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex justify-end">
            <button
              type="button"
              onClick={() => setIsHelpModalOpen(false)}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
            >
              Mengerti
            </button>
          </div>
        </div>
      </AnimatedModal>
    </div>
  );
});
