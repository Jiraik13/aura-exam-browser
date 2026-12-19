import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  User as UserIcon,
  UserCog,
  X,
} from "lucide-react";
import { UserAccount, UserRole } from "../types";
import { AnimatedModal } from "./ui/AnimatedModal";
import { OptimizedImage } from "./ui/OptimizedImage";

export interface QuickSearchItem {
  id: string;
  label: string;
  description?: string;
  category: string;
  keywords?: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export interface HeaderNotificationItem {
  id: string;
  title: string;
  detail: string;
  timeLabel?: string;
  tone?: "info" | "warning" | "critical" | "success";
  onClick?: () => void;
}

interface AppHeaderProps {
  user: UserAccount;
  onLogout: () => void;
  subtitle?: string;
  activeMenuLabel?: string;
  breadcrumbCategory?: string;
  onOpenSidebar?: () => void;
  onOpenProfile?: () => void;
  isSidebarOpen?: boolean;
  sidebarControlsId?: string;
  hamburgerRef?: React.RefObject<HTMLButtonElement | null>;
  quickSearchItems?: QuickSearchItem[];
  notifications?: HeaderNotificationItem[];
  canSwitchRole?: boolean;
  onSwitchRole?: (role: "admin" | "guru") => void;
  isPageLoading?: boolean;
}

const ROLE_META: Record<
  UserRole,
  { label: string; shortLabel: string; badgeClass: string; textClass: string }
> = {
  admin: {
    label: "Administrator",
    shortLabel: "Admin",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    textClass: "text-indigo-600",
  },
  guru: {
    label: "Guru / Pengawas",
    shortLabel: "Guru",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    textClass: "text-emerald-700",
  },
  siswa: {
    label: "Siswa / Peserta",
    shortLabel: "Siswa",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    textClass: "text-slate-700",
  },
};

export const AppHeader = memo(function AppHeader({
  user,
  onLogout,
  subtitle,
  activeMenuLabel,
  breadcrumbCategory,
  onOpenSidebar,
  onOpenProfile,
  isSidebarOpen = false,
  sidebarControlsId,
  hamburgerRef,
  quickSearchItems,
  notifications,
  canSwitchRole = false,
  onSwitchRole,
  isPageLoading = false,
}: AppHeaderProps) {
  const roleMeta = ROLE_META[user.role];
  const hasQuickSearch = Boolean(
    quickSearchItems && quickSearchItems.length > 0,
  );
  const hasNotifications = Boolean(notifications);
  const showProfileMenu = user.role !== "siswa";
  const showRoleSwitcher = user.role === "admin" || canSwitchRole;

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [openMenu, setOpenMenu] = useState<"role" | "notif" | "profile" | null>(
    null,
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rightControlsRef = useRef<HTMLDivElement | null>(null);

  // Global Ctrl+K / Cmd+K shortcut for Quick Search
  useEffect(() => {
    if (!hasQuickSearch) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpenMenu(null);
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hasQuickSearch]);

  useEffect(() => {
    if (!searchOpen) {
      setSearchQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);

  // Click-outside & Escape handler for Topbar dropdowns
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        rightControlsRef.current &&
        target &&
        !rightControlsRef.current.contains(target)
      ) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  const filteredSearchItems = useMemo(() => {
    if (!quickSearchItems) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return quickSearchItems.slice(0, 8);
    return quickSearchItems
      .filter((item) => {
        const hay =
          `${item.label} ${item.description ?? ""} ${item.category} ${item.keywords ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 10);
  }, [quickSearchItems, searchQuery]);

  const notificationCount = notifications?.length ?? 0;
  const hasCriticalNotif = Boolean(
    notifications?.some((n) => n.tone === "critical" || n.tone === "warning"),
  );

  const renderAvatar = (sizeClass = "w-8 h-8") => (
    <div
      className={`${sizeClass} rounded-lg bg-slate-100 border border-slate-200/80 flex items-center justify-center text-slate-600 overflow-hidden shrink-0`}
    >
      {user.avatarUrl ? (
        <OptimizedImage
          src={user.avatarUrl}
          alt={`Foto ${user.name}`}
          width={32}
          height={32}
          priority
          wrapperClassName={sizeClass}
          className="w-full h-full object-cover"
          fallback={<UserIcon className="w-4 h-4" />}
        />
      ) : (
        <UserIcon className="w-4 h-4" />
      )}
    </div>
  );

  return (
    <>
      <header className="sticky top-0 z-30 h-16 shrink-0 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 min-w-0 print:hidden">
        {/* Left: Hamburger / Brand + Breadcrumb */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          {onOpenSidebar ? (
            <button
              ref={hamburgerRef}
              type="button"
              onClick={onOpenSidebar}
              aria-label="Buka menu navigasi"
              aria-expanded={isSidebarOpen}
              aria-controls={sidebarControlsId}
              className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-9 h-9 bg-slate-900 rounded-lg flex items-center justify-center shrink-0">
              <ShieldCheck className="text-white w-5 h-5" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            {/* Breadcrumb on Tablet & Desktop; single-line active label on Mobile */}
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 min-w-0"
            >
              <span className="hidden md:inline text-xs font-medium text-slate-400 whitespace-nowrap">
                Portal CBT
              </span>
              {breadcrumbCategory && (
                <>
                  <ChevronRight className="hidden md:inline w-3.5 h-3.5 text-slate-300 shrink-0" />
                  <span className="hidden sm:inline text-xs font-medium text-slate-500 whitespace-nowrap">
                    {breadcrumbCategory}
                  </span>
                  <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-300 shrink-0" />
                </>
              )}
              <span className="font-bold text-sm sm:text-[15px] text-slate-900 tracking-tight truncate">
                {activeMenuLabel || "Aura Exam Browser"}
              </span>
            </nav>
            {subtitle && (
              <p className="hidden sm:block text-[11px] text-slate-500 truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Right: Quick Search (Ctrl+K), Role Switcher, Notifications, Profile Dropdown */}
        <div
          ref={rightControlsRef}
          className="flex items-center gap-1.5 sm:gap-2.5 shrink-0"
        >
          {hasQuickSearch && (
            <>
              {/* Desktop / Tablet Quick Search Trigger */}
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setSearchOpen(true);
                }}
                aria-label="Pencarian cepat (Ctrl+K)"
                className="hidden sm:inline-flex items-center gap-2.5 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50/80 hover:bg-slate-100 text-xs text-slate-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
              >
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="whitespace-nowrap">Cari cepat...</span>
                <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono font-semibold text-slate-500">
                  Ctrl K
                </kbd>
              </button>

              {/* Mobile Quick Search Icon Button */}
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setSearchOpen(true);
                }}
                aria-label="Pencarian cepat"
                className="sm:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition-colors"
              >
                <Search className="w-4 h-4" />
              </button>
            </>
          )}

          {/* Role Switcher (Admin session only) on Tablet & Desktop */}
          {showRoleSwitcher && (
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() =>
                  setOpenMenu((prev) => (prev === "role" ? null : "role"))
                }
                aria-haspopup="menu"
                aria-expanded={openMenu === "role"}
                className={`cursor-pointer h-10 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${roleMeta.badgeClass}`}
              >
                <span className="whitespace-nowrap">{roleMeta.shortLabel}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    openMenu === "role" ? "rotate-180" : ""
                  }`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "role" && (
                  <motion.div
                    role="menu"
                    aria-label="Pengalih Peran"
                    initial={{ opacity: 0, scale: 0.96, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -4 }}
                    transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute right-0 top-full mt-2 z-50 w-56 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5"
                  >
                    <div className="px-3 py-1.5 border-b border-slate-100">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Peran Ruang Kerja
                      </p>
                    </div>
                    {canSwitchRole && onSwitchRole ? (
                      <div className="p-1 space-y-0.5">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            if (user.role !== "admin") onSwitchRole("admin");
                          }}
                          className={`cursor-pointer w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-xs font-semibold transition-colors ${
                            user.role === "admin"
                              ? "bg-indigo-50 text-indigo-700"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <UserCog className="w-3.5 h-3.5" />
                            <span>Administrator</span>
                          </span>
                          {user.role === "admin" && (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            if (user.role !== "guru") onSwitchRole("guru");
                          }}
                          className={`cursor-pointer w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-xs font-semibold transition-colors ${
                            user.role === "guru"
                              ? "bg-emerald-50 text-emerald-700"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>Guru / Pengawas</span>
                          </span>
                          {user.role === "guru" && (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    ) : (
                      <div className="px-3 py-2 text-xs text-slate-600">
                        <p className="font-semibold text-slate-900">
                          {roleMeta.label}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Sesi terikat dengan akun resmi yang sedang masuk.
                        </p>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Notifications Bell Dropdown */}
          {hasNotifications && (
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenMenu((prev) => (prev === "notif" ? null : "notif"))
                }
                aria-haspopup="menu"
                aria-expanded={openMenu === "notif"}
                aria-label="Notifikasi sistem"
                className="relative min-w-[40px] min-h-[40px] sm:min-w-[42px] sm:min-h-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
              >
                <Bell className="w-4 h-4" />
                {notificationCount > 0 && (
                  <span
                    className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-md text-[10px] font-bold font-mono tabular-nums text-white flex items-center justify-center ${
                      hasCriticalNotif
                        ? "bg-rose-600"
                        : user.role === "guru"
                          ? "bg-emerald-700"
                          : "bg-slate-900"
                    }`}
                  >
                    {notificationCount > 9 ? "9+" : notificationCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {openMenu === "notif" && (
                  <motion.div
                    role="menu"
                    aria-label="Daftar Notifikasi"
                    initial={{ opacity: 0, scale: 0.96, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -4 }}
                    transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute right-0 top-full mt-2 z-50 w-[300px] sm:w-[340px] max-w-[calc(100vw-1.5rem)] rounded-xl bg-white border border-slate-200 shadow-lg shadow-slate-900/10 overflow-hidden"
                  >
                    <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">
                        Notifikasi &amp; Peringatan
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {notificationCount} item
                      </span>
                    </div>
                    {notificationCount === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        Semua kondisi berjalan normal. Tidak ada peringatan
                        aktif.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                        {notifications!.slice(0, 6).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setOpenMenu(null);
                              item.onClick?.();
                            }}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-start gap-2.5"
                          >
                            {item.tone === "critical" ||
                            item.tone === "warning" ? (
                              <AlertTriangle
                                className={`w-4 h-4 shrink-0 mt-0.5 ${
                                  item.tone === "critical"
                                    ? "text-rose-600"
                                    : "text-amber-600"
                                }`}
                              />
                            ) : item.tone === "success" ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                            ) : (
                              <Info className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-semibold text-slate-900 truncate">
                                  {item.title}
                                </p>
                                {item.timeLabel && (
                                  <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                                    {item.timeLabel}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                                {item.detail}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Profile Trigger & Dropdown (Hides profile name text on mobile <640px so header fits one row) */}
          {showProfileMenu ? (
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenMenu((prev) => (prev === "profile" ? null : "profile"))
                }
                aria-haspopup="menu"
                aria-expanded={openMenu === "profile"}
                aria-label="Menu profil akun"
                className="min-w-[40px] min-h-[40px] inline-flex items-center gap-2 px-1 sm:px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
              >
                {renderAvatar("w-8 h-8")}
                <div className="hidden sm:block text-left leading-tight max-w-[140px]">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {user.name}
                  </p>
                  <p className="text-[10px] font-mono text-slate-500 truncate">
                    {user.identifier}
                  </p>
                </div>
                <ChevronDown
                  className={`hidden sm:block w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                    openMenu === "profile" ? "rotate-180" : ""
                  }`}
                />
              </button>

              <AnimatePresence>
                {openMenu === "profile" && (
                  <motion.div
                    role="menu"
                    aria-label="Menu Profil"
                    initial={{ opacity: 0, scale: 0.96, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -4 }}
                    transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute right-0 top-full mt-2 z-50 w-60 rounded-xl bg-white border border-slate-200 shadow-lg shadow-slate-900/10 py-1.5"
                  >
                    <div className="px-3.5 py-2.5 border-b border-slate-100">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {user.name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {user.email}
                      </p>
                      <p
                        className={`text-[10px] font-semibold mt-1 ${roleMeta.textClass}`}
                      >
                        {roleMeta.label}
                      </p>
                    </div>

                    {showRoleSwitcher && canSwitchRole && onSwitchRole && (
                      <div className="sm:hidden p-1.5 border-b border-slate-100 space-y-0.5">
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Ganti Peran
                        </p>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            if (user.role !== "admin") onSwitchRole("admin");
                          }}
                          className={`cursor-pointer w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-xs font-semibold ${
                            user.role === "admin"
                              ? "bg-indigo-50 text-indigo-700"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span>Administrator</span>
                          {user.role === "admin" && (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            if (user.role !== "guru") onSwitchRole("guru");
                          }}
                          className={`cursor-pointer w-full px-2.5 py-2 rounded-lg flex items-center justify-between text-xs font-semibold ${
                            user.role === "guru"
                              ? "bg-emerald-50 text-emerald-700"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span>Guru / Pengawas</span>
                          {user.role === "guru" && (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    )}

                    <div className="p-1 space-y-0.5">
                      {onOpenProfile && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenu(null);
                            onOpenProfile();
                          }}
                          className="w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                          <UserIcon className="w-3.5 h-3.5 text-slate-500" />
                          <span>Profil Saya</span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenu(null);
                          onLogout();
                        }}
                        className="w-full px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Keluar</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <>
              <div className="hidden md:flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80">
                {renderAvatar("w-7 h-7")}
                <div className="text-left leading-tight max-w-[170px]">
                  <p className="text-xs font-bold text-slate-800 truncate">
                    {user.name}
                  </p>
                  <p className="text-[10px] font-mono text-slate-500 truncate">
                    {user.identifier} • {user.departmentOrClass}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Keluar dari aplikasi"
                className="inline-flex items-center justify-center gap-2 min-w-[44px] min-h-[42px] px-3 sm:px-3.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 border border-slate-200 hover:border-rose-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </>
          )}
        </div>

        {/* Slim 2px Topbar Progress Indicator */}
        <div
          aria-hidden="true"
          className={`absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden pointer-events-none transition-opacity duration-150 ${
            isPageLoading ? "opacity-100" : "opacity-0"
          }`}
        >
          <div
            className={`h-full w-1/2 rounded-full topbar-progress-bar ${
              user.role === "guru" ? "bg-emerald-600" : "bg-indigo-600"
            }`}
          />
        </div>
      </header>

      {/* Quick Search (Ctrl+K) Command Modal */}
      {hasQuickSearch && (
        <AnimatedModal
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          maxWidthClass="max-w-lg"
          ariaLabel="Pencarian Cepat Portal"
        >
          <div className="flex flex-col max-h-[82dvh]">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200">
              <Search
                className={`w-4 h-4 shrink-0 ${
                  user.role === "guru" ? "text-emerald-600" : "text-indigo-600"
                }`}
              />
              <input
                id="quick-search-input"
                name="quickSearch"
                autoComplete="off"
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari menu, paket ujian, atau pengguna..."
                className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
              />

              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Tutup pencarian cepat"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2 overflow-y-auto divide-y divide-slate-100">
              {filteredSearchItems.length === 0 ? (
                <div className="py-8 px-4 text-center text-xs text-slate-500">
                  Tidak ada menu atau data yang cocok dengan kata kunci &ldquo;
                  {searchQuery}&rdquo;.
                </div>
              ) : (
                filteredSearchItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        item.onSelect();
                      }}
                      className="w-full px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-600 group-hover:text-slate-900 shrink-0">
                          {Icon ? (
                            <Icon className="w-4 h-4" />
                          ) : (
                            <Search className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {item.label}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {item.category}
                            {item.description ? ` · ${item.description}` : ""}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 shrink-0" />
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
              <span>Pilih item untuk langsung menuju halaman terkait</span>
              <span className="font-mono">ESC untuk tutup</span>
            </div>
          </div>
        </AnimatedModal>
      )}
    </>
  );
});
