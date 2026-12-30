import React, { Suspense, lazy, memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import {
  CreateUserResult,
  CreateUsersBatchResult,
} from '../../store/useExamStore';
import { GlobalSecurityConfig, UserAccount, UserRole } from '../../types';
import {
  getAdminManagedClasses,
  getUserAllowedExamClasses,
  normalizeClassList,
  normalizeClassName,
} from '../../utils/classAccess';
import { MultiClassSelector } from '../MultiClassSelector';
import { AnimatedDropdown } from '../ui/AnimatedDropdown';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PaginationBar } from '../ui/PaginationBar';
import {
  PastelStatusPill,
  ResponsiveDataTable,
  TableStatusBadge,
} from '../ui/ResponsiveDataTable';
import { TableSkeleton } from '../ui/ViewSkeleton';

const AdminBulkImportModal = lazy(() =>
  import('./AdminBulkImportModal').then((m) => ({ default: m.AdminBulkImportModal })),
);

const CREATE_USER_ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'siswa', label: 'Siswa / Peserta' },
  { value: 'guru', label: 'Guru / Pengawas' },
  { value: 'admin', label: 'Administrator' },
];

interface AdminUsersPanelProps {
  currentUserId: string;
  users: UserAccount[];
  globalConfig: GlobalSecurityConfig;
  roleFilter: 'all' | UserRole;
  isLoading?: boolean;
  onSetRoleFilter: (role: 'all' | UserRole) => void;
  onCreateUser: (
    payload: Omit<UserAccount, 'id' | 'createdAt' | 'active'>,
  ) => Promise<CreateUserResult>;
  onCreateUsersBatch: (
    payloads: Array<Omit<UserAccount, 'id' | 'createdAt' | 'active'>>,
  ) => Promise<CreateUsersBatchResult>;
  onUpdateTeacherAssignedClasses: (
    userId: string,
    assignedClasses: string[],
  ) => Promise<{ ok: true; assignedClasses: string[] } | { ok: false; error: string }>;
  onUpdateGlobalConfig: (patch: Partial<GlobalSecurityConfig>) => void;
  onToggleUserActive: (userId: string) => void;
  onDeleteUser: (userId: string) => Promise<{ ok: true } | { ok: false; error: string }> | void;
  onOpenUserEdit?: (userId: string) => void;
  onShowToast: (msg: string) => void;
}

