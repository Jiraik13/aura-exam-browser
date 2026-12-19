import React, {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  User as UserIcon,
  X,
} from "lucide-react";
import { UserAccount, UserRole } from "../types";
import {
  AppHeader,
  HeaderNotificationItem,
  QuickSearchItem,
} from "./AppHeader";
import { OptimizedImage } from "./ui/OptimizedImage";
import { PageTransition } from "./ui/PageTransition";
import { ViewSkeleton, ViewSkeletonVariant } from "./ui/ViewSkeleton";
import {
  MobileBottomNav,
  MobileBottomNavAccent,
  MobileBottomNavItem,
} from "./ui/MobileBottomNav";
import { lockBodyScroll, unlockBodyScroll } from "../utils/bodyScrollLock";

export interface SidebarSubItem {
  id: string;
  label: string;
  active?: boolean;
  badge?: string | number;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export interface SidebarItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  badge?: string | number;
  badgeTone?: "emerald" | "amber" | "red" | "blue" | "slate";
  onSelect: () => void;
  subItems?: SidebarSubItem[];
}

export interface SidebarGroup {
  id: string;
  label: string;
  items: SidebarItem[];
}

interface AppSidebarLayoutProps {
  user: UserAccount;
  subtitle?: string;
  activeMenuLabel?: string;
  breadcrumbCategory?: string;
  groups: SidebarGroup[];
  onLogout: () => void;
  onOpenProfile?: () => void;
  quickSearchItems?: QuickSearchItem[];
  notifications?: HeaderNotificationItem[];
  canSwitchRole?: boolean;
  onSwitchRole?: (role: "admin" | "guru") => void;
  /** Current page/tab identifier; triggers smooth scroll-to-top and fade-in transition */
  pageKey?: string;
  /** External loading indicator for slim topbar progress bar (API fetch / background sync) */
  isPageLoading?: boolean;
  /** True when the active menu's API data is still loading and should display a precision skeleton */
  isContentLoading?: boolean;
  /** Layout-matched skeleton variant shown while loading destination menu data */
  skeletonVariant?: ViewSkeletonVariant;
  /** Optional non-transitioning slot above main view (toasts / sync banner) */
  topSlot?: React.ReactNode;
  /** Mobile bottom navigation items (< lg). */
  mobileNavItems?: MobileBottomNavItem[];
  /** Accent color for mobile bottom navigation. */
  mobileNavAccent?: MobileBottomNavAccent;
  /** Hide mobile bottom navigation (e.g. exam mode/print context). */
  mobileNavHidden?: boolean;
  children: React.ReactNode;
}

const COLLAPSE_STORAGE_KEY = "aura_sidebar_collapsed_v1";

const ROLE_STYLES: Record<
  UserRole,
  {
    roleLabel: string;
    brandIconBg: string;
    badgeClass: string;
    activeItemClass: string;
    activeIndicatorClass: string;
    activeIconClass: string;
    activeSubItemClass: string;
    activeSubDotClass: string;
    activeSubBadgeClass: string;
  }
> = {
  admin: {
    roleLabel: "ADMINISTRATOR",
    brandIconBg: "bg-indigo-600",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    activeItemClass: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80",
    activeIndicatorClass: "bg-indigo-600",
    activeIconClass: "text-indigo-600",
    activeSubItemClass: "bg-indigo-50/90 text-indigo-700 font-semibold",
    activeSubDotClass: "bg-indigo-600",
    activeSubBadgeClass: "bg-indigo-100/90 text-indigo-700",
  },
  guru: {
    roleLabel: "GURU / PENGAWAS",
    brandIconBg: "bg-emerald-700",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    activeItemClass:
      "bg-emerald-50/90 text-emerald-800 ring-1 ring-emerald-200/80",
    activeIndicatorClass: "bg-emerald-700",
    activeIconClass: "text-emerald-700",
    activeSubItemClass: "bg-emerald-50 text-emerald-800 font-semibold",
    activeSubDotClass: "bg-emerald-700",
    activeSubBadgeClass: "bg-emerald-100/90 text-emerald-800",
  },
  siswa: {
    roleLabel: "SISWA / PESERTA",
    brandIconBg: "bg-slate-900",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    activeItemClass: "bg-slate-100 text-slate-900 ring-1 ring-slate-200",
    activeIndicatorClass: "bg-slate-900",
    activeIconClass: "text-slate-900",
    activeSubItemClass: "bg-slate-100 text-slate-900 font-semibold",
    activeSubDotClass: "bg-slate-900",
    activeSubBadgeClass: "bg-slate-200 text-slate-800",
  },
};

