import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Unlock,
  UserCheck,
  UserCog,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import {
  AdminManagedUserDetail,
  AdminPasswordResetResult,
  AdminUserFieldErrorKey,
  AdminUserUpdatePayload,
  AdminUserUpdateResult,
  GlobalSecurityConfig,
  UserAccount,
  UserLoginSession,
  UserRole,
} from '../../types';
import { getAdminManagedClasses, normalizeClassList } from '../../utils/classAccess';
import { MultiClassSelector } from '../MultiClassSelector';
import { AnimatedModal } from '../ui/AnimatedModal';

interface AdminUserEditPageProps {
  currentUserId: string;
  users: UserAccount[];
  userSessions: UserLoginSession[];
  globalConfig: GlobalSecurityConfig;
  dbMode: 'checking' | 'mysql' | 'local';
  initialSelectedUserId?: string | null;
  onConsumeInitialUserId?: () => void;
  onFetchAdminUsers: (params?: {
    search?: string;
    role?: 'all' | UserRole;
  }) => Promise<{ ok: true; users: AdminManagedUserDetail[] } | { ok: false; error: string }>;
  onFetchAdminUserDetail: (
    userId: string,
  ) => Promise<{ ok: true; user: AdminManagedUserDetail } | { ok: false; error: string }>;
  onUpdateUser: (
    userId: string,
    payload: AdminUserUpdatePayload,
  ) => Promise<AdminUserUpdateResult>;
  onResetUserPassword: (
    userId: string,
    params: { newPassword: string; mustChangePassword: boolean },
  ) => Promise<AdminPasswordResetResult>;
  onUnlockRateLimit: (
    userId: string,
  ) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
  onResetUserSessions: (
    userId: string,
  ) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
  onShowToast: (msg: string) => void;
}

type FilterTab = 'all' | 'siswa' | 'guru';

interface ProfileFormState {
  name: string;
  email: string;
  username: string;
  identifier: string;
  role: UserRole;
  departmentOrClass: string;
  assignedClasses: string[];
  active: boolean;
}

type FieldErrorMap = Partial<Record<AdminUserFieldErrorKey, string>>;

