import React, {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  Gauge,
  KeyRound,
  Monitor,
  Settings,
  Unlock,
  UserCog,
  Users,
  X,
} from "lucide-react";
import {
  CreateUserResult,
  CreateUsersBatchResult,
  DatabaseStatus,
} from "../store/useExamStore";
import {
  AdminManagedUserDetail,
  AdminPasswordResetResult,
  AdminUserUpdatePayload,
  AdminUserUpdateResult,
  AuditLogEntry,
  Exam,
  ExamAttempt,
  ExamStatus,
  GlobalSecurityConfig,
  PaginatedQuestionsResult,
  Question,
  QuestionDetailResult,
  QuestionType,
  ServerTrafficTelemetry,
  UserAccount,
  UserLoginSession,
  UserRole,
} from "../types";
import type { BackupArchive } from "../utils/backupData";
import { getExamQuestionCount } from "../utils/questionMeta";
import { getUrlSearchParam, syncUrlViewParams } from "../utils/urlViewSync";
import { HeaderNotificationItem, QuickSearchItem } from "./AppHeader";
import { AppSidebarLayout, SidebarGroup } from "./AppSidebarLayout";
import {
  AdminStatsSummary,
  AdminTab,
  StudentActivityItem,
  StudentMonitorFilter,
  StudentMonitorStats,
} from "./admin/adminTypes";
import { AnimatedModal } from "./ui/AnimatedModal";
import { SyncStatusBanner } from "./ui/LoadingIndicator";
import { ViewSkeleton, ViewSkeletonVariant } from "./ui/ViewSkeleton";

const loadAdminOverviewPanel = () => import("./admin/AdminOverviewPanel");
const loadAdminStudentMonitorPanel = () =>
  import("./admin/AdminStudentMonitorPanel");
const loadAdminSessionResetPanel = () =>
  import("./admin/AdminSessionResetPanel");
const loadAdminTrafficPanel = () => import("./admin/AdminTrafficPanel");
const loadAdminUsersPanel = () => import("./admin/AdminUsersPanel");
const loadAdminUserEditPage = () =>
  import("./admin/AdminUserEditPage").then((m) => ({
    default: m.AdminUserEditPage,
  }));
const loadAdminSecurityPanel = () => import("./admin/AdminSecurityPanel");
const loadAdminAuditPanel = () => import("./admin/AdminAuditPanel");
const loadAdminDatabasePanel = () => import("./admin/AdminDatabasePanel");
const loadTeacherAnalyticsPanel = () =>
  import("./teacher/TeacherAnalyticsPanel").then((m) => ({
    default: m.TeacherAnalyticsPanel,
  }));
const loadProfilePage = () =>
  import("./ProfilePage").then((m) => ({ default: m.ProfilePage }));

const AdminOverviewPanel = lazy(loadAdminOverviewPanel);
const AdminStudentMonitorPanel = lazy(loadAdminStudentMonitorPanel);
const AdminSessionResetPanel = lazy(loadAdminSessionResetPanel);
const AdminTrafficPanel = lazy(loadAdminTrafficPanel);
const AdminUsersPanel = lazy(loadAdminUsersPanel);
const AdminUserEditPage = lazy(loadAdminUserEditPage);
const AdminSecurityPanel = lazy(loadAdminSecurityPanel);
const AdminAuditPanel = lazy(loadAdminAuditPanel);
const AdminDatabasePanel = lazy(loadAdminDatabasePanel);
const TeacherAnalyticsPanel = lazy(loadTeacherAnalyticsPanel);
const ProfilePage = lazy(loadProfilePage);

interface AdminDashboardProps {
  currentUser: UserAccount;
  users: UserAccount[];
  exams: Exam[];
  attempts: ExamAttempt[];
  auditLogs: AuditLogEntry[];
  userSessions: UserLoginSession[];
  globalConfig: GlobalSecurityConfig;
  dbStatus: DatabaseStatus;
  isRefreshing?: boolean;
  isLoadingData?: boolean;
  onSyncMysql: () => Promise<void>;
  onLogout: () => void;
  onCreateUser: (
    payload: Omit<UserAccount, "id" | "createdAt" | "active">,
  ) => Promise<CreateUserResult>;
  onCreateUsersBatch: (
    payloads: Array<Omit<UserAccount, "id" | "createdAt" | "active">>,
  ) => Promise<CreateUsersBatchResult>;
  onUpdateTeacherAssignedClasses: (
    userId: string,
    assignedClasses: string[],
  ) => Promise<
    { ok: true; assignedClasses: string[] } | { ok: false; error: string }
  >;
  onToggleUserActive: (userId: string) => void;
  onDeleteUser: (
    userId: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }> | void;
  onUpdateExam: (examId: string, patch: Partial<Exam>) => void;
  onUpdateExamStatus: (examId: string, status: ExamStatus) => void;
  onAddQuestion: (
    examId: string,
    question: Omit<Question, "id">,
  ) => Promise<void>;
  onUpdateQuestion: (examId: string, question: Question) => Promise<void>;
  onToggleQuestionStatus: (
    examId: string,
    questionId: string,
    active: boolean,
  ) => Promise<void>;
  onDeleteQuestion: (examId: string, questionId: string) => Promise<void>;
  onAddQuestionsBatch: (
    examId: string,
    questions: Omit<Question, "id">[],
    sourceLabel?: string,
  ) => Promise<void>;
  onCopyQuestionsFromExam: (
    sourceExamId: string,
    targetExamId: string,
    questionIds: string[],
    sourceLabel?: string,
  ) => Promise<{ copiedCount: number }>;
  onFetchQuestionsPage: (
    examId: string,
    params: {
      page: number;
      pageSize: number;
      search?: string;
      type?: "all" | QuestionType;
      status?: "all" | "active" | "inactive";
      force?: boolean;
    },
  ) => Promise<PaginatedQuestionsResult>;
  onFetchQuestionDetail: (
    examId: string,
    questionId: string,
    force?: boolean,
  ) => Promise<QuestionDetailResult | null>;
  onEnsureExamQuestions: (
    examId: string,
    force?: boolean,
  ) => Promise<Question[]>;
  onUploadQuestionMedia: (params: {
    examId: string;
    slot: string;
    compressedDataUrl: string;
    previousUrl?: string;
  }) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteQuestionMedia: (examId: string, url?: string | null) => Promise<void>;
  onUpdateGlobalConfig: (patch: Partial<GlobalSecurityConfig>) => void;
  onUnlockAttempt: (attemptId: string) => void;
  onDownloadBackupJson: () => Promise<{
    ok: boolean;
    filename?: string;
    error?: string;
  }>;
  onDownloadBackupSql: () => Promise<{
    ok: boolean;
    filename?: string;
    error?: string;
  }>;
  onRestoreBackup: (
    archive: BackupArchive,
    mode: "merge" | "replace",
  ) => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
    restoredCredentials?: Array<{
      id: string;
      name: string;
      email: string;
      temporaryPassword: string;
    }>;
  }>;
  onFetchTrafficTelemetry: (force?: boolean) => Promise<{
    ok: boolean;
    mode: "mysql";
    telemetry?: ServerTrafficTelemetry;
    error?: string;
  }>;
  onUpdateProfile: (params: {
    name: string;
    email: string;
    avatarUrl?: string | null;
  }) => Promise<{ ok: true; user: UserAccount } | { ok: false; error: string }>;
  onUploadAvatar: (
    compressedDataUrl: string,
  ) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteAvatar: () => Promise<{ ok: true } | { ok: false; error: string }>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
  onFetchAdminUsers: (params?: {
    search?: string;
    role?: "all" | UserRole;
  }) => Promise<
    { ok: true; users: AdminManagedUserDetail[] } | { ok: false; error: string }
  >;
  onFetchAdminUserDetail: (
    userId: string,
  ) => Promise<
    { ok: true; user: AdminManagedUserDetail } | { ok: false; error: string }
  >;
  onAdminUpdateUser: (
    userId: string,
    payload: AdminUserUpdatePayload,
  ) => Promise<AdminUserUpdateResult>;
  onAdminResetUserPassword: (
    userId: string,
    params: { newPassword: string; mustChangePassword: boolean },
  ) => Promise<AdminPasswordResetResult>;
  onAdminUnlockUserRateLimit: (
    userId: string,
  ) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
  onAdminResetUserSessions: (
    userId: string,
  ) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
}