function getBadgeToneClass(
  tone: SidebarItem["badgeTone"],
  isActiveDark: boolean,
): string {
  if (isActiveDark) {
    return "bg-white/20 text-white";
  }
  switch (tone) {
    case "emerald":
      return "bg-emerald-100 text-emerald-800";
    case "amber":
      return "bg-amber-100 text-amber-800";
    case "red":
      return "bg-rose-100 text-rose-700";
    case "blue":
      return "bg-sky-100 text-sky-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

interface SidebarNavItemProps {
  item: SidebarItem;
  sidebarId: string;
  isCollapsedOnDesktop: boolean;
  isAccordionOpen: boolean;
  isActiveDarkRole: boolean;
  roleStyle: (typeof ROLE_STYLES)[UserRole];
  onSelectItem: (item: SidebarItem) => void;
  onSelectSubItem: (sub: SidebarSubItem) => void;
  onToggleAccordion: (itemId: string) => void;
}

const SidebarNavItem = memo(function SidebarNavItem({
  item,
  sidebarId,
  isCollapsedOnDesktop,
  isAccordionOpen,
  isActiveDarkRole,
  roleStyle,
  onSelectItem,
  onSelectSubItem,
  onToggleAccordion,
}: SidebarNavItemProps) {
  const Icon = item.icon;
  const hasSubItems = Boolean(item.subItems && item.subItems.length > 0);
  const accordionPanelId = `${sidebarId}-panel-${item.id}`;

  return (
    <li>
      <div className="relative flex items-center gap-1 group">
        <button
          type="button"
          onClick={() => onSelectItem(item)}
          aria-current={item.active ? "page" : undefined}
          aria-label={item.label}
          title={isCollapsedOnDesktop ? item.label : undefined}
          className={`relative flex-1 min-w-0 min-h-[42px] rounded-lg flex items-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${
            isCollapsedOnDesktop
              ? "justify-center px-2"
              : "gap-3 px-3 py-2 text-left"
          } ${
            item.active
              ? roleStyle.activeItemClass
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/80"
          }`}
        >
          {item.active && (
            <span
              aria-hidden="true"
              className={`absolute left-0 top-2 bottom-2 w-[3px] rounded-r-sm transition-colors duration-150 ${roleStyle.activeIndicatorClass}`}
            />
          )}

          <Icon
            className={`w-[18px] h-[18px] shrink-0 transition-colors duration-150 ${
              item.active
                ? roleStyle.activeIconClass
                : "text-slate-500 group-hover:text-slate-800"
            }`}
          />

          {!isCollapsedOnDesktop && (
            <>
              <span className="flex-1 text-xs font-semibold truncate whitespace-nowrap">
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[10px] font-bold shrink-0 ${getBadgeToneClass(
                    item.badgeTone,
                    item.active && isActiveDarkRole,
                  )}`}
                >
                  {item.badge}
                </span>
              )}
            </>
          )}

          {isCollapsedOnDesktop && item.badge !== undefined && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-white"
            />
          )}
        </button>

        {hasSubItems && !isCollapsedOnDesktop && (
          <button
            type="button"
            onClick={() => onToggleAccordion(item.id)}
            aria-expanded={isAccordionOpen}
            aria-controls={accordionPanelId}
            aria-label={`${isAccordionOpen ? "Tutup" : "Buka"} submenu ${item.label}`}
            className="min-w-[40px] min-h-[42px] shrink-0 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 transition-colors duration-150"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-150 ease-out ${
                isAccordionOpen ? "rotate-180 text-slate-700" : ""
              }`}
            />
          </button>
        )}
      </div>

      {hasSubItems && !isCollapsedOnDesktop && (
        <div
          id={accordionPanelId}
          data-open={isAccordionOpen ? "true" : "false"}
          className={`accordion-panel ${
            isAccordionOpen ? "mt-1" : "pointer-events-none"
          }`}
        >
          <div className="overflow-hidden">
            <ul className="ml-5 pl-3 border-l border-slate-200 space-y-1 py-0.5">
              {item.subItems!.map((sub) => {
                const SubIcon = sub.icon;
                return (
                  <li key={sub.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSubItem(sub)}
                      aria-current={sub.active ? "page" : undefined}
                      className={`relative w-full min-h-[38px] px-3 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${
                        sub.active
                          ? roleStyle.activeSubItemClass
                          : "text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-100/80"
                      }`}
                    >
                      {sub.active && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-0 top-2 bottom-2 w-[3px] rounded-r-sm ${roleStyle.activeSubDotClass}`}
                        />
                      )}
                      <span className="flex items-center gap-2 min-w-0">
                        {SubIcon && (
                          <SubIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                        <span className="truncate">{sub.label}</span>
                      </span>
                      {sub.badge !== undefined && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[10px] font-bold shrink-0 ${
                            sub.active
                              ? roleStyle.activeSubBadgeClass
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {sub.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </li>
  );
});

export const AppSidebarLayout = memo(function AppSidebarLayout({
  user,
  subtitle,
  activeMenuLabel,
  breadcrumbCategory,
  groups,
  onLogout,
  onOpenProfile,
  quickSearchItems,
  notifications,
  canSwitchRole,
  onSwitchRole,
  pageKey,
  isPageLoading = false,
  isContentLoading = false,
  skeletonVariant = "dashboard",
  topSlot,
  mobileNavItems,
  mobileNavAccent = user.role === "guru" ? "emerald" : "indigo",
  mobileNavHidden = false,
  children,
}: AppSidebarLayoutProps) {
  const sidebarId = useId();
  const hamburgerRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const prevPageKeyRef = useRef<string | undefined>(pageKey);
  const [isRouteSwitching, setIsRouteSwitching] = useState(false);
  const roleStyle = ROLE_STYLES[user.role];

  // Desktop collapse state persisted during app session
  const [desktopCollapsed, setDesktopCollapsed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(COLLAPSE_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  // Mobile/Tablet drawer state: hidden by default
  const [mobileOpen, setMobileOpen] = useState(false);

  // Track viewport width (< 1024px uses mobile/tablet drawer behavior)
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );

  // Accordion open state for items with submenus, persisted in sessionStorage per role
  const accordionStorageKey = `aura_sidebar_accordions_${user.role}_v1`;
  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>(
    () => {
      const initial: Record<string, boolean> = {};
      try {
        const raw = window.sessionStorage.getItem(accordionStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, boolean>;
          Object.assign(initial, parsed);
        }
      } catch {
        // ignore
      }
      // Ensure active parent with subItems starts expanded
      groups.forEach((group) => {
        group.items.forEach((item) => {
          if (
            item.subItems &&
            item.subItems.length > 0 &&
            item.active &&
            initial[item.id] === undefined
          ) {
            initial[item.id] = true;
          }
        });
      });
      return initial;
    },
  );

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        COLLAPSE_STORAGE_KEY,
        desktopCollapsed ? "1" : "0",
      );
    } catch {
      // ignore
    }
  }, [desktopCollapsed]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        accordionStorageKey,
        JSON.stringify(openAccordions),
      );
    } catch {
      // ignore
    }
  }, [accordionStorageKey, openAccordions]);

  // Listen to responsive breakpoint changes using matchMedia (fires only on threshold cross)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const handleMediaChange = (e: MediaQueryListEvent | MediaQueryList) => {
      const nextDesktop = e.matches;
      setIsDesktop(nextDesktop);
      if (nextDesktop) {
        setMobileOpen(false);
      }
    };
    handleMediaChange(mq);
    mq.addEventListener("change", handleMediaChange);
    return () => mq.removeEventListener("change", handleMediaChange);
  }, []);

  // Lock main page scroll when mobile drawer is open (ref-counted, shared with modals)
  useEffect(() => {
    if (isDesktop || !mobileOpen) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [isDesktop, mobileOpen]);

  // Keyboard Escape handler & focus return when mobile drawer closes
  const isHiddenMobileDrawer = !isDesktop && !mobileOpen;

  const closeMobileDrawer = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && sidebarRef.current?.contains(active)) {
      active.blur();
    }

    if (hamburgerRef.current?.isConnected) {
      hamburgerRef.current.focus();
    }

    setMobileOpen(false);
  }, []);

  useEffect(() => {
    if (!mobileOpen || isDesktop) return;
    // Move initial focus inside drawer for screen reader & keyboard users
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMobileDrawer();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen, isDesktop, closeMobileDrawer]);

  const toggleAccordion = useCallback((itemId: string) => {
    setOpenAccordions((prev) => ({
      ...prev,
      [itemId]: !prev[itemId],
    }));
  }, []);
  const handleSelectItem = useCallback(
    (item: SidebarItem) => {
      // Pindahkan fokus sebelum navigasi halaman
      if (!isDesktop) {
        closeMobileDrawer();
      }

      item.onSelect();

      if (item.subItems && item.subItems.length > 0 && !desktopCollapsed) {
        setOpenAccordions((prev) => ({
          ...prev,
          [item.id]: true,
        }));
      }
    },
    [desktopCollapsed, isDesktop, closeMobileDrawer],
  );
  const handleSelectSubItem = useCallback(
    (sub: SidebarSubItem) => {
      // Kembalikan fokus ke hamburger sebelum navigasi
      if (!isDesktop) {
        closeMobileDrawer();
      }

      sub.onSelect();
    },
    [isDesktop, closeMobileDrawer],
  );
  const handleToggleDesktopCollapse = useCallback(() => {
    setDesktopCollapsed((prev) => !prev);
  }, []);

  const handleOpenMobileDrawer = useCallback(() => {
    setMobileOpen(true);
  }, []);
  const handleOpenProfileFromFooter = useCallback(() => {
    if (!isDesktop) {
      closeMobileDrawer();
    }

    onOpenProfile?.();
  }, [isDesktop, onOpenProfile, closeMobileDrawer]);
  // Smoothly reset <main> scroll position to top and pulse slim topbar progress on menu switch
  useEffect(() => {
    if (!pageKey || prevPageKeyRef.current === pageKey) return;
    prevPageKeyRef.current = pageKey;

    if (!isDesktop && mobileOpen) {
      closeMobileDrawer();
    }

    if (mainScrollRef.current) {
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      mainScrollRef.current.scrollTo({
        top: 0,
        left: 0,
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    }

    setIsRouteSwitching(true);
    const timer = window.setTimeout(() => {
      setIsRouteSwitching(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [pageKey, isDesktop, mobileOpen, closeMobileDrawer]);
  const isCollapsedOnDesktop = isDesktop && desktopCollapsed;
  const isActiveDarkRole = false;
  const showTopProgress = Boolean(isPageLoading || isRouteSwitching);

  return (
    <div className="h-screen h-[100dvh] w-full max-w-full overflow-hidden flex bg-slate-50 print:h-auto print:overflow-visible print:block">
      {/* Mobile / Tablet Dark Backdrop Overlay */}
      <div
        aria-hidden="true"
        onClick={closeMobileDrawer}
        className={`fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px] transition-opacity duration-300 lg:hidden print:hidden ${
          mobileOpen
            ? "opacity-100 pointer-events-auto cursor-pointer"
            : "opacity-0 pointer-events-none"
        }`}
      />

      {/* Left Sidebar (Slide-over Drawer on <1024px, Fixed Docked Flex Panel on >=1024px) */}

      <aside
        id={sidebarId}
        ref={sidebarRef}
        role={!isDesktop && mobileOpen ? "dialog" : undefined}
        aria-modal={!isDesktop && mobileOpen ? true : undefined}
        aria-label="Sidebar Navigasi Utama"
        aria-hidden={!isDesktop && !mobileOpen ? true : undefined}
        inert={!isDesktop && !mobileOpen}
        className={`fixed inset-y-0 left-0 z-50 h-full bg-white flex flex-col select-none will-change-transform transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:static lg:h-full lg:shrink-0 lg:translate-x-0 lg:border-r lg:border-slate-200 print:hidden ${
          isCollapsedOnDesktop ? "w-[72px]" : "w-64"
        } ${
          mobileOpen
            ? "translate-x-0 shadow-xl shadow-slate-900/15 border-r border-slate-200"
            : "-translate-x-[105%] invisible lg:visible lg:shadow-none"
        }`}
      >
        {/* Sidebar Brand Header */}
        <div
          className={`h-16 shrink-0 border-b border-slate-200/80 flex items-center ${
            isCollapsedOnDesktop
              ? "justify-center px-2"
              : "justify-between px-4"
          }`}
        >
          {!isCollapsedOnDesktop && (
            <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-white ${roleStyle.brandIconBg}`}
              >
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 tracking-tight truncate whitespace-nowrap">
                  Aura Exam
                </p>
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider border whitespace-nowrap ${roleStyle.badgeClass}`}
                >
                  {roleStyle.roleLabel}
                </span>
              </div>
            </div>
          )}

          {/* Mobile Close Button (X) */}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={closeMobileDrawer}
            aria-label="Tutup menu navigasi"
            className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Desktop Collapse / Expand Toggle Button */}
          <button
            type="button"
            onClick={handleToggleDesktopCollapse}
            aria-label={
              isCollapsedOnDesktop
                ? "Perluas sidebar"
                : "Ciutkan sidebar ke mode ikon"
            }
            aria-expanded={!isCollapsedOnDesktop}
            aria-controls={sidebarId}
            title={isCollapsedOnDesktop ? "Perluas Sidebar" : "Ciutkan Sidebar"}
            className="hidden lg:inline-flex min-w-[38px] min-h-[38px] items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 transition-colors"
          >
            {isCollapsedOnDesktop ? (
              <PanelLeftOpen className="w-5 h-5 text-slate-700" />
            ) : (
              <PanelLeftClose className="w-5 h-5" />
            )}
          </button>
        </div>

        {/* Scrollable Vertical Navigation Menu */}
        <nav
          aria-label="Menu Utama"
          className={`flex-1 overflow-y-auto overflow-x-hidden py-4 space-y-5 ${
            isCollapsedOnDesktop ? "px-2" : "px-3"
          }`}
        >
          {groups.map((group, groupIdx) => (
            <div key={group.id} className="space-y-1">
              {!isCollapsedOnDesktop ? (
                <p className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  {group.label}
                </p>
              ) : (
                groupIdx > 0 && (
                  <div className="mx-2 my-2 border-t border-slate-200/80" />
                )
              )}

              <ul className="space-y-1">
                {group.items.map((item) => (
                  <SidebarNavItem
                    key={item.id}
                    item={item}
                    sidebarId={sidebarId}
                    isCollapsedOnDesktop={isCollapsedOnDesktop}
                    isAccordionOpen={Boolean(openAccordions[item.id])}
                    isActiveDarkRole={isActiveDarkRole}
                    roleStyle={roleStyle}
                    onSelectItem={handleSelectItem}
                    onSelectSubItem={handleSelectSubItem}
                    onToggleAccordion={toggleAccordion}
                  />
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer: User Account & Logout */}
        <div
          className={`shrink-0 border-t border-slate-200/80 bg-slate-50/70 ${
            isCollapsedOnDesktop
              ? "p-2 flex flex-col items-center gap-1.5"
              : "p-3 space-y-2"
          }`}
        >
          {!isCollapsedOnDesktop ? (
            onOpenProfile ? (
              <button
                type="button"
                onClick={handleOpenProfileFromFooter}
                aria-label="Buka halaman profil saya"
                className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-white hover:bg-slate-100/90 border border-slate-200/80 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
              >
                <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 overflow-hidden shrink-0">
                  {user.avatarUrl ? (
                    <OptimizedImage
                      src={user.avatarUrl}
                      alt={`Foto ${user.name}`}
                      width={32}
                      height={32}
                      wrapperClassName="w-8 h-8"
                      className="w-full h-full object-cover"
                      fallback={<UserIcon className="w-4 h-4" />}
                    />
                  ) : (
                    <UserIcon className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="text-xs font-semibold text-slate-800 truncate">
                    {user.name}
                  </p>
                  <p className="text-[10px] font-mono text-slate-500 truncate">
                    {user.identifier} • {user.departmentOrClass}
                  </p>
                </div>
              </button>
            ) : (
              <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-white border border-slate-200/80">
                <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600 overflow-hidden shrink-0">
                  {user.avatarUrl ? (
                    <OptimizedImage
                      src={user.avatarUrl}
                      alt={`Foto ${user.name}`}
                      width={32}
                      height={32}
                      wrapperClassName="w-8 h-8"
                      className="w-full h-full object-cover"
                      fallback={<UserIcon className="w-4 h-4" />}
                    />
                  ) : (
                    <UserIcon className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="text-xs font-semibold text-slate-800 truncate">
                    {user.name}
                  </p>
                  <p className="text-[10px] font-mono text-slate-500 truncate">
                    {user.identifier} • {user.departmentOrClass}
                  </p>
                </div>
              </div>
            )
          ) : onOpenProfile ? (
            <button
              type="button"
              onClick={() => onOpenProfile()}
              title={`${user.name} — Profil Saya`}
              aria-label="Buka profil saya"
              className="w-11 h-11 rounded-lg bg-white hover:bg-slate-100 border border-slate-200/80 flex items-center justify-center text-slate-600 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
            >
              {user.avatarUrl ? (
                <OptimizedImage
                  src={user.avatarUrl}
                  alt={`Foto ${user.name}`}
                  width={44}
                  height={44}
                  wrapperClassName="w-11 h-11"
                  className="w-full h-full object-cover"
                  fallback={<UserIcon className="w-4 h-4" />}
                />
              ) : (
                <UserIcon className="w-4 h-4" />
              )}
            </button>
          ) : (
            <div
              title={`${user.name} (${user.identifier})`}
              className="w-11 h-11 rounded-lg bg-white border border-slate-200/80 flex items-center justify-center text-slate-600 overflow-hidden"
            >
              {user.avatarUrl ? (
                <OptimizedImage
                  src={user.avatarUrl}
                  alt={`Foto ${user.name}`}
                  width={44}
                  height={44}
                  wrapperClassName="w-11 h-11"
                  className="w-full h-full object-cover"
                  fallback={<UserIcon className="w-4 h-4" />}
                />
              ) : (
                <UserIcon className="w-4 h-4" />
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onLogout}
            aria-label="Keluar dari aplikasi"
            title={isCollapsedOnDesktop ? "Keluar" : undefined}
            className={`min-h-[42px] rounded-lg text-xs font-semibold text-slate-700 bg-white hover:bg-rose-50 hover:text-rose-700 border border-slate-200 hover:border-rose-200 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
              isCollapsedOnDesktop ? "w-11 px-0" : "w-full gap-2 px-3"
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!isCollapsedOnDesktop && (
              <span className="whitespace-nowrap">Keluar</span>
            )}
          </button>
        </div>
      </aside>

      {/* Right Content Column: Fixed Sticky Topbar + Single Independent Scrollable <main> */}
      <div className="flex-1 flex flex-col min-w-0 w-full max-w-full h-full overflow-hidden print:h-auto print:overflow-visible">
        <AppHeader
          user={user}
          onLogout={onLogout}
          subtitle={subtitle}
          activeMenuLabel={activeMenuLabel}
          breadcrumbCategory={breadcrumbCategory}
          onOpenSidebar={handleOpenMobileDrawer}
          onOpenProfile={onOpenProfile}
          isSidebarOpen={mobileOpen}
          sidebarControlsId={sidebarId}
          hamburgerRef={hamburgerRef}
          quickSearchItems={quickSearchItems}
          notifications={notifications}
          canSwitchRole={canSwitchRole}
          onSwitchRole={onSwitchRole}
          isPageLoading={showTopProgress}
        />

        <main
          ref={mainScrollRef}
          className={`flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden scroll-smooth bg-slate-50 p-4 sm:p-6 lg:p-8 print:p-0 print:bg-white print:overflow-visible ${
            mobileNavItems && mobileNavItems.length > 0 && !mobileNavHidden
              ? "pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6 lg:pb-8"
              : ""
          }`}
        >
          <div className="max-w-7xl w-full min-w-0 mx-auto space-y-6 print:max-w-none print:space-y-4">
            {topSlot}
            {pageKey ? (
              isContentLoading ? (
                <ViewSkeleton
                  fullScreen={false}
                  immediate
                  variant={skeletonVariant}
                />
              ) : (
                <PageTransition
                  transitionKey={pageKey}
                  managedScroll
                  className="min-w-0"
                >
                  {children}
                </PageTransition>
              )
            ) : (
              children
            )}
          </div>
        </main>

        {mobileNavItems && mobileNavItems.length > 0 ? (
          <MobileBottomNav
            items={mobileNavItems}
            accent={mobileNavAccent}
            scrollContainerRef={mainScrollRef}
            hidden={mobileNavHidden}
          />
        ) : null}
      </div>
    </div>
  );
});