function generateTemporaryPassword(length = 8): string {
  // Unambiguous readable characters (no 0/O, 1/l/I)
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint32Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i += 1) {
      arr[i] = Math.floor(Math.random() * 100000);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function formatDateTimeId(iso?: string): string {
  if (!iso) return 'Belum tercatat';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Belum tercatat';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Administrator';
  if (role === 'guru') return 'Guru / Pengawas';
  return 'Siswa / Peserta';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function toProfileForm(user: AdminManagedUserDetail): ProfileFormState {
  return {
    name: user.name,
    email: user.email,
    username:
      user.username ||
      (user.email.includes('@') ? user.email.split('@')[0] : user.identifier.toLowerCase()),
    identifier: user.identifier,
    role: user.role,
    departmentOrClass: user.departmentOrClass,
    assignedClasses: user.role === 'guru' ? normalizeClassList(user.assignedClasses ?? []) : [],
    active: user.active,
  };
}

function areFormsEqual(a: ProfileFormState, b: ProfileFormState): boolean {
  if (
    a.name !== b.name ||
    a.email !== b.email ||
    a.username !== b.username ||
    a.identifier !== b.identifier ||
    a.role !== b.role ||
    a.departmentOrClass !== b.departmentOrClass ||
    a.active !== b.active
  ) {
    return false;
  }
  if (a.assignedClasses.length !== b.assignedClasses.length) return false;
  const setA = new Set(a.assignedClasses);
  return b.assignedClasses.every((cls) => setA.has(cls));
}

export const AdminUserEditPage = memo(function AdminUserEditPage({
  currentUserId,
  users,
  userSessions,
  globalConfig,
  dbMode,
  initialSelectedUserId,
  onConsumeInitialUserId,
  onFetchAdminUsers,
  onFetchAdminUserDetail,
  onUpdateUser,
  onResetUserPassword,
  onUnlockRateLimit,
  onResetUserSessions,
  onShowToast,
}: AdminUserEditPageProps) {
  const managedClasses = useMemo(
    () => getAdminManagedClasses(globalConfig),
    [globalConfig],
  );

  // Left-panel search & list state
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 200);
  const [roleFilter, setRoleFilter] = useState<FilterTab>('all');
  const [directoryUsers, setDirectoryUsers] = useState<AdminManagedUserDetail[]>([]);
  const [isListLoading, setIsListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  // Selected user & detail state
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<AdminManagedUserDetail | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  // Card 1: Profile & Identity form state
  const [formState, setFormState] = useState<ProfileFormState | null>(null);
  const [baselineForm, setBaselineForm] = useState<ProfileFormState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [profileFormBanner, setProfileFormBanner] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Unsaved-changes guard when switching user
  const [pendingSwitchUser, setPendingSwitchUser] = useState<AdminManagedUserDetail | null>(null);

  // Card 2: Password reset state
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [passwordFieldError, setPasswordFieldError] = useState<string | null>(null);
  const [showResetConfirmModal, setShowResetConfirmModal] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetSuccessInfo, setResetSuccessInfo] = useState<{
    name: string;
    email: string;
    username: string;
    role: UserRole;
    temporaryPassword: string;
    mustChangePassword: boolean;
  } | null>(null);
  const [successModalCopied, setSuccessModalCopied] = useState(false);

  // Card 3: Quick recovery state
  const [isUnlockingRateLimit, setIsUnlockingRateLimit] = useState(false);
  const [isResettingSessions, setIsResettingSessions] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const selectedUserIdRef = useRef<string | null>(null);
  selectedUserIdRef.current = selectedUserId;

  const isDirty = useMemo(() => {
    if (!formState || !baselineForm) return false;
    return !areFormsEqual(formState, baselineForm);
  }, [formState, baselineForm]);

  // Warn browser tab unload if unsaved edits exist
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const roleCounts = useMemo(() => {
    let siswa = 0;
    let guru = 0;
    let locked = 0;
    for (const u of users) {
      if (u.role === 'siswa') siswa += 1;
      else if (u.role === 'guru') guru += 1;
      if (u.rateLimitLocked) locked += 1;
    }
    return {
      all: users.length,
      siswa,
      guru,
      locked,
    };
  }, [users]);

  const loadDirectory = useCallback(async () => {
    setIsListLoading(true);
    setListError(null);
    try {
      const res = await onFetchAdminUsers({
        search: debouncedSearch,
        role: roleFilter,
      });
      if ('error' in res) {
        setListError(res.error);
        return;
      }
      setDirectoryUsers(res.users);
    } finally {
      setIsListLoading(false);
    }
  }, [debouncedSearch, onFetchAdminUsers, roleFilter]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory, users, userSessions, dbMode]);

  const applySelectedDetail = useCallback((detail: AdminManagedUserDetail) => {
    setSelectedUserId(detail.id);
    setSelectedUser(detail);
    const nextForm = toProfileForm(detail);
    setFormState(nextForm);
    setBaselineForm(nextForm);
    setFieldErrors({});
    setProfileFormBanner(null);
    setNewPassword('');
    setShowNewPassword(false);
    setMustChangePassword(true);
    setPasswordCopied(false);
    setPasswordFieldError(null);
    setRecoveryNotice(null);
  }, []);

  const loadAndSelectUser = useCallback(
    async (userId: string, fallbackItem?: AdminManagedUserDetail) => {
      if (fallbackItem) {
        applySelectedDetail(fallbackItem);
      }
      setIsDetailLoading(true);
      try {
        const res = await onFetchAdminUserDetail(userId);
        if ('user' in res) {
          applySelectedDetail(res.user);
        }
      } finally {
        setIsDetailLoading(false);
      }
    },
    [applySelectedDetail, onFetchAdminUserDetail],
  );

  // Consume deep-link selection from AdminUsersPanel or auto-select first user
  useEffect(() => {
    if (initialSelectedUserId) {
      const match = directoryUsers.find((u) => u.id === initialSelectedUserId);
      void loadAndSelectUser(initialSelectedUserId, match);
      onConsumeInitialUserId?.();
      return;
    }
    if (!selectedUserIdRef.current && directoryUsers.length > 0) {
      // Prioritize showing a student or locked account first if available
      const preferred =
        directoryUsers.find((u) => u.rateLimitLocked) ??
        directoryUsers.find((u) => u.role === 'siswa') ??
        directoryUsers[0];
      void loadAndSelectUser(preferred.id, preferred);
    }
  }, [directoryUsers, initialSelectedUserId, loadAndSelectUser, onConsumeInitialUserId]);

  const handleRequestSelectUser = useCallback(
    (target: AdminManagedUserDetail) => {
      if (target.id === selectedUserId) return;
      if (isDirty) {
        setPendingSwitchUser(target);
        return;
      }
      void loadAndSelectUser(target.id, target);
    },
    [isDirty, loadAndSelectUser, selectedUserId],
  );

  const handleFieldChange = useCallback(
    <K extends keyof ProfileFormState>(key: K, value: ProfileFormState[K]) => {
      setFormState((prev) => {
        if (!prev) return prev;
        const next: ProfileFormState = { ...prev, [key]: value };
        if (key === 'role') {
          const nextRole = value as UserRole;
          if (nextRole !== 'guru') {
            next.assignedClasses = [];
          }
          if (nextRole === 'siswa' && managedClasses.length > 0 && !managedClasses.includes(prev.departmentOrClass)) {
            next.departmentOrClass = managedClasses[0];
          }
        }
        return next;
      });
      if (key in fieldErrors) {
        setFieldErrors((prev) => {
          const copy = { ...prev };
          delete copy[key as AdminUserFieldErrorKey];
          return copy;
        });
      }
      if (profileFormBanner) {
        setProfileFormBanner(null);
      }
    },
    [fieldErrors, managedClasses, profileFormBanner],
  );

  const handleSaveProfile = useCallback(async (): Promise<boolean> => {
    if (!selectedUser || !formState || isSavingProfile) return false;
    setIsSavingProfile(true);
    setFieldErrors({});
    setProfileFormBanner(null);
    try {
      const res = await onUpdateUser(selectedUser.id, {
        name: formState.name,
        email: formState.email,
        username: formState.username,
        identifier: formState.identifier,
        role: formState.role,
        departmentOrClass: formState.departmentOrClass,
        assignedClasses: formState.role === 'guru' ? formState.assignedClasses : undefined,
        active: formState.active,
      });
      if ('error' in res) {
        if (res.field) {
          setFieldErrors({ [res.field]: res.error });
        }
        setProfileFormBanner({ tone: 'error', text: res.error });
        return false;
      }
      const nextForm = toProfileForm(res.user);
      setSelectedUser(res.user);
      setFormState(nextForm);
      setBaselineForm(nextForm);
      setDirectoryUsers((prev) =>
        prev.map((u) => (u.id === res.user.id ? res.user : u)),
      );
      setProfileFormBanner({
        tone: 'success',
        text: `Perubahan identitas akun ${res.user.name} berhasil disimpan.`,
      });
      onShowToast(`Data akun ${res.user.name} berhasil diperbarui.`);
      return true;
    } finally {
      setIsSavingProfile(false);
    }
  }, [formState, isSavingProfile, onShowToast, onUpdateUser, selectedUser]);

  const handleDiscardAndSwitch = useCallback(() => {
    if (!pendingSwitchUser) return;
    const target = pendingSwitchUser;
    setPendingSwitchUser(null);
    void loadAndSelectUser(target.id, target);
  }, [loadAndSelectUser, pendingSwitchUser]);

  const handleSaveAndSwitch = useCallback(async () => {
    if (!pendingSwitchUser) return;
    const target = pendingSwitchUser;
    const saved = await handleSaveProfile();
    if (saved) {
      setPendingSwitchUser(null);
      void loadAndSelectUser(target.id, target);
    } else {
      // Keep user on current form so they can fix inline error
      setPendingSwitchUser(null);
    }
  }, [handleSaveProfile, loadAndSelectUser, pendingSwitchUser]);

  const handleGeneratePassword = useCallback(() => {
    const generated = generateTemporaryPassword(8);
    setNewPassword(generated);
    setShowNewPassword(true);
    setPasswordFieldError(null);
    setPasswordCopied(false);
  }, []);

  const handleCopyPassword = useCallback(async () => {
    if (!newPassword) return;
    const ok = await copyTextSafely(newPassword);
    if (ok) {
      setPasswordCopied(true);
      window.setTimeout(() => setPasswordCopied(false), 2500);
    }
  }, [newPassword]);

  const handleOpenResetConfirm = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedUser) return;
      if (newPassword.length < 6) {
        setPasswordFieldError('Kata sandi baru minimal harus terdiri dari 6 karakter.');
        return;
      }
      if (newPassword.length > 128) {
        setPasswordFieldError('Kata sandi baru maksimal 128 karakter.');
        return;
      }
      setPasswordFieldError(null);
      setShowResetConfirmModal(true);
    },
    [newPassword, selectedUser],
  );

  const handleConfirmResetPassword = useCallback(async () => {
    if (!selectedUser || isResettingPassword) return;
    const targetPass = newPassword;
    setIsResettingPassword(true);
    setPasswordFieldError(null);
    try {
      const res = await onResetUserPassword(selectedUser.id, {
        newPassword: targetPass,
        mustChangePassword,
      });
      setShowResetConfirmModal(false);
      if ('error' in res) {
        setPasswordFieldError(res.error);
        return;
      }
      setSelectedUser(res.user);
      setDirectoryUsers((prev) =>
        prev.map((u) => (u.id === res.user.id ? res.user : u)),
      );
      setResetSuccessInfo({
        name: res.user.name,
        email: res.user.email,
        username: res.user.username || res.user.email,
        role: res.user.role,
        temporaryPassword: targetPass,
        mustChangePassword,
      });
      // Immediately clear password field state after reset
      setNewPassword('');
      setShowNewPassword(false);
      setPasswordCopied(false);
      setSuccessModalCopied(false);
      onShowToast(res.message);
    } finally {
      setIsResettingPassword(false);
    }
  }, [isResettingPassword, mustChangePassword, newPassword, onResetUserPassword, onShowToast, selectedUser]);

  const handleCopySuccessPassword = useCallback(async () => {
    if (!resetSuccessInfo) return;
    const ok = await copyTextSafely(resetSuccessInfo.temporaryPassword);
    if (ok) {
      setSuccessModalCopied(true);
      window.setTimeout(() => setSuccessModalCopied(false), 2500);
    }
  }, [resetSuccessInfo]);

  const handleUnlockRateLimit = useCallback(async () => {
    if (!selectedUser || isUnlockingRateLimit) return;
    setIsUnlockingRateLimit(true);
    setRecoveryNotice(null);
    try {
      const res = await onUnlockRateLimit(selectedUser.id);
      if ('error' in res) {
        setRecoveryNotice({ tone: 'error', text: res.error });
        return;
      }
      setSelectedUser((prev) =>
        prev
          ? {
              ...prev,
              rateLimitLocked: false,
              failedLoginAttempts: 0,
              rateLimitRemainingSeconds: 0,
            }
          : prev,
      );
      setDirectoryUsers((prev) =>
        prev.map((u) =>
          u.id === selectedUser.id
            ? {
                ...u,
                rateLimitLocked: false,
                failedLoginAttempts: 0,
                rateLimitRemainingSeconds: 0,
              }
            : u,
        ),
      );
      setRecoveryNotice({ tone: 'success', text: res.message });
      onShowToast(res.message);
    } finally {
      setIsUnlockingRateLimit(false);
    }
  }, [isUnlockingRateLimit, onShowToast, onUnlockRateLimit, selectedUser]);

  const handleResetSessions = useCallback(async () => {
    if (!selectedUser || isResettingSessions) return;
    setIsResettingSessions(true);
    setRecoveryNotice(null);
    try {
      const res = await onResetUserSessions(selectedUser.id);
      if ('error' in res) {
        setRecoveryNotice({ tone: 'error', text: res.error });
        return;
      }
      const nowIso = new Date().toISOString();
      setSelectedUser((prev) =>
        prev ? { ...prev, sessionStatus: 'offline', lastActiveAt: nowIso } : prev,
      );
      setDirectoryUsers((prev) =>
        prev.map((u) =>
          u.id === selectedUser.id
            ? { ...u, sessionStatus: 'offline', lastActiveAt: nowIso }
            : u,
        ),
      );
      setRecoveryNotice({ tone: 'success', text: res.message });
      onShowToast(res.message);
    } finally {
      setIsResettingSessions(false);
    }
  }, [isResettingSessions, onResetUserSessions, onShowToast, selectedUser]);

  const isEditingSelf = selectedUser?.id === currentUserId;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Manajemen &amp; Edit Akun Pengguna
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Pemulihan akun lupa kata sandi, pembaruan identitas Guru &amp; Siswa, serta pembukaan kunci login.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {roleCounts.locked > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold tabular-nums">
              <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
              <span>{roleCounts.locked} Akun Terkunci Login</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadDirectory()}
            disabled={isListLoading}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw
              className={`w-4 h-4 text-slate-500 ${isListLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL: Instant Search & Quick List */}
        <section
          aria-label="Daftar dan Pencarian Akun Pengguna"
          className="lg:col-span-5 xl:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden"
        >
          <div className="p-4 border-b border-slate-200 space-y-3 bg-slate-50/70">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                <span>Pilih Akun Pengguna</span>
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {directoryUsers.length} hasil
              </span>
            </div>

            {/* Instant Search */}
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari Nama, NIS/NIP, Email, atau Username..."
                aria-label="Cari Nama, NIS/NIP, Email, atau Username"
                className="w-full min-h-[42px] pl-10 pr-9 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus kata kunci pencarian"
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Role Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filter peran pengguna"
              className="grid grid-cols-3 gap-1 bg-slate-200/70 p-1 rounded-lg"
            >
              {(
                [
                  { id: 'all', label: 'Semua', count: roleCounts.all },
                  { id: 'siswa', label: 'Siswa', count: roleCounts.siswa },
                  { id: 'guru', label: 'Guru', count: roleCounts.guru },
                ] as Array<{ id: FilterTab; label: string; count: number }>
              ).map((tab) => {
                const active = roleFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRoleFilter(tab.id)}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                      active
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono tabular-nums text-[11px] opacity-75">
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Quick List */}
          <div className="max-h-[360px] lg:max-h-[760px] overflow-y-auto divide-y divide-slate-100">
            {listError && (
              <div role="alert" className="p-4 text-xs text-rose-700 bg-rose-50 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{listError}</span>
              </div>
            )}

            {isListLoading && directoryUsers.length === 0 ? (
              <div
                aria-busy="true"
                aria-label="Memuat daftar akun..."
                className="divide-y divide-slate-100"
              >
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="px-4 py-3.5 min-h-[68px] flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg skeleton-shimmer shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="h-3.5 w-1/2 rounded skeleton-shimmer" />
                        <div className="h-2.5 w-2.5 rounded-full skeleton-shimmer" />
                      </div>
                      <div className="h-3 w-3/4 rounded skeleton-shimmer" />
                      <div className="h-2.5 w-2/3 rounded skeleton-shimmer" />
                    </div>
                  </div>
                ))}
              </div>
            ) : directoryUsers.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <p className="text-sm font-bold text-slate-700">Akun tidak ditemukan</p>
                <p className="text-xs text-slate-500">
                  Coba ubah kata kunci pencarian atau pilih tab peran lain.
                </p>
              </div>
            ) : (
              directoryUsers.map((item) => {
                const isSelected = item.id === selectedUserId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleRequestSelectUser(item)}
                    className={`relative w-full text-left px-4 py-3.5 min-h-[68px] transition-colors flex items-start gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-600 ${
                      isSelected
                        ? 'bg-indigo-50/75'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-indigo-600"
                      />
                    )}
                    <div
                      className={`w-10 h-10 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                        item.rateLimitLocked
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : item.role === 'guru'
                            ? 'bg-emerald-100 text-emerald-800'
                            : item.role === 'admin'
                              ? 'bg-slate-800 text-white'
                              : 'bg-indigo-100 text-indigo-800'
                      }`}
                    >
                      {getInitials(item.name)}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {item.name}
                        </p>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.rateLimitLocked && (
                            <span
                              title="Terkunci Rate Limit Login"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold"
                            >
                              <Lock className="w-3 h-3" aria-hidden="true" />
                              <span>Terkunci</span>
                            </span>
                          )}
                          <span
                            className={`inline-block w-2 h-2 rounded-full ${
                              item.active ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                            aria-label={item.active ? 'Aktif' : 'Nonaktif'}
                            title={item.active ? 'Akun Aktif' : 'Akun Nonaktif'}
                          />
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 truncate">
                        <span className="font-semibold text-slate-700">
                          {item.role === 'guru' ? 'Guru' : item.role === 'admin' ? 'Admin' : 'Siswa'}
                        </span>
                        {' · '}
                        <span className="font-mono tabular-nums">{item.identifier}</span>
                        {' · '}
                        <span>{item.departmentOrClass}</span>
                      </p>

                      <p className="text-[11px] text-slate-500 flex items-center justify-between gap-2 tabular-nums">
                        <span className="truncate">@{item.username}</span>
                        <span
                          className={`shrink-0 font-medium ${
                            item.sessionStatus === 'online' ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {item.sessionStatus === 'online'
                            ? 'Online'
                            : item.lastLoginAt
                              ? `Login: ${formatDateTimeId(item.lastLoginAt)}`
                              : 'Belum pernah login'}
                        </span>
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT PANEL: 3 Structured Edit & Recovery Cards */}
        <section
          aria-label="Detail Edit dan Pemulihan Akun"
          className="lg:col-span-7 xl:col-span-8 space-y-5"
        >
          {isDetailLoading && !selectedUser ? (
            <div
              aria-busy="true"
              aria-label="Memuat detail akun..."
              className="space-y-5"
            >
              <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-lg skeleton-shimmer shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-48 rounded skeleton-shimmer" />
                    <div className="h-3 w-64 max-w-full rounded skeleton-shimmer" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="h-11 rounded-lg skeleton-shimmer" />
                  <div className="h-11 rounded-lg skeleton-shimmer" />
                  <div className="h-11 rounded-lg skeleton-shimmer" />
                  <div className="h-11 rounded-lg skeleton-shimmer" />
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
                <div className="h-4 w-44 rounded skeleton-shimmer" />
                <div className="h-11 rounded-lg skeleton-shimmer" />
              </div>
            </div>
          ) : !selectedUser || !formState ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
              <UserCog className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
              <h3 className="text-base font-bold text-slate-900">
                Pilih Akun Pengguna untuk Dikelola
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Gunakan daftar di sebelah kiri untuk mencari Siswa atau Guru berdasarkan nama, NIS/NIP, email, atau username.
              </p>
            </div>
          ) : (
            <>
              {/* KARTU 1 — IDENTITAS & DATA AKUN */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-lg bg-indigo-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                      {getInitials(selectedUser.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900 truncate">
                          Kartu 1 — Identitas &amp; Data Akun
                        </h3>
                        {isDetailLoading && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        {getRoleLabel(selectedUser.role)} ·{' '}
                        <span className="font-mono tabular-nums">{selectedUser.identifier}</span>
                        {' · '}Login terakhir: <span className="tabular-nums">{formatDateTimeId(selectedUser.lastLoginAt)}</span>
                      </p>
                    </div>
                  </div>

                  {/* Operational Account Status Summary */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                        selectedUser.active
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border-rose-200'
                      }`}
                    >
                      {selectedUser.active ? (
                        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{selectedUser.active ? 'Aktif' : 'Nonaktif'}</span>
                    </span>

                    {selectedUser.rateLimitLocked && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200">
                        <Lock className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                        <span>Terkunci Rate Limit</span>
                      </span>
                    )}

                    {selectedUser.mustChangePassword && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
                        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Wajib Ganti Sandi</span>
                      </span>
                    )}
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveProfile();
                  }}
                  noValidate
                  className="p-5 space-y-4"
                >
                  {profileFormBanner && (
                    <div
                      role={profileFormBanner.tone === 'error' ? 'alert' : 'status'}
                      aria-live="polite"
                      className={`p-3.5 rounded-lg border text-xs font-semibold flex items-start gap-2.5 ${
                        profileFormBanner.tone === 'error'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      }`}
                    >
                      {profileFormBanner.tone === 'error' ? (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      )}
                      <span>{profileFormBanner.text}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Nama Lengkap */}
                    <div>
                      <label
                        htmlFor="admin-edit-name"
                        className="block text-xs font-bold text-slate-700 mb-1.5"
                      >
                        Nama Lengkap
                      </label>
                      <input
                        id="admin-edit-name"
                        type="text"
                        value={formState.name}
                        onChange={(e) => handleFieldChange('name', e.target.value)}
                        aria-invalid={Boolean(fieldErrors.name)}
                        aria-describedby={fieldErrors.name ? 'err-edit-name' : undefined}
                        className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg border text-sm text-slate-900 bg-white outline-none transition-colors ${
                          fieldErrors.name
                            ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-600/15'
                            : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15'
                        }`}
                      />
                      {fieldErrors.name && (
                        <p id="err-edit-name" role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
                          {fieldErrors.name}
                        </p>
                      )}
                    </div>

                    {/* Email */}
                    <div>
                      <label
                        htmlFor="admin-edit-email"
                        className="block text-xs font-bold text-slate-700 mb-1.5"
                      >
                        Alamat Email
                      </label>
                      <input
                        id="admin-edit-email"
                        type="email"
                        value={formState.email}
                        onChange={(e) => handleFieldChange('email', e.target.value)}
                        aria-invalid={Boolean(fieldErrors.email)}
                        aria-describedby={fieldErrors.email ? 'err-edit-email' : undefined}
                        className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg border text-sm text-slate-900 bg-white outline-none transition-colors ${
                          fieldErrors.email
                            ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-600/15'
                            : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15'
                        }`}
                      />
                      {fieldErrors.email && (
                        <p id="err-edit-email" role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    {/* Username */}
                    <div>
                      <label
                        htmlFor="admin-edit-username"
                        className="block text-xs font-bold text-slate-700 mb-1.5"
                      >
                        Username Login
                      </label>
                      <input
                        id="admin-edit-username"
                        type="text"
                        value={formState.username}
                        onChange={(e) => handleFieldChange('username', e.target.value.toLowerCase())}
                        aria-invalid={Boolean(fieldErrors.username)}
                        aria-describedby={fieldErrors.username ? 'err-edit-username' : undefined}
                        className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg border text-sm font-mono text-slate-900 bg-white outline-none transition-colors ${
                          fieldErrors.username
                            ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-600/15'
                            : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15'
                        }`}
                      />
                      {fieldErrors.username && (
                        <p id="err-edit-username" role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
                          {fieldErrors.username}
                        </p>
                      )}
                    </div>

                    {/* Identifier (NISN / NIP) */}
                    <div>
                      <label
                        htmlFor="admin-edit-identifier"
                        className="block text-xs font-bold text-slate-700 mb-1.5"
                      >
                        {formState.role === 'guru'
                          ? 'NIP / Nomor Identitas Guru'
                          : formState.role === 'admin'
                            ? 'ID Staf Administrator'
                            : 'NISN / Nomor Induk Siswa'}
                      </label>
                      <input
                        id="admin-edit-identifier"
                        type="text"
                        value={formState.identifier}
                        onChange={(e) => handleFieldChange('identifier', e.target.value)}
                        aria-invalid={Boolean(fieldErrors.identifier)}
                        aria-describedby={fieldErrors.identifier ? 'err-edit-identifier' : undefined}
                        className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg border text-sm font-mono tabular-nums text-slate-900 bg-white outline-none transition-colors ${
                          fieldErrors.identifier
                            ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-600/15'
                            : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15'
                        }`}
                      />
                      {fieldErrors.identifier && (
                        <p id="err-edit-identifier" role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
                          {fieldErrors.identifier}
                        </p>
                      )}
                    </div>

                    {/* Peran Pengguna */}
                    <div>
                      <label
                        htmlFor="admin-edit-role"
                        className="block text-xs font-bold text-slate-700 mb-1.5"
                      >
                        Peran Akun
                      </label>
                      <select
                        id="admin-edit-role"
                        value={formState.role}
                        disabled={isEditingSelf}
                        onChange={(e) => handleFieldChange('role', e.target.value as UserRole)}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 outline-none disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        <option value="siswa">Siswa / Peserta Ujian</option>
                        <option value="guru">Guru / Pengawas</option>
                        <option value="admin">Administrator</option>
                      </select>
                      {fieldErrors.role && (
                        <p role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
                          {fieldErrors.role}
                        </p>
                      )}
                    </div>

                    {/* Kelas atau Bidang Studi */}
                    <div>
                      <label
                        htmlFor="admin-edit-dept"
                        className="block text-xs font-bold text-slate-700 mb-1.5"
                      >
                        {formState.role === 'siswa'
                          ? 'Kelas Peserta'
                          : formState.role === 'guru'
                            ? 'Mata Pelajaran / Bidang Utama'
                            : 'Unit / Divisi'}
                      </label>
                      {formState.role === 'siswa' && managedClasses.length > 0 ? (
                        <select
                          id="admin-edit-dept"
                          value={formState.departmentOrClass}
                          onChange={(e) => handleFieldChange('departmentOrClass', e.target.value)}
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 outline-none"
                        >
                          {!managedClasses.includes(formState.departmentOrClass) && (
                            <option value={formState.departmentOrClass}>
                              {formState.departmentOrClass}
                            </option>
                          )}
                          {managedClasses.map((cls) => (
                            <option key={cls} value={cls}>
                              {cls}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="admin-edit-dept"
                          type="text"
                          value={formState.departmentOrClass}
                          onChange={(e) => handleFieldChange('departmentOrClass', e.target.value)}
                          aria-invalid={Boolean(fieldErrors.departmentOrClass)}
                          className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg border text-sm text-slate-900 bg-white outline-none transition-colors ${
                            fieldErrors.departmentOrClass
                              ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-600/15'
                              : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15'
                          }`}
                        />
                      )}
                      {fieldErrors.departmentOrClass && (
                        <p role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
                          {fieldErrors.departmentOrClass}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Assigned Classes (Guru only) */}
                  {formState.role === 'guru' && (
                    <div className="pt-1">
                      <MultiClassSelector
                        label="Kelas Tugas Mengajar (Wewenang Guru)"
                        availableClasses={managedClasses}
                        selectedClasses={formState.assignedClasses}
                        onChange={(classes) => handleFieldChange('assignedClasses', classes)}
                      />
                    </div>
                  )}

                  {/* Active Status Toggle + Save Row */}
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={formState.active}
                        disabled={isEditingSelf}
                        onClick={() => handleFieldChange('active', !formState.active)}
                        className={`min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed ${
                          formState.active
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                            : 'bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            formState.active ? 'bg-emerald-600' : 'bg-rose-600'
                          }`}
                        />
                        <span>
                          Status Akun: {formState.active ? 'Aktif (Diizinkan Login)' : 'Nonaktif (Diblokir)'}
                        </span>
                      </button>
                      {isEditingSelf && (
                        <span className="text-[11px] text-slate-500">
                          Akun aktif Anda sendiri
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {isDirty && baselineForm && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormState(baselineForm);
                            setFieldErrors({});
                            setProfileFormBanner(null);
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                        >
                          Batalkan
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={!isDirty || isSavingProfile}
                        aria-busy={isSavingProfile}
                        className="min-h-[40px] px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                      >
                        {isSavingProfile ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                            <span>Menyimpan...</span>
                          </>
                        ) : (
                          <>
                            <Save className="w-4 h-4" aria-hidden="true" />
                            <span>Simpan Perubahan Profil</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              </div>

              {/* KARTU 2 — RESET KATA SANDI PENGGUNA (LUPA SANDI) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-slate-900">
                        Kartu 2 — Reset Kata Sandi Pengguna (Lupa Sandi)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Tetapkan sandi baru secara langsung tanpa memerlukan kata sandi lama pengguna.
                      </p>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleOpenResetConfirm} noValidate className="p-5 space-y-4">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="leading-relaxed">
                      Saat sandi direset, kata sandi dienkripsi dengan <strong className="text-slate-900">bcrypt</strong>, sesi perangkat lama langsung diputus, dan kunci rate-limit gagal login otomatis dibersihkan.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-reset-new-password"
                      className="block text-xs font-bold text-slate-700 mb-1.5"
                    >
                      Kata Sandi Baru untuk {selectedUser.name}
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Lock
                          aria-hidden="true"
                          className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        />
                        <input
                          id="admin-reset-new-password"
                          type={showNewPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setPasswordCopied(false);
                            if (passwordFieldError) setPasswordFieldError(null);
                          }}
                          placeholder="Minimal 6 karakter atau klik Generate"
                          aria-invalid={Boolean(passwordFieldError)}
                          aria-describedby={passwordFieldError ? 'err-reset-password' : undefined}
                          className={`w-full min-h-[42px] pl-10 pr-12 py-2 rounded-lg border text-sm font-mono text-slate-900 bg-white outline-none transition-colors ${
                            passwordFieldError
                              ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-600/15'
                              : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((p) => !p)}
                          aria-label={showNewPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                          aria-pressed={showNewPassword}
                          className="absolute right-0.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleGeneratePassword}
                          className="min-h-[42px] px-3.5 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                        >
                          <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Generate Sandi Sementara</span>
                        </button>

                        <button
                          type="button"
                          disabled={!newPassword}
                          onClick={() => void handleCopyPassword()}
                          className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                        >
                          {passwordCopied ? (
                            <>
                              <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                              <span className="text-emerald-700">Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Salin Sandi</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    {passwordFieldError && (
                      <p id="err-reset-password" role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
                        {passwordFieldError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
                    <label className="inline-flex items-center gap-2.5 min-h-[40px] cursor-pointer select-none text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={mustChangePassword}
                        onChange={(e) => setMustChangePassword(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-600 cursor-pointer"
                      />
                      <span>Wajibkan pengguna mengganti sandi saat login berikutnya</span>
                    </label>

                    <button
                      type="submit"
                      disabled={isResettingPassword || newPassword.length < 6}
                      className="min-h-[40px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
                    >
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                      <span>Reset Kata Sandi</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* KARTU 3 — PEMULIHAN AKSES CEPAT (OPERASIONAL UJIAN) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Kartu 3 — Pemulihan Akses Cepat (Operasional Ujian)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Atasi siswa atau guru yang terblokir percobaan gagal login atau sesi perangkat menggantung.
                    </p>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {recoveryNotice && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`p-3.5 rounded-lg border text-xs font-semibold flex items-start gap-2.5 ${
                        recoveryNotice.tone === 'error'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      }`}
                    >
                      {recoveryNotice.tone === 'error' ? (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      )}
                      <span>{recoveryNotice.text}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Rate Limit Recovery Box */}
                    <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            {selectedUser.rateLimitLocked ? (
                              <Lock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                            ) : (
                              <Unlock className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                            )}
                            <span>Status Rate Limit Login</span>
                          </span>
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              selectedUser.rateLimitLocked ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {selectedUser.rateLimitLocked ? 'Terkunci' : 'Normal'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                          {selectedUser.rateLimitLocked
                            ? `Terdeteksi ${selectedUser.failedLoginAttempts || 5}x percobaan sandi keliru. Bersihkan blokir agar pengguna dapat mencoba masuk kembali.`
                            : 'Tidak ada pembatasan login aktif. Anda tetap dapat membersihkan cache percobaan gagal untuk akun ini.'}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isUnlockingRateLimit}
                        aria-busy={isUnlockingRateLimit}
                        onClick={() => void handleUnlockRateLimit()}
                        className={`w-full min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 disabled:opacity-60 disabled:cursor-not-allowed ${
                          selectedUser.rateLimitLocked
                            ? 'bg-amber-600 hover:bg-amber-700 text-white'
                            : 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-200'
                        }`}
                      >
                        {isUnlockingRateLimit ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Unlock className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>Buka Kunci Rate Limit</span>
                      </button>
                    </div>

                    {/* Device Session Reset Box */}
                    <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <Smartphone className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                            <span>Sesi Perangkat Aktif</span>
                          </span>
                          <span
                            className={`text-xs font-bold ${
                              selectedUser.sessionStatus === 'online'
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {selectedUser.sessionStatus === 'online' ? 'Online' : 'Offline'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed tabular-nums">
                          {selectedUser.sessionStatus === 'online'
                            ? `Aktif pada ${selectedUser.deviceInfo || 'Web Browser'} (${formatDateTimeId(selectedUser.lastActiveAt)}). Putus sesi jika pengguna berpindah perangkat.`
                            : `Terakhir aktif: ${formatDateTimeId(selectedUser.lastActiveAt)}. Mereset sesi akan mencabut token login sebelumnya.`}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isResettingSessions}
                        aria-busy={isResettingSessions}
                        onClick={() => void handleResetSessions()}
                        className="w-full min-h-[40px] px-4 py-2 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-800 hover:text-rose-800 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {isResettingSessions ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <LogOut className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>Reset Sesi Perangkat</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* MODAL 1: Unsaved Changes Guard */}
      <AnimatedModal
        open={Boolean(pendingSwitchUser)}
        onClose={() => setPendingSwitchUser(null)}
        maxWidthClass="max-w-md"
        ariaLabel="Perubahan Profil Belum Disimpan"
      >
        {pendingSwitchUser && (
          <div className="flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span>Perubahan Belum Disimpan</span>
              </h3>
              <button
                type="button"
                onClick={() => setPendingSwitchUser(null)}
                aria-label="Tutup dialog"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                Anda memiliki perubahan data pada akun{' '}
                <strong className="text-slate-900">{selectedUser?.name}</strong> yang belum disimpan.
              </p>
              <p>
                Apakah Anda ingin menyimpan perubahan terlebih dahulu sebelum berpindah ke akun{' '}
                <strong className="text-slate-900">{pendingSwitchUser.name}</strong>?
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSwitchUser(null)}
                className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                Tetap Mengedit
              </button>
              <button
                type="button"
                onClick={handleDiscardAndSwitch}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer"
              >
                Buang Perubahan
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAndSwitch()}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                Simpan &amp; Pindah
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>

      {/* MODAL 2: Confirm Password Reset */}
      <AnimatedModal
        open={showResetConfirmModal && Boolean(selectedUser)}
        onClose={() => !isResettingPassword && setShowResetConfirmModal(false)}
        maxWidthClass="max-w-md"
        ariaLabel="Konfirmasi Reset Kata Sandi Pengguna"
      >
        {selectedUser && (
          <div className="flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                <span>Konfirmasi Reset Kata Sandi</span>
              </h3>
              <button
                type="button"
                disabled={isResettingPassword}
                onClick={() => setShowResetConfirmModal(false)}
                aria-label="Tutup dialog"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs text-slate-600 leading-relaxed">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <p className="text-sm font-bold text-slate-900">{selectedUser.name}</p>
                <p className="font-mono text-slate-600">
                  {selectedUser.identifier} · {selectedUser.email}
                </p>
              </div>
              <ul className="space-y-1.5 list-disc list-inside text-slate-700">
                <li>Kata sandi lama pengguna akan diganti dengan sandi baru yang terenkripsi bcrypt.</li>
                <li>Semua sesi login perangkat aktif milik pengguna ini akan diputus otomatis.</li>
                <li>Blokir rate-limit percobaan gagal login (jika ada) akan langsung dibuka.</li>
                {mustChangePassword && (
                  <li className="font-semibold text-indigo-800">
                    Pengguna wajib membuat kata sandi pribadi baru saat login berikutnya.
                  </li>
                )}
              </ul>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex justify-end gap-2">
              <button
                type="button"
                disabled={isResettingPassword}
                onClick={() => setShowResetConfirmModal(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-200/70 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isResettingPassword}
                aria-busy={isResettingPassword}
                onClick={() => void handleConfirmResetPassword()}
                className="min-h-[40px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-2"
              >
                {isResettingPassword ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Memproses...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                    <span>Ya, Reset Kata Sandi</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>

      {/* MODAL 3: Post-Reset Success Summary with Copyable Credentials */}
      <AnimatedModal
        open={Boolean(resetSuccessInfo)}
        onClose={() => setResetSuccessInfo(null)}
        maxWidthClass="max-w-md"
        ariaLabel="Kata Sandi Berhasil Direset"
      >
        {resetSuccessInfo && (
          <div className="flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 bg-emerald-50/70 flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>Kata Sandi Berhasil Direset</span>
              </h3>
              <button
                type="button"
                onClick={() => setResetSuccessInfo(null)}
                aria-label="Tutup dialog"
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-emerald-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              <p className="leading-relaxed">
                Berikan informasi login sementara berikut kepada pengguna terkait secara aman:
              </p>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Nama Akun</p>
                  <p className="text-sm font-bold text-slate-900">{resetSuccessInfo.name}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Email / Username Login</p>
                  <p className="font-mono text-slate-800">
                    {resetSuccessInfo.email} / {resetSuccessInfo.username}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">Kata Sandi Baru</p>
                    <p className="text-base font-mono font-extrabold text-indigo-700 tracking-wide">
                      {resetSuccessInfo.temporaryPassword}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopySuccessPassword()}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {successModalCopied ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                        <span className="text-emerald-700">Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" aria-hidden="true" />
                        <span>Salin Sandi</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {resetSuccessInfo.mustChangePassword && (
                <p className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg p-3 font-medium">
                  Status aktif: Pengguna akan otomatis diminta mengganti kata sandi setelah berhasil masuk menggunakan sandi sementara ini.
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex justify-end">
              <button
                type="button"
                onClick={() => setResetSuccessInfo(null)}
                className="min-h-[40px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
});