const ACTIVE_TAB_LABEL_MAP: Record<AdminTab, string> = {
  overview: "Ringkasan Sistem",
  student_monitor: "Siswa Login & Ujian",
  session_reset: "Reset Sesi & Peringatan",
  score_recap: "Rekap Nilai Ujian",
  question_analysis: "Analisis Soal",
  traffic: "Trafik & Kontrol Beban",
  users: "Manajemen Pengguna",
  user_edit: "Edit & Reset Akun",
  security: "Ujian & Kebijakan Global",
  audit: "Log Audit Keamanan",
  database: "Database & Backup",
  profile: "Profil Saya",
};

const ACTIVE_TAB_CATEGORY_MAP: Record<AdminTab, string> = {
  overview: "Utama",
  student_monitor: "Utama",
  security: "Akademik / Bank Soal",
  session_reset: "Akademik / Bank Soal",
  score_recap: "Monitoring & Nilai",
  question_analysis: "Monitoring & Nilai",
  users: "Monitoring & Nilai",
  user_edit: "Monitoring & Nilai",
  audit: "Monitoring & Nilai",
  database: "Monitoring & Nilai",
  traffic: "Pengaturan",
  profile: "Pengaturan",
};

const ADMIN_TAB_SKELETON_MAP: Record<AdminTab, ViewSkeletonVariant> = {
  overview: "dashboard",
  student_monitor: "table",
  session_reset: "table",
  score_recap: "table",
  question_analysis: "questions",
  traffic: "traffic",
  users: "table",
  user_edit: "user_edit",
  security: "cards",
  audit: "table",
  database: "dashboard",
  profile: "form",
};

