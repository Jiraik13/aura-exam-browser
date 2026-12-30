import React, { memo, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  BadgeCheck,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import { UserAccount } from "../types";
import {
  getTeacherSubjects,
  normalizeSubjectName,
} from "../utils/examSchedule";
import {
  formatBytesCompact,
  processAvatarImageFile,
} from "../utils/questionImage";
import { OptimizedImage } from "./ui/OptimizedImage";

interface ProfilePageProps {
  user: UserAccount;
  onUpdateProfile: (params: {
    name: string;
    email: string;
    avatarUrl?: string | null;
  }) => Promise<{ ok: true; user: UserAccount } | { ok: false; error: string }>;
  onUpdateTeacherSubjects?: (
    additionalSubjects: string[],
  ) => Promise<
    { ok: true; additionalSubjects: string[] } | { ok: false; error: string }
  >;
  onUploadAvatar: (
    compressedDataUrl: string,
  ) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteAvatar: () => Promise<{ ok: true } | { ok: false; error: string }>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatDateId(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export const ProfilePage = memo(function ProfilePage({
  user,
  onUpdateProfile,
  onUpdateTeacherSubjects,
  onUploadAvatar,
  onDeleteAvatar,
  onChangePassword,
}: ProfilePageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Personal info form state
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Teacher additional subjects state
  const [newSubjectInput, setNewSubjectInput] = useState("");
  const [subjectsSaving, setSubjectsSaving] = useState(false);
  const [subjectsNotice, setSubjectsNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Avatar state
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setName(user.name);
    setEmail(user.email);
  }, [user.id, user.name, user.email]);

  const teacherSubjects = getTeacherSubjects(user);

  const derivedUsername =
    user.username?.trim() ||
    (user.email.includes("@")
      ? user.email.split("@")[0]
      : user.identifier.toLowerCase());

  const isAdmin = user.role === "admin";
  const roleLabel = isAdmin ? "Administrator" : "Guru / Pengawas";
  const roleBadgeClass = isAdmin
    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
    : "bg-emerald-50 text-emerald-700 border-emerald-200";
  const accentBtnClass = isAdmin
    ? "bg-slate-900 hover:bg-slate-800"
    : "bg-emerald-700 hover:bg-emerald-800";
  const inputFocusClass = isAdmin
    ? "focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/10"
    : "focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10";

  const hasProfileChanges =
    name.trim() !== user.name.trim() ||
    email.trim().toLowerCase() !== user.email.trim().toLowerCase();

  const handleAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setAvatarNotice(null);
    setAvatarBusy(true);
    try {
      const processed = await processAvatarImageFile(file);
      const res = await onUploadAvatar(processed.dataUrl);
      if (res.ok === false) {
        setAvatarNotice({
          type: "error",
          text: "error" in res ? res.error : "Gagal memperbarui foto profil.",
        });
        return;
      }
      setAvatarNotice({
        type: "success",
        text: `Foto profil diperbarui (${processed.width}×${processed.height} • ${formatBytesCompact(processed.compressedBytes)}).`,
      });
    } catch (err) {
      setAvatarNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal memproses foto profil.",
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user.avatarUrl || avatarBusy) return;
    setAvatarNotice(null);
    setAvatarBusy(true);
    try {
      const res = await onDeleteAvatar();
      if (res.ok === false) {
        setAvatarNotice({
          type: "error",
          text: "error" in res ? res.error : "Gagal menghapus foto profil.",
        });
        return;
      }
      setAvatarNotice({
        type: "success",
        text: "Foto profil berhasil dihapus.",
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileSaving) return;
    setProfileNotice(null);

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanName.length < 2) {
      setProfileNotice({
        type: "error",
        text: "Nama lengkap minimal 2 karakter.",
      });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setProfileNotice({
        type: "error",
        text: "Masukkan alamat email yang valid.",
      });
      return;
    }

    setProfileSaving(true);
    try {
      const res = await onUpdateProfile({ name: cleanName, email: cleanEmail });
      if (res.ok === false) {
        setProfileNotice({
          type: "error",
          text:
            "error" in res ? res.error : "Gagal memperbarui informasi profil.",
        });
        return;
      }
      setProfileNotice({
        type: "success",
        text: "Informasi profil berhasil disimpan.",
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleCancelProfile = () => {
    setName(user.name);
    setEmail(user.email);
    setProfileNotice(null);
  };

  const handleAddTeacherSubject = async () => {
    if (!onUpdateTeacherSubjects || subjectsSaving) return;
    setSubjectsNotice(null);
    const clean = normalizeSubjectName(newSubjectInput);
    if (clean.length < 2) {
      setSubjectsNotice({
        type: "error",
        text: "Nama mata pelajaran minimal 2 karakter.",
      });
      return;
    }
    if (
      teacherSubjects.allSubjects.some(
        (s) => s.toLowerCase() === clean.toLowerCase(),
      )
    ) {
      setSubjectsNotice({
        type: "error",
        text: `Mata pelajaran "${clean}" sudah terdaftar pada akun Anda.`,
      });
      return;
    }
    if (teacherSubjects.additionalSubjects.length >= 10) {
      setSubjectsNotice({
        type: "error",
        text: "Maksimal 10 mata pelajaran tambahan yang dapat ditambahkan.",
      });
      return;
    }
    setSubjectsSaving(true);
    try {
      const next = [...teacherSubjects.additionalSubjects, clean];
      const res = await onUpdateTeacherSubjects(next);
      if (res.ok === false) {
        setSubjectsNotice({
          type: "error",
          text:
            "error" in res ? res.error : "Gagal menambahkan mata pelajaran.",
        });
        return;
      }
      setNewSubjectInput("");
      setSubjectsNotice({
        type: "success",
        text: `Mata pelajaran "${clean}" berhasil ditambahkan.`,
      });
    } finally {
      setSubjectsSaving(false);
    }
  };

  const handleRemoveTeacherSubject = async (subjectToRemove: string) => {
    if (!onUpdateTeacherSubjects || subjectsSaving) return;
    setSubjectsNotice(null);
    setSubjectsSaving(true);
    try {
      const next = teacherSubjects.additionalSubjects.filter(
        (s) => s.toLowerCase() !== subjectToRemove.toLowerCase(),
      );
      const res = await onUpdateTeacherSubjects(next);
      if (res.ok === false) {
        setSubjectsNotice({
          type: "error",
          text: "error" in res ? res.error : "Gagal menghapus mata pelajaran.",
        });
        return;
      }
      setSubjectsNotice({
        type: "success",
        text: `Mata pelajaran "${subjectToRemove}" dihapus dari daftar tambahan.`,
      });
    } finally {
      setSubjectsSaving(false);
    }
  };

  const passwordTooShort = newPassword.length > 0 && newPassword.length < 8;
  const passwordMismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordSaving) return;
    setPasswordNotice(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordNotice({
        type: "error",
        text: "Harap lengkapi password lama, password baru, dan konfirmasi password.",
      });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordNotice({
        type: "error",
        text: "Password baru minimal harus terdiri dari 8 karakter.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice({
        type: "error",
        text: "Konfirmasi password baru tidak sesuai.",
      });
      return;
    }

    setPasswordSaving(true);
    try {
      const res = await onChangePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (res.ok === false) {
        setPasswordNotice({
          type: "error",
          text: "error" in res ? res.error : "Gagal mengubah password.",
        });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice({
        type: "success",
        text: res.message,
      });
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleCancelPassword = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordNotice(null);
  };

  return (
    <div className="space-y-6 w-full max-w-full min-w-0">
      {/* 1. Identitas Pengguna */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 w-full max-w-full min-w-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5 min-w-0 flex-1">
            <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0">
              {user.avatarUrl ? (
                <OptimizedImage
                  src={user.avatarUrl}
                  alt={`Foto profil ${user.name}`}
                  width={96}
                  height={96}
                  priority
                  wrapperClassName="w-full h-full rounded-xl border border-slate-200 bg-slate-100"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className={`w-full h-full rounded-xl flex items-center justify-center text-2xl font-bold tracking-tight border border-slate-200 ${
                    isAdmin
                      ? "bg-slate-900 text-white"
                      : "bg-emerald-700 text-white"
                  }`}
                >
                  {getInitials(user.name)}
                </div>
              )}

              <button
                type="button"
                disabled={avatarBusy}
                aria-busy={avatarBusy}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Ubah foto profil"
                title="Ganti foto profil"
                className="absolute -bottom-1.5 -right-1.5 min-w-[34px] min-h-[34px] p-1.5 rounded-lg bg-white border border-slate-200 shadow-sm text-slate-700 hover:text-slate-900 hover:border-slate-300 transition-colors disabled:opacity-50"
              >
                {avatarBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>
            </div>

            <div className="min-w-0 w-full space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight min-w-0 max-w-full break-words">
                  {user.name}
                </h1>
                <span
                  className={`inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border shrink-0 ${roleBadgeClass}`}
                >
                  <Shield className="w-3 h-3 shrink-0" />
                  <span className="truncate">{roleLabel}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 min-w-0">
                <span className="inline-flex items-center gap-1.5 font-mono min-w-0 max-w-full">
                  <UserIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="min-w-0 break-all">@{derivedUsername}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="min-w-0 break-all">{user.email}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-0.5 min-w-0">
                <span className="inline-flex items-center gap-1 font-mono min-w-0 max-w-full">
                  <BadgeCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="min-w-0 break-all">
                    {user.identifier} • {user.departmentOrClass}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 min-w-0 max-w-full">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="min-w-0 break-words">Terdaftar: {formatDateId(user.createdAt)}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleAvatarSelected(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={avatarBusy}
              aria-busy={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-50"
            >
              <Camera className="w-4 h-4 text-slate-500" />
              <span>{user.avatarUrl ? "Ganti Foto" : "Upload Foto"}</span>
            </button>
            {user.avatarUrl && (
              <button
                type="button"
                disabled={avatarBusy}
                aria-busy={avatarBusy}
                onClick={() => void handleRemoveAvatar()}
                className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus Foto</span>
              </button>
            )}
          </div>
        </div>

        <AnimatePresence>
          {avatarNotice && (
            <motion.div
              key="avatar-notice"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              role="status"
              className={`mt-4 p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 min-w-0 ${
                avatarNotice.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {avatarNotice.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="min-w-0 break-words">{avatarNotice.text}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start min-w-0 w-full max-w-full">
        {/* 2. Formulir Informasi Pribadi */}
        <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5 min-w-0 w-full max-w-full">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-base font-bold text-slate-900">
              Informasi Pribadi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Perbarui nama tampilan dan alamat email akun Anda sendiri.
            </p>
          </div>

          <AnimatePresence>
            {profileNotice && (
              <motion.div
                key="profile-notice"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                role="status"
                className={`p-3.5 rounded-lg border text-xs font-semibold flex items-start gap-2 min-w-0 ${
                  profileNotice.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-rose-50 border-rose-200 text-rose-700"
                }`}
              >
                {profileNotice.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="min-w-0 break-words">{profileNotice.text}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="space-y-4 min-w-0"
          >
            <div>
              <label
                htmlFor="profile-name"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Nama Lengkap
              </label>
              <input
                id="profile-name"
                type="text"
                required
                minLength={2}
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama lengkap beserta gelar"
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white outline-none text-sm text-slate-900 ${inputFocusClass}`}
              />
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Alamat Email
              </label>
              <input
                id="profile-email"
                type="email"
                required
                maxLength={190}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@sekolah.sch.id"
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white outline-none text-sm text-slate-900 ${inputFocusClass}`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 min-w-0">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Username (Read-Only)
                </label>
                <div className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono font-semibold text-slate-600 flex items-center min-w-0 break-all">
                  @{derivedUsername}
                </div>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Role & Hak Akses
                </label>
                <div className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-between gap-2 min-w-0">
                  <span className="min-w-0 break-words">{roleLabel}</span>
                  <Shield className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  ID / NIP
                </label>
                <div className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-600 flex items-center min-w-0 break-all">
                  {user.identifier}
                </div>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  {user.role === "guru"
                    ? "Mata Pelajaran Utama"
                    : "Unit / Mata Pelajaran"}
                </label>
                <div className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 font-semibold flex items-center min-w-0 break-words">
                  {user.departmentOrClass}
                </div>
              </div>
            </div>

            {user.role === "guru" && (
              <div className="p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40 space-y-3 min-w-0 max-w-full">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5 min-w-0">
                      <BookOpen className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="min-w-0 break-words">
                        Mata Pelajaran Tambahan (Jika Mengajar ≥ 2 Mapel)
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Tambahkan mata pelajaran lain yang Anda ampu agar tersedia
                      saat membuat atau mengubah paket ujian.
                    </p>
                  </div>
                </div>

                {subjectsNotice && (
                  <div
                    role="status"
                    className={`p-2.5 rounded-lg border text-[11px] font-semibold flex items-start gap-1.5 min-w-0 ${
                      subjectsNotice.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                        : "bg-red-50 border-red-200 text-red-700"
                    }`}
                  >
                    {subjectsNotice.type === "success" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span className="min-w-0 break-words">{subjectsNotice.text}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1 max-w-full px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold">
                    <span className="min-w-0 break-words">Utama: {teacherSubjects.primarySubject}</span>
                  </span>
                  {teacherSubjects.additionalSubjects.map((subj) => (
                    <span
                      key={`profile-subj-${subj}`}
                      className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-800 text-[11px] font-bold"
                    >
                      <span className="min-w-0 break-words">{subj}</span>
                      {onUpdateTeacherSubjects && (
                        <button
                          type="button"
                          disabled={subjectsSaving}
                          aria-busy={subjectsSaving}
                          onClick={() => void handleRemoveTeacherSubject(subj)}
                          aria-label={`Hapus mata pelajaran ${subj}`}
                          className="p-0.5 rounded hover:bg-emerald-100 text-emerald-600 hover:text-red-600 disabled:opacity-40"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {teacherSubjects.additionalSubjects.length === 0 && (
                    <span className="text-[11px] text-slate-500 italic">
                      Belum ada mata pelajaran tambahan.
                    </span>
                  )}
                </div>

                {onUpdateTeacherSubjects && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={newSubjectInput}
                      maxLength={80}
                      onChange={(e) => setNewSubjectInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleAddTeacherSubject();
                        }
                      }}
                      placeholder="Contoh: Pemrograman Web, Matematika..."
                      className="w-full min-w-0 flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-white focus:border-emerald-600 outline-none text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={subjectsSaving || !newSubjectInput.trim()}
                      aria-busy={subjectsSaving}
                      onClick={() => void handleAddTeacherSubject()}
                      className="min-h-[40px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                    >
                      {subjectsSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>Tambah Mapel</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={profileSaving || !hasProfileChanges}
                onClick={handleCancelProfile}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Batal</span>
              </button>
              <button
                type="submit"
                disabled={profileSaving || !hasProfileChanges}
                aria-busy={profileSaving}
                className={`min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg text-white text-xs font-semibold disabled:opacity-45 transition-colors ${accentBtnClass}`}
              >
                {profileSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>
                  {profileSaving ? "Menyimpan..." : "Simpan Perubahan"}
                </span>
              </button>
            </div>
          </form>
        </section>

        {/* 3. Formulir Perubahan Password */}
        <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5 min-w-0 w-full max-w-full">
          <div className="border-b border-slate-100 pb-4 flex items-start justify-between gap-3 min-w-0">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2 min-w-0">
                <KeyRound
                  className={`w-4 h-4 shrink-0 ${isAdmin ? "text-indigo-600" : "text-emerald-700"}`}
                />
                <span className="min-w-0 break-words">Ubah Password</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Minimal 8 karakter dan disimpan terenkripsi dengan bcrypt.
              </p>
            </div>
          </div>

          <AnimatePresence>
            {passwordNotice && (
              <motion.div
                key="password-notice"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                role="status"
                className={`p-3.5 rounded-lg border text-xs font-semibold flex items-start gap-2 min-w-0 ${
                  passwordNotice.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-rose-50 border-rose-200 text-rose-700"
                }`}
              >
                {passwordNotice.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="min-w-0 break-words">{passwordNotice.text}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <form
            onSubmit={(e) => void handleSavePassword(e)}
            className="space-y-4 min-w-0"
          >
            <div>
              <label
                htmlFor="profile-current-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Password Lama
              </label>
              <div className="relative">
                <input
                  id="profile-current-password"
                  type={showCurrentPass ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Masukkan password saat ini"
                  className={`w-full min-h-[42px] pl-3.5 pr-11 py-2 rounded-lg border border-slate-200 bg-white outline-none text-sm ${inputFocusClass}`}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPass((v) => !v)}
                  aria-label={
                    showCurrentPass
                      ? "Sembunyikan password lama"
                      : "Lihat password lama"
                  }
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showCurrentPass ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="profile-new-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Password Baru
              </label>
              <div className="relative">
                <input
                  id="profile-new-password"
                  type={showNewPass ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className={`w-full min-h-[42px] pl-3.5 pr-11 py-2 rounded-lg border bg-white outline-none text-sm ${
                    passwordTooShort
                      ? "border-amber-400 focus:border-amber-500"
                      : `border-slate-200 ${inputFocusClass}`
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((v) => !v)}
                  aria-label={
                    showNewPass
                      ? "Sembunyikan password baru"
                      : "Lihat password baru"
                  }
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showNewPass ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {passwordTooShort && (
                <p className="text-[11px] font-semibold text-amber-600 mt-1">
                  Password baru minimal 8 karakter ({newPassword.length}/8).
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="profile-confirm-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Konfirmasi Password Baru
              </label>
              <div className="relative">
                <input
                  id="profile-confirm-password"
                  type={showConfirmPass ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password baru"
                  className={`w-full min-h-[42px] pl-3.5 pr-11 py-2 rounded-lg border bg-white outline-none text-sm ${
                    passwordMismatch
                      ? "border-rose-400 focus:border-rose-500"
                      : `border-slate-200 ${inputFocusClass}`
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPass((v) => !v)}
                  aria-label={
                    showConfirmPass
                      ? "Sembunyikan konfirmasi password"
                      : "Lihat konfirmasi password"
                  }
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showConfirmPass ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {passwordMismatch && (
                <p className="text-[11px] font-semibold text-rose-600 mt-1">
                  Konfirmasi password baru belum cocok.
                </p>
              )}
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={
                  passwordSaving ||
                  (!currentPassword && !newPassword && !confirmPassword)
                }
                onClick={handleCancelPassword}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Batal</span>
              </button>
              <button
                type="submit"
                disabled={passwordSaving}
                aria-busy={passwordSaving}
                className={`min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg text-white text-xs font-semibold disabled:opacity-45 transition-colors ${accentBtnClass}`}
              >
                {passwordSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                <span>
                  {passwordSaving ? "Memperbarui..." : "Simpan Perubahan"}
                </span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
});