export const AdminUsersPanel = memo(function AdminUsersPanel({
  currentUserId,
  users,
  globalConfig,
  roleFilter,
  isLoading = false,
  onSetRoleFilter,
  onCreateUser,
  onCreateUsersBatch,
  onUpdateTeacherAssignedClasses,
  onUpdateGlobalConfig,
  onToggleUserActive,
  onDeleteUser,
  onOpenUserEdit,
  onShowToast,
}: AdminUsersPanelProps) {
  // Search, create modal, import modal, class management modal, and delete confirm isolated locally
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 220);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<UserAccount | null>(null);

  // Admin Class List Management Modal
  const [showManageClassesModal, setShowManageClassesModal] = useState(false);
  const [draftManagedClasses, setDraftManagedClasses] = useState<string[]>([]);
  const [newClassInput, setNewClassInput] = useState('');
  const [manageClassesError, setManageClassesError] = useState<string | null>(null);

  // Per-Teacher Class Assignment Modal
  const [assignTargetUser, setAssignTargetUser] = useState<UserAccount | null>(null);
  const [draftTeacherClasses, setDraftTeacherClasses] = useState<string[]>([]);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [isSavingAssignment, setIsSavingAssignment] = useState(false);

  // Create User form state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('siswa');
  const [newIdentifier, setNewIdentifier] = useState('');
  const [newDept, setNewDept] = useState('');
  const [newTeacherClasses, setNewTeacherClasses] = useState<string[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdAccountInfo, setCreatedAccountInfo] = useState<{
    name: string;
    email: string;
    temporaryPassword: string;
  } | null>(null);
  const [copiedCreatedPassword, setCopiedCreatedPassword] = useState(false);

  const managedClasses = useMemo(
    () => getAdminManagedClasses(globalConfig),
    [globalConfig],
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [roleFilter, debouncedSearch, pageSize]);

  useEffect(() => {
    if (showManageClassesModal) {
      setDraftManagedClasses(managedClasses);
      setNewClassInput('');
      setManageClassesError(null);
    }
  }, [showManageClassesModal, managedClasses]);

  const filteredUsers = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return users.filter((u) => {
      const matchesRole = roleFilter === 'all' || u.role === roleFilter;
      const matchesQuery =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.identifier.toLowerCase().includes(q) ||
        u.departmentOrClass.toLowerCase().includes(q) ||
        (u.assignedClasses ?? []).some((cls) => cls.toLowerCase().includes(q));
      return matchesRole && matchesQuery;
    });
  }, [users, roleFilter, debouncedSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, safePage, pageSize]);

  const handleOpenCreateModal = () => {
    setNewName('');
    setNewEmail('');
    setNewIdentifier('');
    setNewDept(newRole === 'siswa' ? managedClasses[0] ?? '' : '');
    setNewTeacherClasses([]);
    setCreateError(null);
    setIsCreating(false);
    setShowCreateModal(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();
    const cleanIdentifier = newIdentifier.trim();
    const cleanDept = newDept.trim();
    if (!cleanName || !cleanEmail) return;
    if (!cleanIdentifier) {
      setCreateError(
        newRole === 'siswa'
          ? 'NISN wajib diisi.'
          : newRole === 'guru'
            ? 'NIP wajib diisi.'
            : 'Kode Staf wajib diisi.',
      );
      return;
    }
    if (!cleanDept) {
      setCreateError(newRole === 'siswa' ? 'Kelas wajib diisi.' : 'Mata pelajaran / unit wajib diisi.');
      return;
    }

    setCreateError(null);
    setIsCreating(true);
    try {
      const result = await onCreateUser({
        name: cleanName,
        email: cleanEmail,
        password: '',
        role: newRole,
        identifier: cleanIdentifier,
        departmentOrClass: cleanDept,
        assignedClasses: newRole === 'guru' ? newTeacherClasses : undefined,
      });
      if (result.ok !== true) {
        setCreateError('error' in result ? result.error : 'Gagal membuat akun pengguna di server.');
        return;
      }
      setShowCreateModal(false);
      setNewName('');
      setNewEmail('');
      setNewIdentifier('');
      setNewDept('');
      setNewTeacherClasses([]);
      if (result.temporaryPassword) {
        setCopiedCreatedPassword(false);
        setCreatedAccountInfo({
          name: cleanName,
          email: cleanEmail,
          temporaryPassword: result.temporaryPassword,
        });
      } else {
        onShowToast(`Akun ${cleanEmail} berhasil dibuat di server.`);
      }
    } catch {
      setCreateError('Terjadi kesalahan jaringan saat membuat akun. Silakan coba lagi.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyCreatedPassword = async () => {
    if (!createdAccountInfo) return;
    try {
      await navigator.clipboard.writeText(createdAccountInfo.temporaryPassword);
      setCopiedCreatedPassword(true);
      setTimeout(() => setCopiedCreatedPassword(false), 2500);
    } catch {
      onShowToast('Gagal menyalin otomatis. Salin kata sandi secara manual.');
    }
  };

  const handleAddManagedClass = () => {
    const clean = normalizeClassName(newClassInput);
    if (!clean) return;
    if (draftManagedClasses.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setManageClassesError(`Kelas "${clean}" sudah ada di daftar.`);
      return;
    }
    setManageClassesError(null);
    setDraftManagedClasses((prev) => [...prev, clean]);
    setNewClassInput('');
  };

  const handleRemoveManagedClass = (cls: string) => {
    if (draftManagedClasses.length <= 1) {
      setManageClassesError('Minimal harus ada 1 kelas resmi yang aktif.');
      return;
    }
    setManageClassesError(null);
    setDraftManagedClasses((prev) =>
      prev.filter((item) => item.toLowerCase() !== cls.toLowerCase()),
    );
  };

  const handleSaveManagedClasses = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeClassList(draftManagedClasses);
    if (cleaned.length === 0) {
      setManageClassesError('Minimal harus ada 1 kelas resmi yang aktif.');
      return;
    }
    onUpdateGlobalConfig({ managedClasses: cleaned });
    setShowManageClassesModal(false);
    onShowToast(`Daftar kelas resmi diperbarui (${cleaned.length} kelas aktif).`);
  };

  const handleOpenAssignModal = (user: UserAccount) => {
    setAssignTargetUser(user);
    setDraftTeacherClasses(getUserAllowedExamClasses(user, globalConfig));
    setAssignError(null);
  };

  const handleSaveTeacherClasses = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTargetUser || isSavingAssignment) return;
    setIsSavingAssignment(true);
    setAssignError(null);
    try {
      const res = await onUpdateTeacherAssignedClasses(assignTargetUser.id, draftTeacherClasses);
      if ('error' in res) {
        setAssignError(res.error);
        return;
      }
      onShowToast(
        res.assignedClasses.length > 0
          ? `Penugasan kelas ${assignTargetUser.name} disimpan (${res.assignedClasses.join(', ')}).`
          : `Penugasan kelas ${assignTargetUser.name} dikosongkan.`,
      );
      setAssignTargetUser(null);
    } finally {
      setIsSavingAssignment(false);
    }
  };

  return (
    <>
      <div className="bg-white rounded-xl border border-slate-200 overflow-visible sm:overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 rounded-t-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Direktori Pengguna &amp; Penugasan Kelas</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Kelola akses Admin, penugasan kelas Guru, dan daftar kelas resmi sekolah
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowManageClassesModal(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors"
            >
              <Layers className="w-4 h-4 text-indigo-600" />
              <span>Kelola Daftar Kelas ({managedClasses.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Import Siswa / Guru</span>
            </button>
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              <span>Tambah Pengguna</span>
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200">
            {(['all', 'admin', 'guru', 'siswa'] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => onSetRoleFilter(role)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors ${
                  roleFilter === role
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {role === 'all' ? 'Semua' : role}
              </button>
            ))}
          </div>

          <div className="relative sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, email, NISN/NIP, kelas..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:border-indigo-600 outline-none"
            />
          </div>
        </div>

        {isLoading && users.length === 0 ? (
          <div className="p-4">
            <TableSkeleton rows={6} />
          </div>
        ) : (
            <ResponsiveDataTable<UserAccount>
              embedded
              data={paginatedUsers}
              getRowKey={(u) => u.id}
              ariaLabel="Tabel Direktori Pengguna"
              emptyTitle="Tidak ada pengguna ditemukan"
              emptyDescription="Tidak ada pengguna yang sesuai dengan filter peran atau kata kunci pencarian saat ini."
              mobilePrimaryTitle={(u) => u.name}
              mobilePrimarySubtitle={(u) => `${u.email} · ${u.role.toUpperCase()}`}
              mobileStatus={(u): TableStatusBadge => ({
                label: u.active ? 'Aktif' : 'Nonaktif',
                tone: u.active ? 'emerald' : 'rose',
              })}
              mobileSecondaryFields={[
                {
                  label: 'Peran',
                  value: (u) =>
                    u.role === 'admin'
                      ? 'Administrator'
                      : u.role === 'guru'
                        ? 'Guru / Pengawas'
                        : 'Siswa / Peserta',
                },
                {
                  label: 'Identitas',
                  numeric: true,
                  value: (u) => u.identifier,
                },
                {
                  label: 'Kelas / Mapel',
                  value: (u) => {
                    if (u.role !== 'guru') return u.departmentOrClass;
                    const assigned = getUserAllowedExamClasses(u, globalConfig);
                    return assigned.length > 0
                      ? `${u.departmentOrClass} (${assigned.length} kelas)`
                      : `${u.departmentOrClass} · Belum ada kelas`;
                  },
                },
              ]}
              mobileMetricLabel="Keterangan Akses"
              mobileMetricValue={(u) => {
                if (u.id === currentUserId) return 'Akun Anda';
                if (u.role === 'guru') {
                  const assigned = getUserAllowedExamClasses(u, globalConfig);
                  return `${assigned.length} kelas tugas`;
                }
                return u.departmentOrClass;
              }}
              tabletStickyHeader="Pengguna"
              tabletStickyCell={(u) => (
                <div className="min-w-[165px] max-w-[215px]">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {u.name}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 truncate">
                    {u.email}
                  </p>
                </div>
              )}
              tabletColumns={[
                {
                  id: 'role',
                  header: 'Peran',
                  render: (u) => (
                    <PastelStatusPill
                      badge={{
                        label: u.role.toUpperCase(),
                        tone:
                          u.role === 'admin'
                            ? 'slate'
                            : u.role === 'guru'
                              ? 'emerald'
                              : 'sky',
                      }}
                    />
                  ),
                },
                {
                  id: 'identity',
                  header: 'Identitas & Kelas',
                  minWidthClass: 'min-w-[210px]',
                  render: (u) => {
                    const teacherAssigned =
                      u.role === 'guru' ? getUserAllowedExamClasses(u, globalConfig) : [];
                    return (
                      <div className="max-w-[240px]">
                        <p className="font-mono tabular-nums text-slate-700 truncate">
                          {u.identifier} · {u.departmentOrClass}
                        </p>
                        {u.role === 'guru' && (
                          <p
                            className={`text-[11px] truncate mt-0.5 ${
                              teacherAssigned.length > 0
                                ? 'text-emerald-700 font-semibold'
                                : 'text-amber-700 font-semibold'
                            }`}
                          >
                            {teacherAssigned.length > 0
                              ? teacherAssigned.join(', ')
                              : 'Belum ada kelas ditugaskan'}
                          </p>
                        )}
                      </div>
                    );
                  },
                },
                {
                  id: 'status',
                  header: 'Status',
                  render: (u) => (
                    <PastelStatusPill
                      badge={{
                        label: u.active ? 'Aktif' : 'Nonaktif',
                        tone: u.active ? 'emerald' : 'rose',
                      }}
                    />
                  ),
                },
              ]}
              desktopColumns={[
                {
                  id: 'user',
                  header: 'Pengguna',
                  render: (u) => (
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-slate-900">{u.name}</p>
                        {u.id === currentUserId && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                            Akun Anda
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-500">{u.email}</p>
                    </div>
                  ),
                },
                {
                  id: 'role',
                  header: 'Peran',
                  render: (u) => (
                    <PastelStatusPill
                      badge={{
                        label:
                          u.role === 'admin'
                            ? 'ADMIN'
                            : u.role === 'guru'
                              ? 'GURU'
                              : 'SISWA',
                        tone:
                          u.role === 'admin'
                            ? 'slate'
                            : u.role === 'guru'
                              ? 'emerald'
                              : 'sky',
                      }}
                    />
                  ),
                },
                {
                  id: 'identity',
                  header: 'Identitas & Kelas / Wewenang',
                  render: (u) => {
                    const teacherAssigned =
                      u.role === 'guru' ? getUserAllowedExamClasses(u, globalConfig) : [];
                    return (
                      <div>
                        <p className="text-xs font-mono tabular-nums text-slate-700">
                          {u.identifier}
                        </p>
                        <p className="text-xs text-slate-500">{u.departmentOrClass}</p>
                        {u.role === 'guru' && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {teacherAssigned.length > 0 ? (
                              teacherAssigned.map((cls) => (
                                <span
                                  key={`${u.id}-cls-${cls}`}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold"
                                >
                                  {cls}
                                </span>
                              ))
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                Belum ada kelas ditugaskan
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  },
                },
                {
                  id: 'status',
                  header: 'Status',
                  render: (u) => (
                    <PastelStatusPill
                      badge={{
                        label: u.active ? 'Aktif' : 'Nonaktif',
                        tone: u.active ? 'emerald' : 'rose',
                      }}
                    />
                  ),
                },
              ]}
              actions={[
                {
                  id: 'edit-recover-user',
                  label: 'Edit & Reset Sandi',
                  tooltip: 'Buka halaman edit profil, reset lupa sandi & buka kunci login',
                  icon: KeyRound,
                  tone: 'primary',
                  hidden: () => !onOpenUserEdit,
                  onClick: (u) => onOpenUserEdit?.(u.id),
                },
                {
                  id: 'assign-classes',
                  label: 'Atur Kelas Guru',
                  tooltip: 'Atur penugasan kelas guru',
                  icon: BookOpen,
                  tone: 'primary',
                  hidden: (u) => u.id === currentUserId || u.role !== 'guru',
                  onClick: (u) => handleOpenAssignModal(u),
                },
                {
                  id: 'deactivate-user',
                  label: 'Nonaktifkan Akun',
                  tooltip: 'Nonaktifkan akses login akun ini',
                  icon: UserX,
                  hidden: (u) => u.id === currentUserId || !u.active,
                  onClick: (u) => onToggleUserActive(u.id),
                },
                {
                  id: 'activate-user',
                  label: 'Aktifkan Akun',
                  tooltip: 'Aktifkan kembali akses login akun ini',
                  icon: UserCheck,
                  tone: 'primary',
                  hidden: (u) => u.id === currentUserId || u.active,
                  onClick: (u) => onToggleUserActive(u.id),
                },
                {
                  id: 'delete-user',
                  label: 'Hapus Pengguna',
                  tooltip: 'Hapus permanen akun pengguna',
                  icon: Trash2,
                  tone: 'danger',
                  hidden: (u) => u.id === currentUserId,
                  onClick: (u) => setDeleteConfirmUser(u),
                },
              ]}
            />
        )}
      </div>

      <PaginationBar
        currentPage={currentPage}
        totalItems={filteredUsers.length}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        itemLabel="pengguna"
        className="mt-4"
      />

      {/* Manage Official School Classes Modal (Admin Only) */}
      <AnimatedModal
        open={showManageClassesModal}
        onClose={() => setShowManageClassesModal(false)}
        maxWidthClass="max-w-lg"
        ariaLabel="Kelola Daftar Kelas Resmi"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div>
            <h3 className="font-bold text-slate-900">Kelola Daftar Kelas Resmi</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Kelas di bawah menjadi acuan penugasan Guru dan pemilihan peserta ujian.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowManageClassesModal(false)}
            aria-label="Tutup modal"
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveManagedClasses} className="p-6 space-y-4 overflow-y-auto">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newClassInput}
              onChange={(e) => setNewClassInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddManagedClass();
                }
              }}
              placeholder="Tambah kelas resmi, mis: XII IPS 3..."
              className="flex-1 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 text-sm bg-slate-50 focus:bg-white focus:border-indigo-600 outline-none"
            />
            <button
              type="button"
              onClick={handleAddManagedClass}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah</span>
            </button>
          </div>

          {manageClassesError && (
            <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {manageClassesError}
            </p>
          )}

          <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto p-3 rounded-xl bg-slate-50 border border-slate-200">
            {draftManagedClasses.map((cls) => (
              <span
                key={`managed-${cls}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs font-semibold text-slate-800"
              >
                <span>{cls}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveManagedClass(cls)}
                  className="text-slate-400 hover:text-red-600"
                  title={`Hapus ${cls}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowManageClassesModal(false)}
              className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              Simpan Daftar Kelas
            </button>
          </div>
        </form>
      </AnimatedModal>

      {/* Assign Teacher Classes Modal (Admin Only) */}
      <AnimatedModal
        open={Boolean(assignTargetUser)}
        onClose={() => !isSavingAssignment && setAssignTargetUser(null)}
        maxWidthClass="max-w-lg"
        ariaLabel="Atur Penugasan Kelas Guru"
      >
        {assignTargetUser && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-slate-900">Atur Penugasan Kelas Guru</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {assignTargetUser.name} ({assignTargetUser.departmentOrClass})
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingAssignment}
                onClick={() => setAssignTargetUser(null)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTeacherClasses} className="p-6 space-y-4 overflow-y-auto">
              <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-900">
                Guru hanya dapat membuat paket ujian dan memilih kelas peserta dari daftar kelas yang Anda tugaskan di sini.
              </div>

              <MultiClassSelector
                selectedClasses={draftTeacherClasses}
                availableClasses={managedClasses}
                allowCustomInput={false}
                allowEmptySelection={true}
                onChange={setDraftTeacherClasses}
                emptyMessage="Daftar kelas resmi belum tersedia. Tambahkan kelas melalui menu Kelola Daftar Kelas terlebih dahulu."
              />

              {assignError && (
                <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {assignError}
                </p>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingAssignment}
                  onClick={() => setAssignTargetUser(null)}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingAssignment}
                  aria-busy={isSavingAssignment}
                  className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
                >
                  {isSavingAssignment ? 'Menyimpan...' : 'Simpan Penugasan'}
                </button>
              </div>
            </form>
          </>
        )}
      </AnimatedModal>

      {/* Create User Modal */}
      <AnimatedModal
        open={showCreateModal}
        onClose={() => {
          if (!isCreating) setShowCreateModal(false);
        }}
        closeOnBackdrop={!isCreating}
        maxWidthClass="max-w-md"
        ariaLabel="Tambah Akun Baru"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <h3 className="font-bold text-slate-900">Tambah Akun Baru</h3>
          <button
            type="button"
            onClick={() => setShowCreateModal(false)}
            disabled={isCreating}
            aria-label="Tutup modal"
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleCreateSubmit(e)} className="p-6 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Peran Akun</label>
            <AnimatedDropdown<UserRole>
              fullWidth
              value={newRole}
              options={CREATE_USER_ROLE_OPTIONS}
              ariaLabel="Peran Akun"
              buttonClassName="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-semibold text-slate-900"
              onChange={(val) => {
                setNewRole(val);
                if (val === 'siswa') {
                  setNewDept((prev) =>
                    managedClasses.some((c) => c.toLowerCase() === prev.trim().toLowerCase())
                      ? prev
                      : managedClasses[0] ?? '',
                  );
                } else {
                  setNewDept('');
                }
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Nama Lengkap</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Contoh: Ahmad Fauzi"
              className="w-full min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 text-sm focus:border-indigo-600 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Email Login</label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="ahmad@auraexam.sch.id"
              className="w-full min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 text-sm focus:border-indigo-600 outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {newRole === 'siswa' ? 'NISN' : newRole === 'guru' ? 'NIP' : 'Kode Staf'}
              </label>
              <input
                type="text"
                required
                value={newIdentifier}
                onChange={(e) => setNewIdentifier(e.target.value)}
                placeholder={newRole === 'siswa' ? 'NISN 007...' : 'NIP 199...'}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 text-sm focus:border-indigo-600 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {newRole === 'siswa' ? 'Kelas' : 'Mapel / Unit'}
              </label>
              {newRole === 'siswa' && managedClasses.length > 0 ? (
                <select
                  value={
                    managedClasses.some((c) => c.toLowerCase() === newDept.trim().toLowerCase())
                      ? newDept
                      : managedClasses[0]
                  }
                  onChange={(e) => setNewDept(e.target.value)}
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:border-indigo-600 outline-none"
                >
                  {managedClasses.map((cls) => (
                    <option key={`opt-${cls}`} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={newDept}
                  onChange={(e) => setNewDept(e.target.value)}
                  placeholder={newRole === 'siswa' ? 'XII IPA 1' : 'Fisika'}
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 text-sm focus:border-indigo-600 outline-none"
                />
              )}
            </div>
          </div>

          {newRole === 'guru' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Penugasan Kelas Guru (Opsional, Dapat Diatur Nanti)
              </label>
              <MultiClassSelector
                compact
                selectedClasses={newTeacherClasses}
                availableClasses={managedClasses}
                allowCustomInput={false}
                allowEmptySelection={true}
                onChange={setNewTeacherClasses}
              />
            </div>
          )}

          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 leading-relaxed flex items-start gap-2.5">
            <KeyRound className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Server membuat <strong>kata sandi sementara acak</strong> secara otomatis. Kata sandi akan ditampilkan sekali setelah akun tersimpan dan pengguna wajib menggantinya saat login pertama.
            </span>
          </div>

          {createError && (
            <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
              {createError}
            </p>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateModal(false)}
              disabled={isCreating}
              className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isCreating}
              aria-busy={isCreating}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold"
            >
              {isCreating ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isCreating ? 'Menyimpan...' : 'Simpan Pengguna'}</span>
            </button>
          </div>
        </form>
      </AnimatedModal>

      {/* One-Time Temporary Password Result Modal */}
      <AnimatedModal
        open={Boolean(createdAccountInfo)}
        onClose={() => setCreatedAccountInfo(null)}
        maxWidthClass="max-w-md"
        ariaLabel="Kata Sandi Sementara Akun Baru"
      >
        {createdAccountInfo && (
          <div className="p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900">Akun Berhasil Dibuat</h3>
                <p className="text-xs text-slate-600 mt-0.5 break-all">
                  {createdAccountInfo.name} &middot; {createdAccountInfo.email}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Kata Sandi Sementara
              </p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="font-mono text-lg font-bold text-slate-900 select-all break-all">
                  {createdAccountInfo.temporaryPassword}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCreatedPassword()}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{copiedCreatedPassword ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3 leading-relaxed">
              Simpan kata sandi ini sekarang — kata sandi <strong>tidak akan ditampilkan lagi</strong> setelah jendela ditutup. Pengguna akan dipaksa mengganti kata sandi saat login pertama.
            </p>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setCreatedAccountInfo(null)}
                className="px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
              >
                Selesai
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>

      {/* Lazy-Loaded Bulk Import Users Modal */}
      {showImportModal && (
        <Suspense fallback={null}>
          <AdminBulkImportModal
            open={showImportModal}
            users={users}
            onClose={() => setShowImportModal(false)}
            onCreateUsersBatch={onCreateUsersBatch}
            onShowToast={onShowToast}
          />
        </Suspense>
      )}

      {/* Confirm Delete User Modal */}
      <AnimatedModal
        open={Boolean(deleteConfirmUser)}
        onClose={() => setDeleteConfirmUser(null)}
        maxWidthClass="max-w-sm"
        panelClassName="bg-white rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/10 overflow-hidden p-6 space-y-4"
        ariaLabel="Hapus Permanen Pengguna"
      >
        {deleteConfirmUser && (
          <>
            <h3 className="font-bold text-slate-900 text-sm">Hapus Permanen Pengguna?</h3>
            <p className="text-xs text-slate-600">
              Akun <span className="font-bold text-slate-900">{deleteConfirmUser.name}</span> ({deleteConfirmUser.email}) akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmUser(null)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetUser = deleteConfirmUser;
                  setDeleteConfirmUser(null);
                  void Promise.resolve(onDeleteUser(targetUser.id)).then((res) => {
                    if (res && res.ok === false) {
                      onShowToast('error' in res ? res.error : 'Gagal menghapus akun.');
                    } else {
                      onShowToast(`Akun ${targetUser.name} berhasil dihapus.`);
                    }
                  });
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
              >
                Ya, Hapus
              </button>
            </div>
          </>
        )}
      </AnimatedModal>
    </>
  );
});

export default AdminUsersPanel;