export const AdminDashboard = memo(function AdminDashboard({
  currentUser,
  users,
  exams,
  attempts,
  auditLogs,
  userSessions,
  globalConfig,
  dbStatus,
  isRefreshing = false,
  isLoadingData = false,
  onSyncMysql,
  onLogout,
  onCreateUser,
  onCreateUsersBatch,
  onUpdateTeacherAssignedClasses,
  onToggleUserActive,
  onDeleteUser,
  onUpdateExam,
  onUpdateExamStatus,
  onAddQuestion,
  onUpdateQuestion,
  onToggleQuestionStatus,
  onDeleteQuestion,
  onAddQuestionsBatch,
  onCopyQuestionsFromExam,
  onFetchQuestionsPage,
  onFetchQuestionDetail,
  onEnsureExamQuestions,
  onUploadQuestionMedia,
  onDeleteQuestionMedia,
  onUpdateGlobalConfig,
  onUnlockAttempt,
  onDownloadBackupJson,
  onDownloadBackupSql,
  onRestoreBackup,
  onFetchTrafficTelemetry,
  onUpdateProfile,
  onUploadAvatar,
  onDeleteAvatar,
  onChangePassword,
  onFetchAdminUsers,
  onFetchAdminUserDetail,
  onAdminUpdateUser,
  onAdminResetUserPassword,
  onAdminUnlockUserRateLimit,
  onAdminResetUserSessions,
}: AdminDashboardProps) {
  const adminNavKey = `aura_admin_tab_${currentUser.id}`;
  const adminSubKey = `aura_admin_sub_${currentUser.id}`;
  const VALID_ADMIN_TABS: AdminTab[] = useMemo(
    () => [
      "overview",
      "student_monitor",
      "session_reset",
      "score_recap",
      "question_analysis",
      "traffic",
      "users",
      "user_edit",
      "security",
      "audit",
      "database",
      "profile",
    ],
    [],
  );

  const [activeTab, setActiveTabState] = useState<AdminTab>(() => {
    const urlTab = getUrlSearchParam("tab") as AdminTab | null;
    const valid: AdminTab[] = [
      "overview",
      "student_monitor",
      "session_reset",
      "score_recap",
      "question_analysis",
      "traffic",
      "users",
      "user_edit",
      "security",
      "audit",
      "database",
      "profile",
    ];
    if (urlTab && valid.includes(urlTab)) return urlTab;
    try {
      const saved = window.sessionStorage.getItem(
        adminNavKey,
      ) as AdminTab | null;
      return saved && valid.includes(saved) ? saved : "overview";
    } catch {
      return "overview";
    }
  });

  const setActiveTab = useCallback(
    (next: AdminTab) => {
      setActiveTabState(next);
      try {
        window.sessionStorage.setItem(adminNavKey, next);
      } catch {
        // ignore
      }
    },
    [adminNavKey],
  );

  // Quietly prefetch admin tab chunks while browser is idle to prevent skeleton flicker on tab switches
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const prefetch = () => {
      void loadAdminOverviewPanel();
      void loadAdminStudentMonitorPanel();
      void loadAdminSessionResetPanel();
      void loadAdminTrafficPanel();
      void loadAdminUsersPanel();
      void loadAdminUserEditPage();
      void loadAdminSecurityPanel();
      void loadAdminAuditPanel();
      void loadAdminDatabasePanel();
      void loadTeacherAnalyticsPanel();
      void loadProfilePage();
    };
    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(prefetch, { timeout: 1800 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(prefetch, 1000);
    return () => window.clearTimeout(timer);
  }, []);

  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>(() => {
    const urlRole = getUrlSearchParam("role");
    if (
      urlRole === "all" ||
      urlRole === "admin" ||
      urlRole === "guru" ||
      urlRole === "siswa"
    ) {
      return urlRole;
    }
    try {
      const raw = window.sessionStorage.getItem(adminSubKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { roleFilter?: "all" | UserRole };
        if (
          parsed.roleFilter === "all" ||
          parsed.roleFilter === "admin" ||
          parsed.roleFilter === "guru" ||
          parsed.roleFilter === "siswa"
        ) {
          return parsed.roleFilter;
        }
      }
    } catch {
      // ignore
    }
    return "all";
  });

  const [userEditTargetId, setUserEditTargetId] = useState<string | null>(
    () => {
      const urlUser = getUrlSearchParam("user");
      if (urlUser) return urlUser;
      try {
        const raw = window.sessionStorage.getItem(adminSubKey);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            userEditTargetId?: string | null;
          };
          if (parsed.userEditTargetId) return parsed.userEditTargetId;
        }
      } catch {
        // ignore
      }
      return null;
    },
  );

  const [monitorFilter, setMonitorFilter] = useState<StudentMonitorFilter>(
    () => {
      const urlMonitor = getUrlSearchParam("monitor");
      if (
        urlMonitor === "all" ||
        urlMonitor === "logged_in" ||
        urlMonitor === "in_exam"
      ) {
        return urlMonitor;
      }
      try {
        const raw = window.sessionStorage.getItem(adminSubKey);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            monitorFilter?: StudentMonitorFilter;
          };
          if (
            parsed.monitorFilter === "all" ||
            parsed.monitorFilter === "logged_in" ||
            parsed.monitorFilter === "in_exam"
          ) {
            return parsed.monitorFilter;
          }
        }
      } catch {
        // ignore
      }
      return "all";
    },
  );

  useEffect(() => {
    if (!VALID_ADMIN_TABS.includes(activeTab)) return;
    try {
      window.sessionStorage.setItem(adminNavKey, activeTab);
      window.sessionStorage.setItem(
        adminSubKey,
        JSON.stringify({ roleFilter, monitorFilter, userEditTargetId }),
      );
    } catch {
      // ignore
    }
    syncUrlViewParams(
      {
        tab: activeTab,
        role: activeTab === "users" && roleFilter !== "all" ? roleFilter : null,
        monitor:
          activeTab === "student_monitor" && monitorFilter !== "all"
            ? monitorFilter
            : null,
        user: activeTab === "user_edit" ? userEditTargetId : null,
      },
      [
        "tab",
        "filter",
        "exam",
        "qb",
        "user",
        "monitor",
        "role",
        "view",
        "attempt",
      ],
    );
  }, [
    VALID_ADMIN_TABS,
    activeTab,
    adminNavKey,
    adminSubKey,
    monitorFilter,
    roleFilter,
    userEditTargetId,
  ]);
  const [adminToast, setAdminToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [resetConfirmAttempt, setResetConfirmAttempt] =
    useState<ExamAttempt | null>(null);

  // Shared backup progress & history so Overview and Database tabs stay synced
  const [backupBusy, setBackupBusy] = useState<
    "json" | "sql" | "restore" | null
  >(null);
  const backupBusyRef = useRef<"json" | "sql" | "restore" | null>(null);
  backupBusyRef.current = backupBusy;
  const [lastBackupInfo, setLastBackupInfo] = useState<{
    filename: string;
    timestamp: string;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    setAdminToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setAdminToast(null), 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleDownloadJsonBackup = useCallback(async () => {
    if (backupBusyRef.current) return;
    setBackupBusy("json");
    try {
      const res = await onDownloadBackupJson();
      if (!res.ok) {
        showToast(res.error || "Gagal mengunduh backup JSON.");
        return;
      }
      setLastBackupInfo({
        filename: res.filename || "backup.json",
        timestamp: new Date().toISOString(),
      });
      showToast(`Backup lengkap JSON berhasil diunduh (${res.filename}).`);
    } finally {
      setBackupBusy(null);
    }
  }, [onDownloadBackupJson, showToast]);

  const handleDownloadSqlBackup = useCallback(async () => {
    if (backupBusyRef.current) return;
    setBackupBusy("sql");
    try {
      const res = await onDownloadBackupSql();
      if (!res.ok) {
        showToast(res.error || "Gagal mengunduh dump SQL.");
        return;
      }
      setLastBackupInfo({
        filename: res.filename || "backup.sql",
        timestamp: new Date().toISOString(),
      });
      showToast(`Dump database SQL berhasil diunduh (${res.filename}).`);
    } finally {
      setBackupBusy(null);
    }
  }, [onDownloadBackupSql, showToast]);

  const handleExecuteRestore = useCallback(
    async (
      archive: BackupArchive,
      mode: "merge" | "replace",
    ): Promise<{
      ok: boolean;
      message?: string;
      error?: string;
      restoredCredentials?: Array<{
        id: string;
        name: string;
        email: string;
        temporaryPassword: string;
      }>;
    }> => {
      if (backupBusyRef.current)
        return { ok: false, error: "Proses backup lain sedang berjalan." };
      setBackupBusy("restore");
      try {
        const res = await onRestoreBackup(archive, mode);
        if (!res.ok) {
          return { ok: false, error: res.error || "Gagal memulihkan backup." };
        }
        showToast(res.message || "Data backup berhasil dipulihkan.");
        return {
          ok: true,
          message: res.message,
          restoredCredentials: res.restoredCredentials,
        };
      } finally {
        setBackupBusy(null);
      }
    },
    [onRestoreBackup, showToast],
  );

  const handleAdminResetExam = useCallback((att: ExamAttempt) => {
    setResetConfirmAttempt(att);
  }, []);

  const confirmAdminResetExam = useCallback(() => {
    if (!resetConfirmAttempt) return;
    const target = resetConfirmAttempt;
    const savedCount = Object.keys(target.answers).length;
    onUnlockAttempt(target.id);
    setResetConfirmAttempt(null);
    showToast(
      `Ujian ${target.studentName} berhasil direset & dibuka kembali (${savedCount} jawaban tersimpan tetap aman).`,
    );
  }, [onUnlockAttempt, resetConfirmAttempt, showToast]);

  const handleOpenUserEdit = useCallback(
    (userId: string) => {
      setUserEditTargetId(userId);
      setActiveTab("user_edit");
    },
    [setActiveTab],
  );

  const roleCounts = useMemo(() => {
    let admin = 0;
    let guru = 0;
    let siswa = 0;
    let rateLocked = 0;
    for (const u of users) {
      if (u.role === "admin") admin += 1;
      else if (u.role === "guru") guru += 1;
      else if (u.role === "siswa") siswa += 1;
      if (u.rateLimitLocked) rateLocked += 1;
    }
    return { admin, guru, siswa, rateLocked, total: users.length };
  }, [users]);

  const studentActivities: StudentActivityItem[] = useMemo(() => {
    const sessionByUserId = new Map(userSessions.map((s) => [s.userId, s]));
    const examById = new Map(exams.map((e) => [e.id, e]));
    const attemptsByStudentId = new Map<string, ExamAttempt[]>();
    for (const att of attempts) {
      const list = attemptsByStudentId.get(att.studentId);
      if (list) list.push(att);
      else attemptsByStudentId.set(att.studentId, [att]);
    }

    return users
      .filter((u) => u.role === "siswa")
      .map((student) => {
        const session = sessionByUserId.get(student.id) ?? null;
        const studentAttempts = attemptsByStudentId.get(student.id) ?? [];
        const activeOrLatestAttempt =
          studentAttempts.find((a) => a.status === "locked") ??
          studentAttempts.find((a) => a.status === "in_progress") ??
          studentAttempts[0] ??
          null;
        const matchedExam = activeOrLatestAttempt
          ? (examById.get(activeOrLatestAttempt.examId) ?? null)
          : null;
        const isInExam = activeOrLatestAttempt?.status === "in_progress";
        const hasLoggedIn = Boolean(session) || Boolean(activeOrLatestAttempt);
        const isOnline = session?.status === "online" || isInExam;

        return {
          student,
          session,
          attempt: activeOrLatestAttempt,
          exam: matchedExam,
          isInExam,
          hasLoggedIn,
          isOnline,
        };
      })
      .sort((a, b) => {
        if (a.isInExam !== b.isInExam) return a.isInExam ? -1 : 1;
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        if (a.hasLoggedIn !== b.hasLoggedIn) return a.hasLoggedIn ? -1 : 1;
        return a.student.name.localeCompare(b.student.name);
      });
  }, [users, userSessions, attempts, exams]);

  const monitorStats: StudentMonitorStats = useMemo(() => {
    let loggedInStudents = 0;
    let onlineStudents = 0;
    let inExamStudents = 0;
    let cameraActiveCount = 0;
    for (const item of studentActivities) {
      if (item.hasLoggedIn) loggedInStudents += 1;
      if (item.isOnline) onlineStudents += 1;
      if (item.isInExam) {
        inExamStudents += 1;
        if (item.attempt?.cameraStatus === "active") {
          cameraActiveCount += 1;
        }
      }
    }
    return {
      totalStudents: studentActivities.length,
      loggedInStudents,
      onlineStudents,
      inExamStudents,
      cameraActiveCount,
    };
  }, [studentActivities]);

  const stats: AdminStatsSummary = useMemo(() => {
    let activeUsers = 0;
    let guruCount = 0;
    let siswaCount = 0;
    for (const u of users) {
      if (u.active) activeUsers += 1;
      if (u.role === "guru") guruCount += 1;
      else if (u.role === "siswa") siswaCount += 1;
    }

    let publishedExams = 0;
    let draftExamsCount = 0;
    let closedExamsCount = 0;
    let totalQuestionsCount = 0;
    for (const e of exams) {
      if (e.status === "published") publishedExams += 1;
      else if (e.status === "closed") closedExamsCount += 1;
      else draftExamsCount += 1;
      totalQuestionsCount += getExamQuestionCount(e);
    }

    const lockedAttempts: ExamAttempt[] = [];
    let inProgressAttemptsCount = 0;
    let submittedAttemptsCount = 0;
    let totalViolations = 0;
    for (const a of attempts) {
      totalViolations += a.violations.length;
      if (a.status === "locked") lockedAttempts.push(a);
      else if (a.status === "in_progress") inProgressAttemptsCount += 1;
      else if (a.status === "submitted") submittedAttemptsCount += 1;
    }

    const managedClassesCount = globalConfig.managedClasses?.length ?? 0;

    return {
      activeUsers,
      publishedExams,
      draftExamsCount,
      closedExamsCount,
      totalQuestionsCount,
      managedClassesCount,
      lockedAttempts,
      inProgressAttemptsCount,
      submittedAttemptsCount,
      totalViolations,
      guruCount,
      siswaCount,
      onlineStudentsCount: monitorStats.onlineStudents,
    };
  }, [
    users,
    exams,
    attempts,
    globalConfig.managedClasses?.length,
    monitorStats.onlineStudents,
  ]);

  const activeExamParticipants = useMemo(() => {
    const prioritized = studentActivities
      .filter((item) => item.isInExam || item.attempt?.status === "locked")
      .slice(0, 5);
    if (prioritized.length >= 5) return prioritized;
    const seenIds = new Set(prioritized.map((item) => item.student.id));
    const fallback = studentActivities.filter(
      (item) =>
        !seenIds.has(item.student.id) &&
        (Boolean(item.attempt) || item.isOnline),
    );
    return [...prioritized, ...fallback].slice(0, 5);
  }, [studentActivities]);

  const handleOpenInExamMonitor = useCallback(() => {
    setMonitorFilter("in_exam");
    setActiveTab("student_monitor");
  }, [setActiveTab]);

  const handleOpenAllStudentsMonitor = useCallback(() => {
    setMonitorFilter("all");
    setActiveTab("student_monitor");
  }, [setActiveTab]);

  const handleOpenProfile = useCallback(
    () => setActiveTab("profile"),
    [setActiveTab],
  );

  const sidebarGroups: SidebarGroup[] = useMemo(
    () => [
      {
        id: "admin-utama",
        label: "Utama",
        items: [
          {
            id: "overview",
            label: "Ringkasan Sistem",
            icon: Activity,
            active: activeTab === "overview",
            onSelect: () => setActiveTab("overview"),
          },
          {
            id: "student_monitor",
            label: "Siswa Login & Ujian",
            icon: Monitor,
            active: activeTab === "student_monitor",
            badge:
              monitorStats.onlineStudents > 0
                ? monitorStats.onlineStudents
                : undefined,
            badgeTone: "emerald",
            onSelect: () => setActiveTab("student_monitor"),
            subItems: [
              {
                id: "monitor-all",
                label: "Semua Peserta",
                badge: monitorStats.totalStudents,
                active:
                  activeTab === "student_monitor" && monitorFilter === "all",
                onSelect: () => {
                  setActiveTab("student_monitor");
                  setMonitorFilter("all");
                },
              },
              {
                id: "monitor-logged-in",
                label: "Sudah Login",
                badge: monitorStats.loggedInStudents,
                active:
                  activeTab === "student_monitor" &&
                  monitorFilter === "logged_in",
                onSelect: () => {
                  setActiveTab("student_monitor");
                  setMonitorFilter("logged_in");
                },
              },
              {
                id: "monitor-in-exam",
                label: "Sedang Ujian",
                badge: monitorStats.inExamStudents,
                active:
                  activeTab === "student_monitor" &&
                  monitorFilter === "in_exam",
                onSelect: () => {
                  setActiveTab("student_monitor");
                  setMonitorFilter("in_exam");
                },
              },
            ],
          },
        ],
      },
      {
        id: "admin-akademik",
        label: "Akademik / Bank Soal",
        items: [
          {
            id: "security",
            label: "Ujian & Kebijakan Global",
            icon: Settings,
            active: activeTab === "security",
            onSelect: () => setActiveTab("security"),
          },
          {
            id: "session_reset",
            label: "Reset Sesi & Peringatan",
            icon: Unlock,
            active: activeTab === "session_reset",
            badge:
              stats.lockedAttempts.length > 0
                ? stats.lockedAttempts.length
                : undefined,
            badgeTone: "red",
            onSelect: () => setActiveTab("session_reset"),
          },
        ],
      },
      {
        id: "admin-data",
        label: "Monitoring & Nilai",
        items: [
          {
            id: "score_recap",
            label: "Rekap Nilai Ujian",
            icon: FileSpreadsheet,
            active: activeTab === "score_recap",
            onSelect: () => setActiveTab("score_recap"),
          },
          {
            id: "question_analysis",
            label: "Analisis Soal",
            icon: BarChart3,
            active: activeTab === "question_analysis",
            onSelect: () => setActiveTab("question_analysis"),
          },
          {
            id: "users",
            label: "Manajemen Pengguna",
            icon: Users,
            active: activeTab === "users",
            badge: roleCounts.total,
            badgeTone: "blue",
            onSelect: () => setActiveTab("users"),
            subItems: [
              {
                id: "users-all",
                label: "Semua Pengguna",
                badge: roleCounts.total,
                active: activeTab === "users" && roleFilter === "all",
                onSelect: () => {
                  setActiveTab("users");
                  setRoleFilter("all");
                },
              },
              {
                id: "users-admin",
                label: "Administrator",
                badge: roleCounts.admin,
                active: activeTab === "users" && roleFilter === "admin",
                onSelect: () => {
                  setActiveTab("users");
                  setRoleFilter("admin");
                },
              },
              {
                id: "users-guru",
                label: "Guru / Pengawas",
                badge: roleCounts.guru,
                active: activeTab === "users" && roleFilter === "guru",
                onSelect: () => {
                  setActiveTab("users");
                  setRoleFilter("guru");
                },
              },
              {
                id: "users-siswa",
                label: "Siswa / Peserta",
                badge: roleCounts.siswa,
                active: activeTab === "users" && roleFilter === "siswa",
                onSelect: () => {
                  setActiveTab("users");
                  setRoleFilter("siswa");
                },
              },
            ],
          },
          {
            id: "user_edit",
            label: "Edit & Reset Akun",
            icon: KeyRound,
            active: activeTab === "user_edit",
            badge:
              roleCounts.rateLocked > 0 ? roleCounts.rateLocked : undefined,
            badgeTone: "red",
            onSelect: () => setActiveTab("user_edit"),
          },
          {
            id: "audit",
            label: "Log Audit Keamanan",
            icon: FileText,
            active: activeTab === "audit",
            badge: auditLogs.length > 0 ? auditLogs.length : undefined,
            badgeTone: "slate",
            onSelect: () => setActiveTab("audit"),
          },
          {
            id: "database",
            label: "Database & Backup",
            icon: Database,
            active: activeTab === "database",
            onSelect: () => setActiveTab("database"),
          },
        ],
      },
      {
        id: "admin-pengaturan",
        label: "Pengaturan",
        items: [
          {
            id: "traffic",
            label: "Trafik & Kontrol Beban",
            icon: Gauge,
            active: activeTab === "traffic",
            onSelect: () => setActiveTab("traffic"),
          },
          {
            id: "profile",
            label: "Profil Saya",
            icon: UserCog,
            active: activeTab === "profile",
            onSelect: () => setActiveTab("profile"),
          },
        ],
      },
    ],
    [
      activeTab,
      auditLogs.length,
      monitorFilter,
      monitorStats.inExamStudents,
      monitorStats.loggedInStudents,
      monitorStats.onlineStudents,
      monitorStats.totalStudents,
      roleCounts,
      roleFilter,
      setActiveTab,
      stats.lockedAttempts.length,
    ],
  );

  const quickSearchItems: QuickSearchItem[] = useMemo(
    () => [
      {
        id: "nav-overview",
        label: "Ringkasan Sistem",
        description: "Beranda monitoring & metrik utama CBT",
        category: "Utama",
        keywords: "beranda home monitoring kpi server",
        icon: Activity,
        onSelect: () => setActiveTab("overview"),
      },
      {
        id: "nav-monitor",
        label: "Siswa Login & Ujian",
        description: `${monitorStats.onlineStudents} online · ${monitorStats.inExamStudents} sedang ujian`,
        category: "Utama",
        keywords: "monitor siswa peserta online ujian",
        icon: Monitor,
        onSelect: () => setActiveTab("student_monitor"),
      },
      {
        id: "nav-security",
        label: "Ujian & Kebijakan Global",
        description: `${exams.length} paket ujian & aturan keamanan`,
        category: "Akademik",
        keywords: "ujian paket kebijakan global fullscreen",
        icon: Settings,
        onSelect: () => setActiveTab("security"),
      },
      {
        id: "nav-reset",
        label: "Reset Sesi & Peringatan",
        description: `${stats.lockedAttempts.length} sesi terkunci menunggu reset`,
        category: "Akademik",
        keywords: "reset kunci sesi pelanggaran",
        icon: Unlock,
        onSelect: () => setActiveTab("session_reset"),
      },
      {
        id: "nav-score-recap",
        label: "Rekap Nilai Ujian",
        description: "Ringkasan nilai peserta per kelas, ekspor & cetak A4",
        category: "Akademik",
        keywords: "rekap nilai kkm ekspor excel cetak print pdf",
        icon: FileSpreadsheet,
        onSelect: () => setActiveTab("score_recap"),
      },
      {
        id: "nav-question-analysis",
        label: "Analisis Soal",
        description: "Tingkat kesukaran, daya pembeda & pengecoh butir soal",
        category: "Akademik",
        keywords: "analisis soal butir psikometri statistik",
        icon: BarChart3,
        onSelect: () => setActiveTab("question_analysis"),
      },
      {
        id: "nav-users",
        label: "Manajemen Pengguna",
        description: `${roleCounts.total} akun terdaftar (Admin, Guru, Siswa)`,
        category: "Data",
        keywords: "user pengguna guru siswa admin kelas",
        icon: Users,
        onSelect: () => setActiveTab("users"),
      },
      {
        id: "nav-user-edit",
        label: "Edit & Reset Akun Pengguna",
        description:
          "Reset lupa kata sandi, edit identitas akun & buka kunci rate limit",
        category: "Data",
        keywords:
          "edit akun lupa sandi reset password rate limit sesi perangkat nis nip",
        icon: KeyRound,
        onSelect: () => setActiveTab("user_edit"),
      },
      {
        id: "nav-audit",
        label: "Log Audit Keamanan",
        description: `${auditLogs.length} rekaman aktivitas sistem`,
        category: "Data",
        keywords: "audit log keamanan aktivitas",
        icon: FileText,
        onSelect: () => setActiveTab("audit"),
      },
      {
        id: "nav-database",
        label: "Database & Backup",
        description: "Ekspor JSON, SQL & pemulihan data",
        category: "Data",
        keywords: "database backup restore sql json",
        icon: Database,
        onSelect: () => setActiveTab("database"),
      },
      {
        id: "nav-traffic",
        label: "Trafik & Kontrol Beban",
        description: "Kapasitas sesi bersamaan & rate limit",
        category: "Pengaturan",
        keywords: "trafik beban server kapasitas rate limit",
        icon: Gauge,
        onSelect: () => setActiveTab("traffic"),
      },
      {
        id: "nav-profile",
        label: "Profil Saya",
        description: "Pengaturan akun & kata sandi pribadi",
        category: "Pengaturan",
        keywords: "profil akun sandi password",
        icon: UserCog,
        onSelect: () => setActiveTab("profile"),
      },
      ...exams.slice(0, 6).map((exam) => ({
        id: `exam-${exam.id}`,
        label: exam.title,
        description: `${exam.subject} · Token ${exam.token}`,
        category: "Paket Ujian",
        keywords: `${exam.subject} ${exam.token}`,
        icon: Settings,
        onSelect: () => setActiveTab("security"),
      })),
    ],
    [
      auditLogs.length,
      exams,
      monitorStats.inExamStudents,
      monitorStats.onlineStudents,
      roleCounts.total,
      setActiveTab,
      stats.lockedAttempts.length,
    ],
  );

  const notifications: HeaderNotificationItem[] = useMemo(() => {
    const items: HeaderNotificationItem[] = [];
    for (const att of stats.lockedAttempts.slice(0, 3)) {
      items.push({
        id: `locked-${att.id}`,
        title: `Sesi Terkunci: ${att.studentName}`,
        detail: `${att.examTitle} · ${att.violations.length}x pelanggaran`,
        tone: "critical",
        onClick: () => setActiveTab("session_reset"),
      });
    }
    if (globalConfig.maintenanceMode) {
      items.push({
        id: "maintenance-mode",
        title: "Mode Pemeliharaan Aktif",
        detail: "Login Guru & Siswa sementara ditutup.",
        tone: "warning",
        onClick: () => setActiveTab("security"),
      });
    }
    for (const log of auditLogs
      .filter((l) => l.severity !== "info")
      .slice(0, 3)) {
      items.push({
        id: `audit-${log.id}`,
        title: log.action,
        detail: `${log.actorName} · ${log.target}`,
        timeLabel: new Date(log.timestamp).toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        tone: log.severity === "critical" ? "critical" : "warning",
        onClick: () => setActiveTab("audit"),
      });
    }
    return items;
  }, [
    auditLogs,
    globalConfig.maintenanceMode,
    setActiveTab,
    stats.lockedAttempts,
  ]);

  const handleChangeAnalyticsSection = useCallback(
    (section: "recap" | "analysis") => {
      setActiveTab(
        section === "analysis" ? "question_analysis" : "score_recap",
      );
    },
    [setActiveTab],
  );

  const adminPageKey =
    activeTab === "score_recap" || activeTab === "question_analysis"
      ? "analytics"
      : activeTab;

  const mobileNavItems = useMemo(
    () => [
      {
        id: "overview",
        label: "Ringkasan",
        icon: Activity,
        active: activeTab === "overview",
        onClick: () => setActiveTab("overview"),
      },
      {
        id: "student_monitor",
        label: "Monitoring",
        icon: Monitor,
        active: activeTab === "student_monitor",
        onClick: () => setActiveTab("student_monitor"),
      },
      {
        id: "users",
        label: "Pengguna",
        icon: Users,
        active: activeTab === "users" || activeTab === "user_edit",
        onClick: () => setActiveTab("users"),
      },
      {
        id: "security",
        label: "Pengaturan",
        icon: Settings,
        active:
          activeTab === "security" ||
          activeTab === "session_reset" ||
          activeTab === "database" ||
          activeTab === "audit" ||
          activeTab === "traffic",
        onClick: () => setActiveTab("security"),
      },
    ],
    [activeTab, setActiveTab],
  );

  return (
    <AppSidebarLayout
      user={currentUser}
      subtitle="Panel Kontrol Administrator & Keamanan Platform"
      activeMenuLabel={ACTIVE_TAB_LABEL_MAP[activeTab]}
      breadcrumbCategory={ACTIVE_TAB_CATEGORY_MAP[activeTab]}
      groups={sidebarGroups}
      onLogout={onLogout}
      onOpenProfile={handleOpenProfile}
      quickSearchItems={quickSearchItems}
      notifications={notifications}
      pageKey={adminPageKey}
      isPageLoading={isLoadingData || isRefreshing}
      isContentLoading={isLoadingData}
      skeletonVariant={ADMIN_TAB_SKELETON_MAP[activeTab]}
      mobileNavItems={mobileNavItems}
      mobileNavAccent="indigo"
      topSlot={
        <>
          <AnimatePresence>
            {adminToast && (
              <motion.div
                key="admin-toast"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="p-3.5 rounded-xl bg-emerald-900 border border-emerald-800/40 text-white text-xs font-bold flex items-center justify-between shadow-lg shadow-slate-900/15 print:hidden"
              >
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                  {adminToast}
                </span>
                <button
                  type="button"
                  onClick={() => setAdminToast(null)}
                  aria-label="Tutup notifikasi"
                  className="text-emerald-200 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <SyncStatusBanner
            active={Boolean(isRefreshing && !isLoadingData)}
            label="Menyinkronkan data terbaru dari server..."
          />
        </>
      }
    >
      <Suspense
        fallback={
          <ViewSkeleton
            fullScreen={false}
            immediate
            variant={ADMIN_TAB_SKELETON_MAP[activeTab]}
          />
        }
      >
        {activeTab === "overview" && (
          <AdminOverviewPanel
            currentUser={currentUser}
            usersCount={users.length}
            exams={exams}
            attempts={attempts}
            studentActivities={studentActivities}
            stats={stats}
            auditLogs={auditLogs}
            globalConfig={globalConfig}
            dbStatus={dbStatus}
            isRefreshing={isRefreshing}
            onSyncMysql={onSyncMysql}
            onFetchTrafficTelemetry={onFetchTrafficTelemetry}
            onNavigateTab={setActiveTab}
            onOpenActiveExamMonitor={handleOpenInExamMonitor}
            onOpenAllStudentsMonitor={handleOpenAllStudentsMonitor}
          />
        )}

        {activeTab === "student_monitor" && (
          <AdminStudentMonitorPanel
            studentActivities={studentActivities}
            monitorStats={monitorStats}
            lockedAttemptsCount={stats.lockedAttempts.length}
            monitorFilter={monitorFilter}
            isRefreshing={isRefreshing}
            onSetMonitorFilter={setMonitorFilter}
            onSyncMysql={onSyncMysql}
            onRequestResetAttempt={handleAdminResetExam}
          />
        )}

        {activeTab === "session_reset" && (
          <AdminSessionResetPanel
            lockedAttempts={stats.lockedAttempts}
            auditLogs={auditLogs}
            totalViolations={stats.totalViolations}
            isRefreshing={isRefreshing}
            onSyncMysql={onSyncMysql}
            onRequestResetAttempt={handleAdminResetExam}
            onNavigateTab={setActiveTab}
          />
        )}

        {(activeTab === "score_recap" || activeTab === "question_analysis") && (
          <TeacherAnalyticsPanel
            currentUserId={currentUser.id}
            currentUserRole={currentUser.role}
            exams={exams}
            attempts={attempts}
            isLoading={isLoadingData}
            activeSection={
              activeTab === "question_analysis" ? "analysis" : "recap"
            }
            onChangeSection={handleChangeAnalyticsSection}
            onEnsureExamQuestions={onEnsureExamQuestions}
            onShowToast={showToast}
          />
        )}

        {activeTab === "traffic" && (
          <AdminTrafficPanel
            globalConfig={globalConfig}
            fallbackInExam={monitorStats.inExamStudents}
            fallbackOnline={monitorStats.onlineStudents}
            onUpdateGlobalConfig={onUpdateGlobalConfig}
            onFetchTrafficTelemetry={onFetchTrafficTelemetry}
            onShowToast={showToast}
          />
        )}

        {activeTab === "users" && (
          <AdminUsersPanel
            currentUserId={currentUser.id}
            users={users}
            globalConfig={globalConfig}
            roleFilter={roleFilter}
            isLoading={isLoadingData}
            onSetRoleFilter={setRoleFilter}
            onCreateUser={onCreateUser}
            onCreateUsersBatch={onCreateUsersBatch}
            onUpdateTeacherAssignedClasses={onUpdateTeacherAssignedClasses}
            onUpdateGlobalConfig={onUpdateGlobalConfig}
            onToggleUserActive={onToggleUserActive}
            onDeleteUser={onDeleteUser}
            onOpenUserEdit={handleOpenUserEdit}
            onShowToast={showToast}
          />
        )}

        {activeTab === "user_edit" && (
          <AdminUserEditPage
            currentUserId={currentUser.id}
            users={users}
            userSessions={userSessions}
            globalConfig={globalConfig}
            dbMode={dbStatus.mode}
            initialSelectedUserId={userEditTargetId}
            onConsumeInitialUserId={() => setUserEditTargetId(null)}
            onFetchAdminUsers={onFetchAdminUsers}
            onFetchAdminUserDetail={onFetchAdminUserDetail}
            onUpdateUser={onAdminUpdateUser}
            onResetUserPassword={onAdminResetUserPassword}
            onUnlockRateLimit={onAdminUnlockUserRateLimit}
            onResetUserSessions={onAdminResetUserSessions}
            onShowToast={showToast}
          />
        )}

        {activeTab === "security" && (
          <AdminSecurityPanel
            currentUserId={currentUser.id}
            currentUserRole={currentUser.role}
            exams={exams}
            globalConfig={globalConfig}
            isLoadingData={isLoadingData}
            onUpdateGlobalConfig={onUpdateGlobalConfig}
            onUpdateExam={onUpdateExam}
            onUpdateExamStatus={onUpdateExamStatus}
            onAddQuestion={onAddQuestion}
            onUpdateQuestion={onUpdateQuestion}
            onToggleQuestionStatus={onToggleQuestionStatus}
            onDeleteQuestion={onDeleteQuestion}
            onAddQuestionsBatch={onAddQuestionsBatch}
            onCopyQuestionsFromExam={onCopyQuestionsFromExam}
            onFetchQuestionsPage={onFetchQuestionsPage}
            onFetchQuestionDetail={onFetchQuestionDetail}
            onEnsureExamQuestions={onEnsureExamQuestions}
            onUploadQuestionMedia={onUploadQuestionMedia}
            onDeleteQuestionMedia={onDeleteQuestionMedia}
            onShowToast={showToast}
          />
        )}

        {activeTab === "audit" && <AdminAuditPanel auditLogs={auditLogs} />}

        {activeTab === "database" && (
          <AdminDatabasePanel
            usersCount={users.length}
            exams={exams}
            attempts={attempts}
            auditLogsCount={auditLogs.length}
            userSessionsCount={userSessions.length}
            dbStatus={dbStatus}
            isRefreshing={isRefreshing}
            backupBusy={backupBusy}
            lastBackupInfo={lastBackupInfo}
            onSyncMysql={onSyncMysql}
            onDownloadJsonBackup={handleDownloadJsonBackup}
            onDownloadSqlBackup={handleDownloadSqlBackup}
            onExecuteRestore={handleExecuteRestore}
            onShowToast={showToast}
          />
        )}

        {activeTab === "profile" && (
          <ProfilePage
            user={currentUser}
            onUpdateProfile={onUpdateProfile}
            onUploadAvatar={onUploadAvatar}
            onDeleteAvatar={onDeleteAvatar}
            onChangePassword={onChangePassword}
          />
        )}
      </Suspense>

      {/* Confirm Reset Exam Modal (Admin Only, preserves saved answers) */}
      <AnimatedModal
        open={Boolean(resetConfirmAttempt)}
        onClose={() => setResetConfirmAttempt(null)}
        maxWidthClass="max-w-md"
        ariaLabel="Konfirmasi Reset Ujian"
      >
        {resetConfirmAttempt && (
          <>
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
                <Unlock className="w-4 h-4 text-indigo-600" />
                <span>Konfirmasi Reset Ujian</span>
              </h3>
              <button
                type="button"
                onClick={() => setResetConfirmAttempt(null)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
                <p className="font-bold text-slate-900 text-sm">
                  {resetConfirmAttempt.studentName}{" "}
                  <span className="font-mono text-xs text-slate-500">
                    ({resetConfirmAttempt.studentClass})
                  </span>
                </p>
                <p className="text-slate-600">
                  {resetConfirmAttempt.examTitle}
                </p>
                <p className="text-red-600 font-mono">
                  Pelanggaran tercatat: {resetConfirmAttempt.violations.length}x
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {Object.keys(resetConfirmAttempt.answers).length} Jawaban
                    Tersimpan Tetap Aman
                  </span>
                </p>
                <p className="text-emerald-800 leading-relaxed">
                  Reset akan membuka kembali akses ujian siswa dan menghapus
                  kunci pelanggaran tanpa menghilangkan jawaban maupun sisa
                  waktu pengerjaan.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setResetConfirmAttempt(null)}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={confirmAdminResetExam}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Ya, Reset & Buka Ujian</span>
                </button>
              </div>
            </div>
          </>
        )}
      </AnimatedModal>
    </AppSidebarLayout>
  );
});
