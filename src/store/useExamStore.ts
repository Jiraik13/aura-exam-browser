import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  INITIAL_ATTEMPTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_EXAMS,
  INITIAL_GLOBAL_CONFIG,
  INITIAL_USER_SESSIONS,
  INITIAL_USERS,
  STORAGE_KEYS,
} from '../constants';
import {
  AdminManagedUserDetail,
  AdminPasswordResetResult,
  AdminUserFieldErrorKey,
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
  QuestionSummaryItem,
  QuestionType,
  ServerTrafficTelemetry,
  UserAccount,
  UserLoginSession,
  UserRole,
  Violation,
} from '../types';
import {
  clearAttemptDraft,
  markAttemptDraftSynced,
  saveAttemptDraft,
} from '../utils/androidExamBridge';
import {
  cachedRequest,
  clearAllApiCache,
  invalidateApiCache,
  invalidateApiCachePrefix,
} from '../utils/apiCache';
import type { BackupArchive } from '../utils/backupData';
import {
  getAdminManagedClasses,
  getUserAllowedExamClasses,
  isExamManageableByUser,
  normalizeClassList,
  validateExamTargetClassesForUser,
} from '../utils/classAccess';
import {
  getExamDeletePolicy,
  getExamEditPolicy,
  normalizeAdditionalSubjects,
} from '../utils/examSchedule';
import {
  getExamQuestionCount,
  getExamTotalPoints,
  isQuestionActive,
  isQuestionAnswerCorrect,
  isQuestionAnswered,
} from '../utils/questionMeta';
import { buildBackupJsonAsync, buildBackupSqlAsync } from '../utils/workerClient';

async function loadBcrypt() {
  const mod = await import('bcryptjs');
  return mod.default ?? mod;
}

export interface PlatformState {
  users: UserAccount[];
  exams: Exam[];
  attempts: ExamAttempt[];
  auditLogs: AuditLogEntry[];
  userSessions: UserLoginSession[];
  globalConfig: GlobalSecurityConfig;
}

export interface DatabaseStatus {
  mode: 'checking' | 'mysql' | 'local';
  host?: string;
  port?: number;
  database?: string;
  error?: string;
}

function getDefaultState(): PlatformState {
  return {
    users: INITIAL_USERS,
    exams: INITIAL_EXAMS,
    attempts: INITIAL_ATTEMPTS,
    auditLogs: INITIAL_AUDIT_LOGS,
    userSessions: INITIAL_USER_SESSIONS,
    globalConfig: INITIAL_GLOBAL_CONFIG,
  };
}

function loadState(): PlatformState {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.STATE);
    if (!raw) return getDefaultState();
    const parsed = JSON.parse(raw) as Partial<PlatformState>;
    if (!parsed.users || !parsed.exams || !parsed.attempts) {
      return getDefaultState();
    }
    const normalizedExams: Exam[] = parsed.exams.map((rawExam) => {
      const legacyExam = rawExam as Exam & { targetClass?: string };
      const targetClasses =
        Array.isArray(legacyExam.targetClasses) && legacyExam.targetClasses.length > 0
          ? legacyExam.targetClasses
          : legacyExam.targetClass
            ? String(legacyExam.targetClass)
                .split(',')
                .map((c) => c.trim())
                .filter(Boolean)
            : ['XII IPA 1'];
      const seedMatch = INITIAL_EXAMS.find((s) => s.id === legacyExam.id);
      const hasScheduleProps =
        Object.prototype.hasOwnProperty.call(legacyExam, 'scheduledDate') ||
        Object.prototype.hasOwnProperty.call(legacyExam, 'scheduledStartTime');
      return {
        ...legacyExam,
        targetClasses,
        scheduledDate: hasScheduleProps
          ? legacyExam.scheduledDate
          : seedMatch?.scheduledDate,
        scheduledStartTime: hasScheduleProps
          ? legacyExam.scheduledStartTime
          : seedMatch?.scheduledStartTime,
      };
    });

    const normalizedUsers: UserAccount[] = parsed.users.map((rawUser) => {
      if (rawUser.role !== 'guru') return rawUser;
      if (Array.isArray(rawUser.assignedClasses)) return rawUser;
      const seedUser = INITIAL_USERS.find((s) => s.id === rawUser.id);
      return {
        ...rawUser,
        assignedClasses: seedUser?.assignedClasses ? [...seedUser.assignedClasses] : [],
      };
    });

    const mergedGlobalConfig: GlobalSecurityConfig = {
      ...INITIAL_GLOBAL_CONFIG,
      ...(parsed.globalConfig ?? {}),
      managedClasses:
        parsed.globalConfig && Array.isArray(parsed.globalConfig.managedClasses)
          ? normalizeClassList(parsed.globalConfig.managedClasses)
          : INITIAL_GLOBAL_CONFIG.managedClasses,
    };

    return {
      users: normalizedUsers,
      exams: normalizedExams,
      attempts: parsed.attempts,
      auditLogs: parsed.auditLogs ?? INITIAL_AUDIT_LOGS,
      userSessions: parsed.userSessions ?? INITIAL_USER_SESSIONS,
      globalConfig: mergedGlobalConfig,
    };
  } catch {
    return getDefaultState();
  }
}

function loadCurrentUserId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
  } catch {
    return null;
  }
}

const SESSION_ROLE_HINT_KEY = 'aura_session_role_hint_v1';
const SESSION_PRESENCE_KEY = 'aura_has_session_v1';

export type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated' | 'error';

function loadSessionRoleHint(): UserRole | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_ROLE_HINT_KEY);
    if (raw === 'admin' || raw === 'guru' || raw === 'siswa') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSessionRoleHint(role: UserRole | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (role) {
      window.sessionStorage.setItem(SESSION_ROLE_HINT_KEY, role);
    } else {
      window.sessionStorage.removeItem(SESSION_ROLE_HINT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function loadSessionPresenceHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SESSION_PRESENCE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionPresenceHint(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.localStorage.setItem(SESSION_PRESENCE_KEY, '1');
    } else {
      window.localStorage.removeItem(SESSION_PRESENCE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function generateExamToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

async function apiRequest(
  url: string,
  options?: RequestInit,
  token?: string | null,
): Promise<Response | null> {
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(options?.headers as Record<string, string> | undefined),
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(url, {
        credentials: 'same-origin',
        ...options,
        headers,
      });
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        continue;
      }
      return res;
    } catch {
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
}

export function useExamStore() {
  const [state, setState] = useState<PlatformState>(loadState);
  const [currentUserId, setCurrentUserId] = useState<string | null>(loadCurrentUserId);
  const [sessionRoleHint, setSessionRoleHint] = useState<UserRole | null>(loadSessionRoleHint);
  const [dbStatus, setDbStatus] = useState<DatabaseStatus>({ mode: 'checking' });
  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isSessionLoading, setIsSessionLoading] = useState<boolean>(false);
  const mysqlEnabledRef = useRef(false);
  const hasHydratedSessionRef = useRef(false);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  // Bearer token held strictly in memory (never written to localStorage/sessionStorage)
  const authTokenRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;

  const updateSessionRoleHint = useCallback((role: UserRole | null) => {
    writeSessionRoleHint(role);
    setSessionRoleHint(role);
  }, []);

  const setDbStatusIfChanged = useCallback((next: DatabaseStatus) => {
    setDbStatus((prev) =>
      prev.mode === next.mode &&
      prev.host === next.host &&
      prev.port === next.port &&
      prev.database === next.database &&
      prev.error === next.error
        ? prev
        : next,
    );
  }, []);

  const authedApiRequest = useCallback(
    (url: string, options?: RequestInit) => apiRequest(url, options, authTokenRef.current),
    [],
  );

  const syncFromMysql = useCallback(
    async (forceArg: boolean | unknown = false) => {
      const force = typeof forceArg === 'boolean' ? forceArg : true;
      if (syncInFlightRef.current && !force) {
        return syncInFlightRef.current;
      }

      const run = (async () => {
        setIsRefreshing(true);
        try {
          const healthResult = await cachedRequest(
            'api:health',
            async () => {
              const healthRes = await apiRequest('/api/health');
              if (!healthRes || !healthRes.ok) {
                return { ok: false as const };
              }
              const health = (await healthRes.json()) as {
                connected: boolean;
                host: string;
                port: number;
                database: string;
                error?: string;
              };
              return { ok: true as const, health };
            },
            { ttlMs: 10_000, force, shouldCache: (r) => r.ok && r.health.connected },
          );

          if (!healthResult.ok) {
            mysqlEnabledRef.current = false;
            authTokenRef.current = null;
            hasHydratedSessionRef.current = false;
            setAuthStatus(currentUserIdRef.current ? 'authenticated' : 'unauthenticated');
            setDbStatusIfChanged({
              mode: 'local',
              database: 'aura_exam_browser',
              error:
                'Backend API / Server MySQL belum dijalankan (menggunakan penyimpanan lokal browser).',
            });
            return;
          }

          const { health } = healthResult;
          if (!health.connected) {
            mysqlEnabledRef.current = false;
            authTokenRef.current = null;
            hasHydratedSessionRef.current = false;
            setAuthStatus(currentUserIdRef.current ? 'authenticated' : 'unauthenticated');
            setDbStatusIfChanged({
              mode: 'local',
              host: health.host,
              port: health.port,
              database: health.database,
              error: health.error || 'Server MySQL belum terhubung.',
            });
            return;
          }

          mysqlEnabledRef.current = true;

          // Attempt to hydrate role-scoped session via memory Bearer token or HttpOnly session cookie.
          // Use /api/auth/me first to avoid an unnecessary 401 probe on /api/session/data for anonymous users.
          const isInitialHydration = !hasHydratedSessionRef.current;
          const hasSessionPresenceHint = Boolean(authTokenRef.current || loadSessionRoleHint() || loadSessionPresenceHint());
          if (isInitialHydration) {
            setIsSessionLoading(true);
          }
          try {
            const token = authTokenRef.current;
            const authCheck = await cachedRequest(
              'api:auth:me',
              async () => {
                const authRes = await apiRequest('/api/auth/me', undefined, token);
                if (!authRes) return { status: 0, ok: false as const, authenticated: false as const, unavailable: true as const };
                if (!authRes.ok) {
                  return { status: authRes.status, ok: false as const, authenticated: false as const, unavailable: true as const };
                }
                try {
                  const payload = (await authRes.json()) as {
                    ok?: boolean;
                    authenticated?: boolean;
                    userId?: string;
                    role?: UserRole;
                  };
                  return {
                    status: authRes.status,
                    ok: true as const,
                    authenticated: Boolean(payload.authenticated && payload.userId),
                    userId: payload.userId,
                    role: payload.role,
                    unavailable: false as const,
                  };
                } catch {
                  return { status: authRes.status, ok: false as const, authenticated: false as const, unavailable: true as const };
                }
              },
              { ttlMs: 10_000, force, shouldCache: (r) => r.ok },
            );

            if (authCheck.ok && authCheck.authenticated) {
              const sessionResult = await cachedRequest(
                'api:session:data',
                async () => {
                  const sessionRes = await apiRequest('/api/session/data', undefined, token);
                  if (!sessionRes) return { status: 0, ok: false as const };
                  if (!sessionRes.ok) return { status: sessionRes.status, ok: false as const };
                  const payload = (await sessionRes.json()) as {
                    ok: boolean;
                    userId?: string;
                    data?: PlatformState;
                  };
                  return {
                    status: sessionRes.status,
                    ok: Boolean(payload.ok && payload.data),
                    userId: payload.userId,
                    data: payload.data,
                  };
                },
                { ttlMs: 10_000, force, shouldCache: (r) => r.ok },
              );

              if (sessionResult.ok && sessionResult.data) {
                hasHydratedSessionRef.current = true;
                const resolvedUserId =
                  sessionResult.userId ?? sessionResult.data.users[0]?.id ?? null;
                const resolvedUser =
                  sessionResult.data.users.find((u) => u.id === resolvedUserId) ??
                  sessionResult.data.users[0] ??
                  null;
                const resolvedRole = resolvedUser?.role ?? null;
                writeSessionPresenceHint(true);
                updateSessionRoleHint(resolvedRole);
                setCurrentUserId(resolvedUserId);
                setState(sessionResult.data);
                setAuthStatus('authenticated');
                setDbStatusIfChanged({
                  mode: 'mysql',
                  host: health.host,
                  port: health.port,
                  database: health.database,
                });
                return;
              }

              if (sessionResult.status === 401 || sessionResult.status === 403) {
                authTokenRef.current = null;
                hasHydratedSessionRef.current = false;
                writeSessionPresenceHint(false);
                updateSessionRoleHint(null);
                setCurrentUserId(null);
                invalidateApiCache('api:session:data');
                invalidateApiCache('api:auth:me');
                setAuthStatus('unauthenticated');
              } else if (!sessionResult.ok) {
                // Authenticated but session data unavailable (network/5xx). Do not auto-logout.
                setAuthStatus(hasSessionPresenceHint ? 'error' : 'unauthenticated');
              }
            } else if (authCheck.ok && !authCheck.authenticated) {
              authTokenRef.current = null;
              hasHydratedSessionRef.current = false;
              writeSessionPresenceHint(false);
              updateSessionRoleHint(null);
              setCurrentUserId(null);
              invalidateApiCache('api:session:data');
              invalidateApiCache('api:auth:me');
              setAuthStatus('unauthenticated');
            } else if (!authCheck.ok) {
              // Cannot confirm auth status (network/server error). Avoid false logout.
              if (hasSessionPresenceHint && currentUserIdRef.current) {
                setAuthStatus('error');
              } else {
                setAuthStatus('unauthenticated');
              }
            }
          } finally {
            if (isInitialHydration) {
              setIsSessionLoading(false);
            }
          }

          // Unauthenticated/error fallback in MySQL mode: load public globalConfig only.
          const publicGlobalConfig = await cachedRequest(
            'api:public-config',
            async () => {
              const pubRes = await apiRequest('/api/public-config');
              if (pubRes && pubRes.ok) {
                try {
                  const pubPayload = (await pubRes.json()) as {
                    ok: boolean;
                    globalConfig?: GlobalSecurityConfig;
                  };
                  if (pubPayload.ok && pubPayload.globalConfig) {
                    return pubPayload.globalConfig;
                  }
                } catch {
                  // Ignore parse fallback
                }
              }
              return INITIAL_GLOBAL_CONFIG;
            },
            { ttlMs: 60_000, force },
          );

          if (!authTokenRef.current && !hasHydratedSessionRef.current) {
            updateSessionRoleHint(null);
            setCurrentUserId(null);
            setState({
              users: [],
              exams: [],
              attempts: [],
              auditLogs: [],
              userSessions: [],
              globalConfig: publicGlobalConfig,
            });
          } else {
            setState((prev) => ({ ...prev, globalConfig: publicGlobalConfig }));
          }
          setDbStatusIfChanged({
            mode: 'mysql',
            host: health.host,
            port: health.port,
            database: health.database,
          });
        } finally {
          setIsBootstrapping(false);
          setIsRefreshing(false);
        }
      })();

      syncInFlightRef.current = run;
      try {
        await run;
      } finally {
        if (syncInFlightRef.current === run) {
          syncInFlightRef.current = null;
        }
      }
    },
    [setDbStatusIfChanged, updateSessionRoleHint],
  );

  useEffect(() => {
    void syncFromMysql(false);
  }, [syncFromMysql]);

  // Cross-tab sync applies only in local fallback mode (MySQL syncs via authenticated API)
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (isBootstrapping || mysqlEnabledRef.current) return;
      if (event.key === STORAGE_KEYS.STATE && event.newValue) {
        setState(loadState());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [isBootstrapping]);

  useEffect(() => {
    if (isBootstrapping || mysqlEnabledRef.current) return;
    try {
      localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));
    } catch (e) {
      console.error('Failed to persist state:', e);
    }
  }, [isBootstrapping, state]);

  useEffect(() => {
    if (isBootstrapping || mysqlEnabledRef.current) return;
    try {
      if (currentUserId) {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, currentUserId);
      } else {
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID);
      }
    } catch (e) {
      console.error('Failed to persist current user:', e);
    }
  }, [isBootstrapping, currentUserId]);

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === currentUserId && u.active) ?? null,
    [state.users, currentUserId],
  );
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const appendAudit = (
    prevLogs: AuditLogEntry[],
    actor: { id: string; name: string; role: UserRole },
    action: string,
    target: string,
    severity: AuditLogEntry['severity'] = 'info',
  ): AuditLogEntry[] => {
    const entry: AuditLogEntry = {
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action,
      target,
      severity,
      timestamp: new Date().toISOString(),
    };
    return [entry, ...prevLogs].slice(0, 100);
  };

  // --- Auth Actions ---

  const detectDeviceLabel = () => {
    if (typeof navigator === 'undefined') return 'Web Browser';
    const ua = navigator.userAgent;
    if (/Edg\//.test(ua)) return 'Edge Exam Client';
    if (/Firefox\//.test(ua)) return 'Firefox Exam Client';
    if (/Chrome\//.test(ua)) return 'Chrome Exam Client';
    if (/Safari\//.test(ua)) return 'Safari Exam Client';
    return 'Web Browser';
  };

  const recordLoginSession = useCallback((user: UserAccount) => {
    const now = new Date().toISOString();
    const deviceInfo = detectDeviceLabel();
    const sessionEntry: UserLoginSession = {
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userRole: user.role,
      identifier: user.identifier,
      departmentOrClass: user.departmentOrClass,
      status: 'online',
      loginAt: now,
      lastActiveAt: now,
      deviceInfo,
    };

    setState((prev) => ({
      ...prev,
      userSessions: [
        sessionEntry,
        ...prev.userSessions.filter((s) => s.userId !== user.id),
      ],
      auditLogs: appendAudit(
        prev.auditLogs,
        { id: user.id, name: user.name, role: user.role },
        'USER_LOGIN',
        `Masuk ke portal (${deviceInfo})`,
      ),
    }));
  }, []);

  const loginWithCredentials = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<{ ok: true; user: UserAccount } | { ok: false; error: string }> => {
      if (mysqlEnabledRef.current) {
        const deviceInfo = detectDeviceLabel();
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password, deviceInfo }),
        });
        if (!res) {
          return {
            ok: false,
            error: 'Tidak dapat menghubungi server. Periksa koneksi jaringan Anda.',
          };
        }
        let payload: {
          ok: boolean;
          token?: string;
          user?: UserAccount;
          globalConfig?: GlobalSecurityConfig;
          error?: string;
        } = { ok: false };
        try {
          payload = await res.json();
        } catch {
          return { ok: false, error: 'Respon server tidak valid.' };
        }
        if (!res.ok || !payload.ok || !payload.token || !payload.user) {
          return {
            ok: false,
            error:
              payload.error ||
              'Email atau kata sandi salah. Silakan periksa kembali dan coba lagi.',
          };
        }

        authTokenRef.current = payload.token;
        writeSessionPresenceHint(true);
        invalidateApiCache('api:session:data');
        invalidateApiCache('api:auth:me');
        updateSessionRoleHint(payload.user.role);
        setCurrentUserId(payload.user.id);
        setAuthStatus('authenticated');
        setState((prev) => ({
          ...prev,
          users: [payload.user!],
          globalConfig: payload.globalConfig ?? prev.globalConfig,
        }));
        setIsSessionLoading(true);

        try {
          const sessionResult = await cachedRequest<
            PlatformState | { __unauthorized: true } | null
          >(
            'api:session:data',
            async () => {
              const sessionRes = await apiRequest('/api/session/data', undefined, payload.token);
              if (sessionRes && sessionRes.ok) {
                const sessionPayload = (await sessionRes.json()) as {
                  ok: boolean;
                  data?: PlatformState;
                };
                if (sessionPayload.ok && sessionPayload.data) {
                  return sessionPayload.data;
                }
              }
              if (sessionRes && (sessionRes.status === 401 || sessionRes.status === 403)) {
                return { __unauthorized: true as const };
              }
              return null;
            },
            { ttlMs: 10_000, force: true, shouldCache: (data) => Boolean(data && !(data as any).__unauthorized) },
          );
          if (sessionResult && !(sessionResult as any).__unauthorized) {
            hasHydratedSessionRef.current = true;
            setState(sessionResult as PlatformState);
            setAuthStatus('authenticated');
          } else if (sessionResult && (sessionResult as any).__unauthorized) {
            authTokenRef.current = null;
            hasHydratedSessionRef.current = false;
            writeSessionPresenceHint(false);
            updateSessionRoleHint(null);
            setCurrentUserId(null);
            setAuthStatus('unauthenticated');
            return { ok: false, error: 'Sesi login tidak valid. Silakan coba masuk kembali.' };
          }
        } finally {
          setIsSessionLoading(false);
        }
        return { ok: true, user: payload.user };
      }

      await new Promise((resolve) => window.setTimeout(resolve, 350));

      const normalizedIdentifier = email.trim().toLowerCase();
      const matched = stateRef.current.users.find(
        (u) =>
          u.email.toLowerCase() === normalizedIdentifier ||
          (u.username || '').toLowerCase() === normalizedIdentifier,
      );
      if (!matched) {
        return {
          ok: false,
          error: 'Email atau kata sandi salah. Silakan periksa kembali dan coba lagi.',
        };
      }
      if (matched.rateLimitLocked) {
        return {
          ok: false,
          error:
            'Terlalu banyak percobaan login gagal. Akun terkunci sementara; hubungi Administrator untuk membuka kunci.',
        };
      }
      const storedLocalPass = matched.password || '';
      const isHashedLocal =
        storedLocalPass.startsWith('$2a$') ||
        storedLocalPass.startsWith('$2b$') ||
        storedLocalPass.startsWith('$2y$');
      const passwordMatches = isHashedLocal
        ? await (await loadBcrypt()).compare(password, storedLocalPass)
        : storedLocalPass === password;
      if (!passwordMatches) {
        const nextFailed = (matched.failedLoginAttempts ?? 0) + 1;
        const shouldLock = nextFailed >= 5;
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === matched.id
              ? {
                  ...u,
                  failedLoginAttempts: nextFailed,
                  rateLimitLocked: shouldLock,
                  rateLimitRemainingSeconds: shouldLock ? 900 : 0,
                }
              : u,
          ),
        }));
        return {
          ok: false,
          error: shouldLock
            ? 'Terlalu banyak percobaan login gagal (5 kali). Akun terkunci sementara; hubungi Administrator untuk pemulihan akses.'
            : 'Email atau kata sandi salah. Silakan periksa kembali dan coba lagi.',
        };
      }
      if (!matched.active) {
        return { ok: false, error: 'Akun Anda sedang dinonaktifkan oleh Administrator.' };
      }
      if (stateRef.current.globalConfig.maintenanceMode && matched.role !== 'admin') {
        return {
          ok: false,
          error: 'Sistem sedang dalam Mode Pemeliharaan. Hanya Admin yang dapat masuk.',
        };
      }
      const clearedUser: UserAccount = {
        ...matched,
        failedLoginAttempts: 0,
        rateLimitLocked: false,
        rateLimitRemainingSeconds: 0,
      };
      if (matched.failedLoginAttempts || matched.rateLimitLocked) {
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === matched.id ? clearedUser : u)),
        }));
      }
      updateSessionRoleHint(clearedUser.role);
      setCurrentUserId(clearedUser.id);
      recordLoginSession(clearedUser);
      return { ok: true, user: clearedUser };
    },
    [recordLoginSession, updateSessionRoleHint],
  );

  const loginAsUser = useCallback(
    (userId: string): { ok: true } | { ok: false; error: string } => {
      if (mysqlEnabledRef.current) {
        return {
          ok: false,
          error:
            'Akses cepat demo dinonaktifkan pada server MySQL. Masuk menggunakan email dan kata sandi resmi.',
        };
      }
      const matched = stateRef.current.users.find((u) => u.id === userId);
      if (!matched || !matched.active) {
        return { ok: false, error: 'Akun demo tidak tersedia atau sedang nonaktif.' };
      }
      if (stateRef.current.globalConfig.maintenanceMode && matched.role !== 'admin') {
        return { ok: false, error: 'Mode Pemeliharaan aktif. Hanya Admin yang dapat masuk.' };
      }
      updateSessionRoleHint(matched.role);
      setCurrentUserId(matched.id);
      recordLoginSession(matched);
      return { ok: true };
    },
    [recordLoginSession, updateSessionRoleHint],
  );

  const logout = useCallback(() => {
    const leavingId = currentUserIdRef.current;
    clearAllApiCache();
    writeSessionPresenceHint(false);
    updateSessionRoleHint(null);
    if (mysqlEnabledRef.current) {
      void authedApiRequest('/api/auth/logout', { method: 'POST' });
      authTokenRef.current = null;
      hasHydratedSessionRef.current = false;
      setIsSessionLoading(false);
      setCurrentUserId(null);
      setAuthStatus('unauthenticated');
      setState((prev) => ({
        users: [],
        exams: [],
        attempts: [],
        auditLogs: [],
        userSessions: [],
        globalConfig: prev.globalConfig,
      }));
      return;
    }

    if (leavingId) {
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        userSessions: prev.userSessions.map((s) =>
          s.userId === leavingId ? { ...s, status: 'offline', lastActiveAt: now } : s,
        ),
      }));
    }
    setCurrentUserId(null);
  }, [authedApiRequest, updateSessionRoleHint]);

  // --- Admin Actions ---

  const createUser = useCallback(
    (payload: Omit<UserAccount, 'id' | 'createdAt' | 'active'>) => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') return;
      const managedSet = new Set(
        getAdminManagedClasses(stateRef.current.globalConfig).map((c) => c.toLowerCase()),
      );
      const managedLookup = new Map(
        getAdminManagedClasses(stateRef.current.globalConfig).map((c) => [c.toLowerCase(), c]),
      );
      const assignedClasses =
        payload.role === 'guru'
          ? normalizeClassList(payload.assignedClasses ?? [])
              .filter((c) => managedSet.has(c.toLowerCase()))
              .map((c) => managedLookup.get(c.toLowerCase())!)
          : undefined;
      const newUser: UserAccount = {
        ...payload,
        assignedClasses,
        id: `usr-${payload.role}-${Date.now()}`,
        active: true,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        users: [newUser, ...prev.users],
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'USER_CREATED',
          `Menambahkan ${newUser.role.toUpperCase()}: ${newUser.name} (${newUser.email})`,
        ),
      }));
      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        void authedApiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            ...newUser,
            actor: { id: actor.id, name: actor.name, role: actor.role },
          }),
        });
      }
    },
    [authedApiRequest],
  );

  const createUsersBatch = useCallback(
    (payloads: Array<Omit<UserAccount, 'id' | 'createdAt' | 'active'>>): number => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin' || payloads.length === 0) return 0;
      const existingEmails = new Set(
        stateRef.current.users.map((u) => u.email.trim().toLowerCase()),
      );
      const managedLookup = new Map(
        getAdminManagedClasses(stateRef.current.globalConfig).map((c) => [c.toLowerCase(), c]),
      );
      const seenEmails = new Set<string>();
      const stamp = Date.now();
      const newUsers: UserAccount[] = [];

      payloads.forEach((p, idx) => {
        const email = p.email.trim().toLowerCase();
        if (!email || existingEmails.has(email) || seenEmails.has(email)) return;
        seenEmails.add(email);
        const assignedClasses =
          p.role === 'guru'
            ? normalizeClassList(p.assignedClasses ?? [])
                .map((c) => managedLookup.get(c.toLowerCase()))
                .filter((c): c is string => Boolean(c))
            : undefined;
        newUsers.push({
          ...p,
          assignedClasses,
          email,
          id: `usr-${p.role}-${stamp}-${idx}`,
          active: true,
          createdAt: new Date().toISOString(),
        });
      });

      if (newUsers.length === 0) return 0;

      const siswaCount = newUsers.filter((u) => u.role === 'siswa').length;
      const guruCount = newUsers.filter((u) => u.role === 'guru').length;
      const summaryParts: string[] = [];
      if (siswaCount > 0) summaryParts.push(`${siswaCount} Siswa`);
      if (guruCount > 0) summaryParts.push(`${guruCount} Guru`);
      const summaryText = summaryParts.join(' & ') || `${newUsers.length} Pengguna`;

      setState((prev) => ({
        ...prev,
        users: [...newUsers, ...prev.users],
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'USERS_IMPORTED',
          `Import massal ${summaryText} (${newUsers.length} akun baru)`,
        ),
      }));

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        void authedApiRequest('/api/users/batch', {
          method: 'POST',
          body: JSON.stringify({
            users: newUsers,
            summaryText,
            actor: { id: actor.id, name: actor.name, role: actor.role },
          }),
        });
      }

      return newUsers.length;
    },
    [authedApiRequest],
  );

  const updateTeacherAssignedClasses = useCallback(
    async (
      userId: string,
      assignedClasses: string[],
    ): Promise<{ ok: true; assignedClasses: string[] } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Hanya Administrator yang dapat mengatur penugasan kelas guru.' };
      }
      const target = stateRef.current.users.find((u) => u.id === userId);
      if (!target || target.role !== 'guru') {
        return { ok: false, error: 'Akun guru tidak ditemukan.' };
      }

      const managed = getAdminManagedClasses(stateRef.current.globalConfig);
      const managedLookup = new Map(managed.map((c) => [c.toLowerCase(), c]));
      const requested = normalizeClassList(assignedClasses);
      const canonical: string[] = [];
      for (const cls of requested) {
        const match = managedLookup.get(cls.toLowerCase());
        if (!match) {
          return {
            ok: false,
            error: `Kelas "${cls}" tidak terdaftar dalam daftar kelas resmi Admin.`,
          };
        }
        if (!canonical.includes(match)) canonical.push(match);
      }

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/users/${userId}/assigned-classes`, {
          method: 'PATCH',
          body: JSON.stringify({ assignedClasses: canonical }),
        });
        if (!res) {
          return { ok: false, error: 'Tidak dapat menghubungi server untuk menyimpan penugasan kelas.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          assignedClasses?: string[];
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          return { ok: false, error: payload.error || 'Gagal memperbarui penugasan kelas guru.' };
        }
        const savedClasses = Array.isArray(payload.assignedClasses)
          ? payload.assignedClasses
          : canonical;
        invalidateApiCache('api:session:data');
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === userId ? { ...u, assignedClasses: savedClasses } : u,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'TEACHER_CLASSES_ASSIGNED',
            `Menetapkan ${savedClasses.length} kelas (${savedClasses.join(', ') || 'Kosong'}) untuk ${target.name}`,
          ),
        }));
        return { ok: true, assignedClasses: savedClasses };
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId ? { ...u, assignedClasses: canonical } : u,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'TEACHER_CLASSES_ASSIGNED',
          `Menetapkan ${canonical.length} kelas (${canonical.join(', ') || 'Kosong'}) untuk ${target.name}`,
        ),
      }));
      return { ok: true, assignedClasses: canonical };
    },
    [authedApiRequest],
  );

  const toggleUserActive = useCallback(
    (userId: string) => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin' || userId === actor.id) return;
      const target = stateRef.current.users.find((u) => u.id === userId);
      if (!target) return;
      const nextActive = !target.active;

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? { ...u, active: nextActive } : u)),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          nextActive ? 'USER_ACTIVATED' : 'USER_SUSPENDED',
          `${target.name} (${target.role})`,
          nextActive ? 'info' : 'warning',
        ),
      }));

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        void authedApiRequest(`/api/users/${userId}/toggle`, {
          method: 'PATCH',
          body: JSON.stringify({
            active: nextActive,
            targetLabel: `${target.name} (${target.role})`,
            actor: { id: actor.id, name: actor.name, role: actor.role },
          }),
        });
      }
    },
    [authedApiRequest],
  );

  const deleteUser = useCallback(
    async (userId: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin' || userId === actor.id) {
        return { ok: false, error: 'Anda tidak memiliki izin menghapus akun ini.' };
      }
      const target = stateRef.current.users.find((u) => u.id === userId);
      if (!target) {
        return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
      }

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/users/${userId}`, { method: 'DELETE' });
        if (!res) {
          return { ok: false, error: 'Tidak dapat menghubungi server saat menghapus pengguna.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          return {
            ok: false,
            error: payload.error || 'Pengguna tidak dapat dihapus karena masih terkait data ujian.',
          };
        }
        invalidateApiCache('api:session:data');
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.filter((u) => u.id !== userId),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'USER_DELETED',
          `Menghapus akun ${target.name} (${target.email})`,
          'warning',
        ),
      }));
      return { ok: true };
    },
    [authedApiRequest],
  );

  const updateGlobalConfig = useCallback(
    (patch: Partial<GlobalSecurityConfig>) => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') return;
      const nextPatch: Partial<GlobalSecurityConfig> = { ...patch };
      if (nextPatch.managedClasses !== undefined) {
        const cleaned = normalizeClassList(nextPatch.managedClasses);
        if (cleaned.length === 0) return;
        nextPatch.managedClasses = cleaned;
      }
      const merged = { ...stateRef.current.globalConfig, ...nextPatch };
      setState((prev) => ({
        ...prev,
        globalConfig: { ...prev.globalConfig, ...nextPatch },
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'GLOBAL_SECURITY_UPDATED',
          nextPatch.managedClasses !== undefined
            ? `Memperbarui pengaturan daftar kelas & kebijakan keamanan`
            : `Memperbarui kebijakan keamanan platform`,
          'info',
        ),
      }));

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        invalidateApiCache('api:public-config');
        invalidateApiCache('api:admin:traffic');
        void authedApiRequest('/api/config/global', {
          method: 'PATCH',
          body: JSON.stringify({
            ...merged,
            actor: { id: actor.id, name: actor.name, role: actor.role },
          }),
        }).then((res) => {
          if (res && !res.ok) {
            void syncFromMysql(true);
          }
        });
      }
    },
    [authedApiRequest, syncFromMysql],
  );

  const resetDemoData = useCallback(() => {
    if (mysqlEnabledRef.current) {
      clearAllApiCache();
      void authedApiRequest('/api/admin/reset-demo', { method: 'POST' }).then(() =>
        syncFromMysql(true),
      );
      return;
    }
    const fresh = getDefaultState();
    setState(fresh);
    setCurrentUserId(null);
  }, [syncFromMysql, authedApiRequest]);

  // --- Guru / Exam Management Actions ---

  const getAttemptCountForExam = useCallback((examId: string, exam?: Exam | null): number => {
    const liveCount = stateRef.current.attempts.filter((a) => a.examId === examId).length;
    return Math.max(exam?.attemptCount ?? 0, liveCount);
  }, []);

  const fetchMyExams = useCallback(
    async (force = false): Promise<Exam[]> => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'guru' && actor.role !== 'admin')) return [];

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const myExams = await cachedRequest(
          `api:exams:mine:${actor.id}`,
          async (): Promise<Exam[]> => {
            const res = await authedApiRequest('/api/exams/mine');
            if (!res || !res.ok) {
              return stateRef.current.exams.filter((e) => e.createdBy === actor.id);
            }
            const payload = (await res.json()) as {
              ok: boolean;
              ownerId?: string;
              exams?: Exam[];
            };
            if (!payload.ok || !Array.isArray(payload.exams)) {
              return stateRef.current.exams.filter((e) => e.createdBy === actor.id);
            }
            const expectedOwner = payload.ownerId || actor.id;
            return payload.exams.filter((e) => e.createdBy === expectedOwner);
          },
          { ttlMs: 10_000, force },
        );

        // Keep local exams cache synchronized with authoritative server metadata for owned exams
        setState((prev) => {
          const mineMap = new Map(myExams.map((e) => [e.id, e]));
          let changed = false;
          const merged = prev.exams.map((e) => {
            const fresh = mineMap.get(e.id);
            if (!fresh) return e;
            if (
              e.title !== fresh.title ||
              e.subject !== fresh.subject ||
              e.status !== fresh.status ||
              e.token !== fresh.token ||
              e.attemptCount !== fresh.attemptCount ||
              e.questionCount !== fresh.questionCount
            ) {
              changed = true;
              return {
                ...fresh,
                questions: e.questions.length > 0 ? e.questions : fresh.questions,
              };
            }
            return e;
          });
          for (const fresh of myExams) {
            if (!merged.some((e) => e.id === fresh.id)) {
              changed = true;
              merged.unshift(fresh);
            }
          }
          return changed ? { ...prev, exams: merged } : prev;
        });

        return myExams;
      }

      return stateRef.current.exams
        .filter((e) => e.createdBy === actor.id)
        .map((e) => ({
          ...e,
          attemptCount: stateRef.current.attempts.filter((a) => a.examId === e.id).length,
        }));
    },
    [authedApiRequest],
  );

  const createExam = useCallback(
    (examData: Omit<Exam, 'id' | 'createdAt' | 'createdBy' | 'teacherName' | 'questions'>) => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'admin' && actor.role !== 'guru')) return '';
      const validation = validateExamTargetClassesForUser(
        examData.targetClasses,
        actor,
        stateRef.current.globalConfig,
      );
      if ('error' in validation) {
        return '';
      }

      const newId = `exam-${Date.now()}`;
      const newExam: Exam = {
        ...examData,
        targetClasses: validation.classes,
        id: newId,
        createdBy: actor.id,
        teacherName: actor.name,
        questions: [],
        questionCount: 0,
        totalPoints: 0,
        attemptCount: 0,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        exams: [newExam, ...prev.exams],
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'EXAM_CREATED',
          `Membuat paket ujian "${newExam.title}" (${newExam.token})`,
        ),
      }));

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix('api:exams:mine:');
        void authedApiRequest('/api/exams', {
          method: 'POST',
          body: JSON.stringify({
            exam: {
              id: newExam.id,
              title: newExam.title,
              subject: newExam.subject,
              targetClasses: newExam.targetClasses,
              scheduledDate: newExam.scheduledDate,
              scheduledStartTime: newExam.scheduledStartTime,
              token: newExam.token,
              durationMinutes: newExam.durationMinutes,
              passingScore: newExam.passingScore,
              status: newExam.status,
              security: newExam.security,
            },
          }),
        }).then((res) => {
          if (res && !res.ok) {
            void syncFromMysql(true);
          }
        });
      }
      return newId;
    },
    [authedApiRequest, syncFromMysql],
  );

  const updateExam = useCallback(
    async (
      examId: string,
      patch: Partial<Exam>,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'admin' && actor.role !== 'guru')) {
        return { ok: false, error: 'Anda tidak memiliki izin mengubah paket ujian.' };
      }
      const target = stateRef.current.exams.find((e) => e.id === examId);
      if (!target) {
        return { ok: false, error: 'Paket ujian tidak ditemukan.' };
      }
      if (actor.role === 'guru' && target.createdBy !== actor.id) {
        return { ok: false, error: 'Anda hanya dapat mengubah paket ujian milik sendiri.' };
      }

      const attemptCount = getAttemptCountForExam(examId, target);
      if (actor.role === 'guru') {
        const policy = getExamEditPolicy(
          target,
          actor,
          attemptCount,
          stateRef.current.globalConfig,
        );
        if (!policy.canEditMetadata) {
          return {
            ok: false,
            error: policy.lockReason || 'Paket ujian tidak dapat diubah pada status ini.',
          };
        }
        const nextClasses = patch.targetClasses ?? target.targetClasses;
        const classesChanged =
          nextClasses.length !== target.targetClasses.length ||
          nextClasses.some((c, i) => c !== target.targetClasses[i]);
        const nextSec = patch.security ?? target.security;
        const secChanged =
          nextSec.requireFullscreen !== target.security.requireFullscreen ||
          nextSec.blockShortcuts !== target.security.blockShortcuts ||
          nextSec.maxViolations !== target.security.maxViolations ||
          nextSec.shuffleQuestions !== target.security.shuffleQuestions ||
          nextSec.showResultToStudent !== target.security.showResultToStudent;
        const structureChanged =
          (patch.subject !== undefined && patch.subject !== target.subject) ||
          classesChanged ||
          (patch.scheduledDate !== undefined &&
            (patch.scheduledDate || undefined) !== (target.scheduledDate || undefined)) ||
          (patch.scheduledStartTime !== undefined &&
            (patch.scheduledStartTime || undefined) !== (target.scheduledStartTime || undefined)) ||
          (patch.durationMinutes !== undefined && patch.durationMinutes !== target.durationMinutes) ||
          (patch.passingScore !== undefined && patch.passingScore !== target.passingScore) ||
          secChanged;

        if (!policy.canEditStructure && structureChanged) {
          return {
            ok: false,
            error:
              policy.lockReason ||
              'Struktur paket ujian terkunci karena status ujian atau sudah adanya peserta.',
          };
        }
      }

      let sanitizedPatch: Partial<Exam> = { ...patch };
      if (patch.targetClasses !== undefined) {
        const validation = validateExamTargetClassesForUser(
          patch.targetClasses,
          actor,
          stateRef.current.globalConfig,
        );
        if ('error' in validation) {
          return { ok: false, error: validation.error };
        }
        sanitizedPatch = { ...sanitizedPatch, targetClasses: validation.classes };
      } else if (!isExamManageableByUser(target, actor, stateRef.current.globalConfig)) {
        return {
          ok: false,
          error: 'Paket ujian ini berada di luar penugasan kelas Admin Anda saat ini.',
        };
      }

      const updated = { ...target, ...sanitizedPatch };

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}`, {
          method: 'PATCH',
          body: JSON.stringify({ exam: updated }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk menyimpan perubahan.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          void syncFromMysql(true);
          return { ok: false, error: payload.error || 'Gagal memperbarui paket ujian.' };
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix('api:exams:mine:');
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) => (e.id === examId ? { ...e, ...sanitizedPatch } : e)),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'EXAM_UPDATED',
          `Memperbarui ujian "${updated.title}"`,
        ),
      }));

      return { ok: true };
    },
    [authedApiRequest, getAttemptCountForExam, syncFromMysql],
  );

  const updateExamStatus = useCallback(
    async (
      examId: string,
      status: ExamStatus,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };
      const target = stateRef.current.exams.find((e) => e.id === examId);
      if (!target) return { ok: false, error: 'Paket ujian tidak ditemukan.' };
      if (!isExamManageableByUser(target, actor, stateRef.current.globalConfig)) {
        return { ok: false, error: 'Anda tidak memiliki izin mengubah status paket ujian ini.' };
      }

      const attemptCount = getAttemptCountForExam(examId, target);
      if (actor.role === 'guru') {
        const policy = getExamEditPolicy(
          target,
          actor,
          attemptCount,
          stateRef.current.globalConfig,
        );
        if (policy.lifecycle === 'completed') {
          return {
            ok: false,
            error: 'Paket ujian berstatus Selesai bersifat arsip dan tidak dapat diubah.',
          };
        }
        if (status === 'published' && getExamQuestionCount(target) === 0) {
          return {
            ok: false,
            error: 'Tambahkan minimal 1 soal sebelum mempublikasikan paket ujian.',
          };
        }
        if (status === 'draft' && attemptCount > 0) {
          return {
            ok: false,
            error: `Ujian sudah diikuti oleh ${attemptCount} peserta sehingga tidak dapat dikembalikan ke Draf.`,
          };
        }
      }

      const updated = { ...target, status };

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}`, {
          method: 'PATCH',
          body: JSON.stringify({ exam: updated }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk mengubah status ujian.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          void syncFromMysql(true);
          return { ok: false, error: payload.error || 'Gagal memperbarui status ujian.' };
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix('api:exams:mine:');
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) => (e.id === examId ? { ...e, status } : e)),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          `EXAM_${status.toUpperCase()}`,
          `${target.title} (Token: ${target.token})`,
        ),
      }));

      return { ok: true };
    },
    [authedApiRequest, getAttemptCountForExam, syncFromMysql],
  );

  const deleteExam = useCallback(
    async (examId: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor) return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };
      const target = stateRef.current.exams.find((e) => e.id === examId);
      if (!target) return { ok: false, error: 'Paket ujian tidak ditemukan.' };

      const attemptCount = getAttemptCountForExam(examId, target);
      const deletePolicy = getExamDeletePolicy(
        target,
        actor,
        attemptCount,
        stateRef.current.globalConfig,
      );
      if (!deletePolicy.canDelete) {
        return {
          ok: false,
          error: deletePolicy.lockReason || 'Paket ujian tidak dapat dihapus sesuai aturan sistem.',
        };
      }

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}`, { method: 'DELETE' });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk menghapus paket ujian.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          void syncFromMysql(true);
          return { ok: false, error: payload.error || 'Paket ujian gagal dihapus.' };
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix('api:exams:mine:');
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.filter((e) => e.id !== examId),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'EXAM_DELETED',
          `Menghapus ujian "${target.title}"`,
          'warning',
        ),
      }));

      return { ok: true };
    },
    [authedApiRequest, getAttemptCountForExam, syncFromMysql],
  );

  const addQuestionToExam = useCallback(
    async (examId: string, question: Omit<Question, 'id'>): Promise<void> => {
      const actor = currentUserRef.current;
      if (!actor) throw new Error('Sesi pengguna tidak ditemukan.');
      const targetExam = stateRef.current.exams.find((e) => e.id === examId);
      if (!isExamManageableByUser(targetExam, actor, stateRef.current.globalConfig)) {
        throw new Error('Anda tidak memiliki izin mengelola soal pada paket ujian ini.');
      }
      if (actor.role === 'guru') {
        const policy = getExamEditPolicy(
          targetExam,
          actor,
          getAttemptCountForExam(examId, targetExam),
          stateRef.current.globalConfig,
        );
        if (!policy.canEditQuestions) {
          throw new Error(policy.lockReason || 'Soal tidak dapat ditambahkan pada status ujian ini.');
        }
      }
      const newQ: Question = {
        ...question,
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}/questions`, {
          method: 'POST',
          body: JSON.stringify({ question: newQ }),
        });
        if (!res) {
          throw new Error('Tidak dapat terhubung ke server. Soal belum disimpan.');
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
          totalInExam?: number;
          totalPointsInExam?: number;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error || 'Gagal menyimpan soal ke database.');
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix(`api:questions:list:${examId}:`);
        invalidateApiCache(`api:questions:full:${examId}`);
        setState((prev) => ({
          ...prev,
          exams: prev.exams.map((e) =>
            e.id === examId
              ? {
                  ...e,
                  questions: e.questions.length > 0 ? [...e.questions, newQ] : e.questions,
                  questionCount: payload.totalInExam ?? getExamQuestionCount(e) + 1,
                  totalPoints: payload.totalPointsInExam ?? getExamTotalPoints(e) + newQ.points,
                }
              : e,
          ),
        }));
        return;
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) =>
          e.id === examId
            ? {
                ...e,
                questions: [...e.questions, newQ],
                questionCount: getExamQuestionCount(e) + 1,
                totalPoints: getExamTotalPoints(e) + newQ.points,
              }
            : e,
        ),
      }));
    },
    [authedApiRequest],
  );

  const updateQuestionInExam = useCallback(
    async (examId: string, question: Question): Promise<void> => {
      const actor = currentUserRef.current;
      const targetExam = stateRef.current.exams.find((e) => e.id === examId);
      if (!isExamManageableByUser(targetExam, actor, stateRef.current.globalConfig)) {
        throw new Error('Anda tidak memiliki izin mengubah soal pada paket ujian ini.');
      }
      if (actor && actor.role === 'guru') {
        const policy = getExamEditPolicy(
          targetExam,
          actor,
          getAttemptCountForExam(examId, targetExam),
          stateRef.current.globalConfig,
        );
        if (!policy.canEditQuestions) {
          throw new Error(policy.lockReason || 'Soal tidak dapat diubah pada status ujian ini.');
        }
      }
      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}/questions/${question.id}`, {
          method: 'PUT',
          body: JSON.stringify({ question }),
        });
        if (!res) {
          throw new Error('Tidak dapat terhubung ke server. Perubahan soal belum disimpan.');
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
          totalInExam?: number;
          totalPointsInExam?: number;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error || 'Gagal memperbarui soal di database.');
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix(`api:questions:list:${examId}:`);
        invalidateApiCache(`api:questions:detail:${examId}:${question.id}`);
        invalidateApiCache(`api:questions:full:${examId}`);
        setState((prev) => ({
          ...prev,
          exams: prev.exams.map((e) => {
            if (e.id !== examId) return e;
            const prevQ = e.questions.find((q) => q.id === question.id);
            const nextQuestions = e.questions.map((q) => (q.id === question.id ? question : q));
            const deltaPoints = prevQ ? question.points - prevQ.points : 0;
            return {
              ...e,
              questions: nextQuestions,
              questionCount: payload.totalInExam ?? e.questionCount,
              totalPoints:
                payload.totalPointsInExam ??
                (nextQuestions.length > 0
                  ? nextQuestions.reduce((acc, q) => acc + q.points, 0)
                  : Math.max(0, getExamTotalPoints(e) + deltaPoints)),
            };
          }),
        }));
        return;
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) => {
          if (e.id !== examId) return e;
          const prevQ = e.questions.find((q) => q.id === question.id);
          const nextQuestions = e.questions.map((q) => (q.id === question.id ? question : q));
          const deltaPoints = prevQ ? question.points - prevQ.points : 0;
          return {
            ...e,
            questions: nextQuestions,
            totalPoints:
              nextQuestions.length > 0
                ? nextQuestions.reduce((acc, q) => acc + q.points, 0)
                : Math.max(0, getExamTotalPoints(e) + deltaPoints),
          };
        }),
      }));
    },
    [authedApiRequest],
  );

  const toggleQuestionStatus = useCallback(
    async (examId: string, questionId: string, active: boolean): Promise<void> => {
      const actor = currentUserRef.current;
      const targetExam = stateRef.current.exams.find((e) => e.id === examId);
      if (!isExamManageableByUser(targetExam, actor, stateRef.current.globalConfig)) {
        throw new Error('Anda tidak memiliki izin mengubah status soal pada paket ujian ini.');
      }
      if (actor && actor.role === 'guru') {
        const policy = getExamEditPolicy(
          targetExam,
          actor,
          getAttemptCountForExam(examId, targetExam),
          stateRef.current.globalConfig,
        );
        if (!policy.canEditQuestions) {
          throw new Error(policy.lockReason || 'Status soal tidak dapat diubah pada status ujian ini.');
        }
      }
      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}/questions/${questionId}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ active }),
        });
        if (!res) {
          throw new Error('Tidak dapat terhubung ke server. Status soal belum diperbarui.');
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error || 'Gagal memperbarui status soal.');
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix(`api:questions:list:${examId}:`);
        invalidateApiCache(`api:questions:detail:${examId}:${questionId}`);
        invalidateApiCache(`api:questions:full:${examId}`);
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) =>
          e.id === examId
            ? {
                ...e,
                questions: e.questions.map((q) => (q.id === questionId ? { ...q, active } : q)),
              }
            : e,
        ),
      }));
    },
    [authedApiRequest],
  );

  const deleteQuestionFromExam = useCallback(
    async (examId: string, questionId: string): Promise<void> => {
      const actor = currentUserRef.current;
      const targetExam = stateRef.current.exams.find((e) => e.id === examId);
      if (!isExamManageableByUser(targetExam, actor, stateRef.current.globalConfig)) {
        throw new Error('Anda tidak memiliki izin menghapus soal pada paket ujian ini.');
      }
      if (actor && actor.role === 'guru') {
        const policy = getExamEditPolicy(
          targetExam,
          actor,
          getAttemptCountForExam(examId, targetExam),
          stateRef.current.globalConfig,
        );
        if (!policy.canEditQuestions) {
          throw new Error(policy.lockReason || 'Soal tidak dapat dihapus pada status ujian ini.');
        }
      }
      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}/questions/${questionId}`, {
          method: 'DELETE',
        });
        if (!res) {
          throw new Error('Tidak dapat terhubung ke server. Soal belum dihapus.');
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
          totalInExam?: number;
          totalPointsInExam?: number;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error || 'Gagal menghapus soal.');
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix(`api:questions:list:${examId}:`);
        invalidateApiCache(`api:questions:detail:${examId}:${questionId}`);
        invalidateApiCache(`api:questions:full:${examId}`);
        setState((prev) => ({
          ...prev,
          exams: prev.exams.map((e) => {
            if (e.id !== examId) return e;
            const removedQ = e.questions.find((q) => q.id === questionId);
            const nextQuestions = e.questions.filter((q) => q.id !== questionId);
            return {
              ...e,
              questions: nextQuestions,
              questionCount: payload.totalInExam ?? Math.max(0, getExamQuestionCount(e) - 1),
              totalPoints:
                payload.totalPointsInExam ??
                (nextQuestions.length > 0
                  ? nextQuestions.reduce((acc, q) => acc + q.points, 0)
                  : Math.max(0, getExamTotalPoints(e) - (removedQ?.points ?? 0))),
            };
          }),
        }));
        return;
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) => {
          if (e.id !== examId) return e;
          const removedQ = e.questions.find((q) => q.id === questionId);
          const nextQuestions = e.questions.filter((q) => q.id !== questionId);
          return {
            ...e,
            questions: nextQuestions,
            questionCount: Math.max(0, getExamQuestionCount(e) - 1),
            totalPoints:
              nextQuestions.length > 0
                ? nextQuestions.reduce((acc, q) => acc + q.points, 0)
                : Math.max(0, getExamTotalPoints(e) - (removedQ?.points ?? 0)),
          };
        }),
      }));
    },
    [authedApiRequest],
  );

  const addQuestionsBatchToExam = useCallback(
    async (examId: string, questions: Omit<Question, 'id'>[], sourceLabel?: string): Promise<void> => {
      const actor = currentUserRef.current;
      if (!actor || questions.length === 0) return;
      const targetExam = stateRef.current.exams.find((e) => e.id === examId);
      if (!targetExam) return;
      if (!isExamManageableByUser(targetExam, actor, stateRef.current.globalConfig)) {
        throw new Error('Anda tidak memiliki izin menambahkan soal ke paket ujian ini.');
      }
      if (actor.role === 'guru') {
        const policy = getExamEditPolicy(
          targetExam,
          actor,
          getAttemptCountForExam(examId, targetExam),
          stateRef.current.globalConfig,
        );
        if (!policy.canEditQuestions) {
          throw new Error(policy.lockReason || 'Soal tidak dapat diimpor pada status ujian ini.');
        }
      }

      const stamp = Date.now();
      const newQuestions: Question[] = questions.map((q, idx) => ({
        ...q,
        id: `q-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      }));
      const addedPoints = newQuestions.reduce((acc, q) => acc + q.points, 0);

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/exams/${examId}/questions/batch`, {
          method: 'POST',
          body: JSON.stringify({
            questions: newQuestions,
            sourceLabel,
            actor: { id: actor.id, name: actor.name, role: actor.role },
          }),
        });
        if (!res) {
          throw new Error('Tidak dapat terhubung ke server. Import soal dibatalkan.');
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
          totalInExam?: number;
          totalPointsInExam?: number;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error || 'Gagal mengimpor soal ke database.');
        }
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix(`api:questions:list:${examId}:`);
        invalidateApiCache(`api:questions:full:${examId}`);
        setState((prev) => ({
          ...prev,
          exams: prev.exams.map((e) =>
            e.id === examId
              ? {
                  ...e,
                  questions: e.questions.length > 0 ? [...e.questions, ...newQuestions] : e.questions,
                  questionCount: payload.totalInExam ?? getExamQuestionCount(e) + newQuestions.length,
                  totalPoints: payload.totalPointsInExam ?? getExamTotalPoints(e) + addedPoints,
                }
              : e,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'QUESTIONS_IMPORTED',
            `Menyalin ${newQuestions.length} soal ke "${targetExam.title}"${sourceLabel ? ` (${sourceLabel})` : ''}`,
          ),
        }));
        return;
      }

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) =>
          e.id === examId
            ? {
                ...e,
                questions: [...e.questions, ...newQuestions],
                questionCount: getExamQuestionCount(e) + newQuestions.length,
                totalPoints: getExamTotalPoints(e) + addedPoints,
              }
            : e,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'QUESTIONS_IMPORTED',
          `Menyalin ${newQuestions.length} soal ke "${targetExam.title}"${sourceLabel ? ` (${sourceLabel})` : ''}`,
        ),
      }));
    },
    [authedApiRequest],
  );

  const copyQuestionsFromExam = useCallback(
    async (
      sourceExamId: string,
      targetExamId: string,
      questionIds: string[],
      sourceLabel?: string,
    ): Promise<{ copiedCount: number }> => {
      const actor = currentUserRef.current;
      if (!actor || questionIds.length === 0) return { copiedCount: 0 };
      const targetExam = stateRef.current.exams.find((e) => e.id === targetExamId);
      if (!targetExam) throw new Error('Paket ujian tujuan tidak ditemukan.');
      if (!isExamManageableByUser(targetExam, actor, stateRef.current.globalConfig)) {
        throw new Error('Anda tidak memiliki izin menyalin soal ke paket ujian ini.');
      }
      if (actor.role === 'guru') {
        const policy = getExamEditPolicy(
          targetExam,
          actor,
          getAttemptCountForExam(targetExamId, targetExam),
          stateRef.current.globalConfig,
        );
        if (!policy.canEditQuestions) {
          throw new Error(policy.lockReason || 'Soal tidak dapat disalin ke paket pada status ujian ini.');
        }
      }

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest(
          `/api/exams/${targetExamId}/questions/copy-from/${sourceExamId}`,
          {
            method: 'POST',
            body: JSON.stringify({
              questionIds,
              sourceLabel,
              actor: { id: actor.id, name: actor.name, role: actor.role },
            }),
          },
        );
        if (!res) {
          throw new Error('Tidak dapat menghubungi server untuk menyalin soal.');
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
          copiedCount?: number;
          addedPoints?: number;
          totalInExam?: number;
          totalPointsInExam?: number;
        };
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error || 'Gagal menyalin soal dari paket sumber.');
        }

        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix(`api:questions:list:${targetExamId}:`);
        invalidateApiCache(`api:questions:full:${targetExamId}`);

        setState((prev) => ({
          ...prev,
          exams: prev.exams.map((e) =>
            e.id === targetExamId
              ? {
                  ...e,
                  questions: [],
                  questionCount:
                    payload.totalInExam ??
                    getExamQuestionCount(e) + (payload.copiedCount ?? questionIds.length),
                  totalPoints:
                    payload.totalPointsInExam ??
                    getExamTotalPoints(e) + (payload.addedPoints ?? 0),
                }
              : e,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'QUESTIONS_IMPORTED',
            `Menyalin ${payload.copiedCount ?? questionIds.length} soal ke "${targetExam.title}"${sourceLabel ? ` (${sourceLabel})` : ''}`,
          ),
        }));
        return { copiedCount: payload.copiedCount ?? questionIds.length };
      }

      // Offline / localStorage fallback
      const sourceExam = stateRef.current.exams.find((e) => e.id === sourceExamId);
      if (!sourceExam) throw new Error('Paket ujian sumber tidak ditemukan.');
      const idSet = new Set(questionIds);
      const selected = sourceExam.questions.filter((q) => idSet.has(q.id));
      if (selected.length === 0) return { copiedCount: 0 };

      const stamp = Date.now();
      const cloned: Question[] = selected.map((q, idx) => ({
        ...q,
        id: `q-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        options: [...q.options],
        optionImages: q.optionImages ? [...q.optionImages] : undefined,
      }));
      const addedPoints = cloned.reduce((acc, q) => acc + q.points, 0);

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) =>
          e.id === targetExamId
            ? {
                ...e,
                questions: [...e.questions, ...cloned],
                questionCount: getExamQuestionCount(e) + cloned.length,
                totalPoints: getExamTotalPoints(e) + addedPoints,
              }
            : e,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'QUESTIONS_IMPORTED',
          `Menyalin ${cloned.length} soal ke "${targetExam.title}"${sourceLabel ? ` (${sourceLabel})` : ''}`,
        ),
      }));
      return { copiedCount: cloned.length };
    },
    [authedApiRequest],
  );

  const fetchQuestionsPage = useCallback(
    async (
      examId: string,
      params: {
        page: number;
        pageSize: number;
        search?: string;
        type?: 'all' | QuestionType;
        status?: 'all' | 'active' | 'inactive';
        force?: boolean;
      },
    ): Promise<PaginatedQuestionsResult> => {
      const page = Math.max(1, params.page || 1);
      const pageSize = Math.max(1, Math.min(100, params.pageSize || 15));
      const search = (params.search ?? '').trim();
      const type = params.type ?? 'all';
      const status = params.status ?? 'all';

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const qs = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          search,
          type,
          status,
        }).toString();

        const result = await cachedRequest(
          `api:questions:list:${examId}:${qs}`,
          async (): Promise<PaginatedQuestionsResult> => {
            const res = await authedApiRequest(`/api/exams/${examId}/questions?${qs}`);
            if (!res || !res.ok) {
              throw new Error('Gagal memuat daftar soal dari server.');
            }
            const payload = (await res.json()) as {
              ok: boolean;
              error?: string;
            } & PaginatedQuestionsResult;
            if (!payload.ok) {
              throw new Error(payload.error || 'Gagal memuat daftar soal.');
            }
            return {
              items: payload.items ?? [],
              total: payload.total ?? 0,
              totalInExam: payload.totalInExam ?? 0,
              totalPointsInExam: payload.totalPointsInExam ?? 0,
              page: payload.page ?? page,
              pageSize: payload.pageSize ?? pageSize,
              totalPages: payload.totalPages ?? 1,
            };
          },
          { ttlMs: 15_000, force: params.force },
        );

        // Keep exam card summary counts synced with backend totals
        setState((prev) => {
          const target = prev.exams.find((e) => e.id === examId);
          if (
            !target ||
            (target.questionCount === result.totalInExam &&
              target.totalPoints === result.totalPointsInExam)
          ) {
            return prev;
          }
          return {
            ...prev,
            exams: prev.exams.map((e) =>
              e.id === examId
                ? {
                    ...e,
                    questionCount: result.totalInExam,
                    totalPoints: result.totalPointsInExam,
                  }
                : e,
            ),
          };
        });

        return result;
      }

      // Local / Offline mode fallback pagination & filtering
      const exam = stateRef.current.exams.find((e) => e.id === examId);
      const allQs = exam?.questions ?? [];
      const totalInExam = allQs.length;
      const totalPointsInExam = allQs.reduce((acc, q) => acc + q.points, 0);
      const lowerSearch = search.toLowerCase();

      const indexed = allQs.map((q, idx) => ({ q, rowNumber: idx + 1 }));
      const filtered = indexed.filter(({ q }) => {
        if (type !== 'all' && q.type !== type) return false;
        const active = q.active !== false;
        if (status === 'active' && !active) return false;
        if (status === 'inactive' && active) return false;
        if (lowerSearch) {
          const hay = [q.code, q.subject, q.classLevel, q.topic, q.text]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(lowerSearch)) return false;
        }
        return true;
      });

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const startIdx = (safePage - 1) * pageSize;
      const items: QuestionSummaryItem[] = filtered
        .slice(startIdx, startIdx + pageSize)
        .map(({ q, rowNumber }) => ({
          id: q.id,
          rowNumber,
          code: q.code,
          subject: q.subject,
          classLevel: q.classLevel,
          topic: q.topic,
          type: q.type,
          textPreview: q.text.slice(0, 140),
          isTextTruncated: q.text.length > 140,
          active: q.active !== false,
          points: q.points,
          hasMedia: Boolean(
            q.imageUrl || (Array.isArray(q.optionImages) && q.optionImages.some(Boolean)),
          ),
        }));

      return {
        items,
        total,
        totalInExam,
        totalPointsInExam,
        page: safePage,
        pageSize,
        totalPages,
      };
    },
    [authedApiRequest],
  );

  const fetchQuestionDetail = useCallback(
    async (
      examId: string,
      questionId: string,
      force = false,
    ): Promise<QuestionDetailResult | null> => {
      if (mysqlEnabledRef.current && authTokenRef.current) {
        return cachedRequest(
          `api:questions:detail:${examId}:${questionId}`,
          async (): Promise<QuestionDetailResult | null> => {
            const res = await authedApiRequest(`/api/exams/${examId}/questions/${questionId}`);
            if (!res || !res.ok) return null;
            const payload = (await res.json()) as {
              ok: boolean;
              question?: Question;
              canViewAnswerKey?: boolean;
              media?: QuestionDetailResult['media'];
            };
            if (!payload.ok || !payload.question) return null;
            return {
              question: payload.question,
              canViewAnswerKey: payload.canViewAnswerKey !== false,
              media: payload.media,
            };
          },
          { ttlMs: 30_000, force },
        );
      }

      const exam = stateRef.current.exams.find((e) => e.id === examId);
      const q = exam?.questions.find((item) => item.id === questionId);
      if (!exam || !q) return null;
      const actor = currentUserRef.current;
      const canViewAnswerKey = Boolean(
        actor && (actor.role === 'admin' || exam.createdBy === actor.id),
      );
      return {
        question: canViewAnswerKey
          ? q
          : { ...q, correctAnswer: '', explanation: undefined },
        canViewAnswerKey,
      };
    },
    [authedApiRequest],
  );

  const ensureExamQuestionsLoaded = useCallback(
    async (examId: string, force = false): Promise<Question[]> => {
      const existing = stateRef.current.exams.find((e) => e.id === examId);
      if (!existing) return [];
      const actor = currentUserRef.current;
      const canViewAnswerKey = Boolean(
        actor && (actor.role === 'admin' || existing.createdBy === actor.id),
      );
      const redactIfNeeded = (list: Question[]): Question[] =>
        canViewAnswerKey
          ? list
          : list.map((q) => ({ ...q, correctAnswer: '', explanation: undefined }));

      if (!force && (existing.questions.length > 0 || getExamQuestionCount(existing) === 0)) {
        return redactIfNeeded(existing.questions);
      }
      if (!mysqlEnabledRef.current || !authTokenRef.current) {
        return redactIfNeeded(existing.questions);
      }

      const questions = await cachedRequest(
        `api:questions:full:${examId}`,
        async (): Promise<Question[]> => {
          const res = await authedApiRequest(`/api/exams/${examId}/questions/full`);
          if (!res || !res.ok) return redactIfNeeded(existing.questions);
          const payload = (await res.json()) as { ok: boolean; questions?: Question[] };
          return payload.ok && Array.isArray(payload.questions)
            ? payload.questions
            : redactIfNeeded(existing.questions);
        },
        { ttlMs: 30_000, force },
      );

      setState((prev) => ({
        ...prev,
        exams: prev.exams.map((e) =>
          e.id === examId
            ? {
                ...e,
                questions,
                questionCount: questions.length,
                totalPoints: questions.reduce((acc, q) => acc + q.points, 0),
              }
            : e,
        ),
      }));

      return questions;
    },
    [authedApiRequest],
  );

  const duplicateExamForTeacher = useCallback(
    async (sourceExamId: string): Promise<string> => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'admin' && actor.role !== 'guru')) return '';
      const source = stateRef.current.exams.find((e) => e.id === sourceExamId);
      if (!source) return '';

      const allowedClasses = getUserAllowedExamClasses(actor, stateRef.current.globalConfig);
      if (actor.role === 'guru' && allowedClasses.length === 0) {
        return '';
      }

      const newId = `exam-${Date.now()}`;
      const newToken = generateExamToken();

      if (mysqlEnabledRef.current && authTokenRef.current) {
        invalidateApiCache('api:session:data');
        invalidateApiCachePrefix('api:exams:mine:');
        const res = await authedApiRequest(`/api/exams/${sourceExamId}/duplicate`, {
          method: 'POST',
          body: JSON.stringify({
            newExamId: newId,
            token: newToken,
          }),
        });
        if (res && res.ok) {
          const payload = (await res.json()) as { ok: boolean; exam?: Exam };
          if (payload.ok && payload.exam) {
            const createdExam = payload.exam;
            setState((prev) => ({
              ...prev,
              exams: [createdExam, ...prev.exams],
              auditLogs: appendAudit(
                prev.auditLogs,
                actor,
                'EXAM_DUPLICATED',
                `Menyalin paket ujian "${source.title}" dari ${source.teacherName} (${getExamQuestionCount(createdExam)} soal)`,
              ),
            }));
            return createdExam.id;
          }
        }
        return '';
      }

      const allowedLookup = new Map(allowedClasses.map((c) => [c.toLowerCase(), c]));
      const intersected = source.targetClasses
        .map((c) => allowedLookup.get(c.toLowerCase()))
        .filter((c): c is string => Boolean(c));
      const sanitizedTargetClasses =
        actor.role === 'guru'
          ? intersected.length > 0
            ? intersected
            : [allowedClasses[0]]
          : source.targetClasses.length > 0
            ? [...source.targetClasses]
            : allowedClasses.length > 0
              ? [allowedClasses[0]]
              : ['XII IPA 1'];

      const stamp = Date.now();
      const clonedQuestions: Question[] = source.questions.map((q, idx) => ({
        ...q,
        id: `q-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        options: [...q.options],
        optionImages: q.optionImages ? [...q.optionImages] : undefined,
      }));

      const newExam: Exam = {
        ...source,
        id: newId,
        title: `${source.title} (Salinan)`,
        targetClasses: sanitizedTargetClasses,
        token: newToken,
        status: 'draft',
        createdBy: actor.id,
        teacherName: actor.name,
        questions: clonedQuestions,
        questionCount: clonedQuestions.length,
        totalPoints: clonedQuestions.reduce((acc, q) => acc + q.points, 0),
        security: { ...source.security },
        createdAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        exams: [newExam, ...prev.exams],
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'EXAM_DUPLICATED',
          `Menyalin paket ujian "${source.title}" dari ${source.teacherName} (${clonedQuestions.length} soal)`,
        ),
      }));

      return newId;
    },
    [authedApiRequest],
  );

  // --- Proctoring & Student Attempt Actions ---

  const startOrResumeAttempt = useCallback(
    async (
      exam: Exam,
      student: UserAccount,
    ): Promise<{ ok: true; attempt: ExamAttempt } | { ok: false; error: string }> => {
      const existing = stateRef.current.attempts.find(
        (a) => a.examId === exam.id && a.studentId === student.id && a.status === 'in_progress',
      );
      const maxScore = exam.questions
        .filter((q) => isQuestionActive(q))
        .reduce((acc, q) => acc + q.points, 0);
      const candidateId =
        existing?.id ?? `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        const res = await authedApiRequest('/api/attempts/start', {
          method: 'POST',
          body: JSON.stringify({
            attempt: { id: candidateId, examId: exam.id },
            token: exam.token,
            examTitle: exam.title,
          }),
        });
        if (!res) {
          return {
            ok: false,
            error: 'Gagal menghubungi server ujian. Silakan coba lagi.',
          };
        }
        let payload: {
          ok: boolean;
          attemptId?: string;
          resumed?: boolean;
          state?: {
            startedAt?: string;
            elapsedSeconds?: number;
            answers?: Record<string, string>;
            flaggedQuestions?: string[];
            violations?: Violation[];
            cameraStatus?: 'active' | 'denied' | 'unavailable';
          };
          error?: string;
        } = { ok: false };
        try {
          payload = await res.json();
        } catch {
          return { ok: false, error: 'Respon server tidak valid.' };
        }
        if (!res.ok || !payload.ok) {
          return {
            ok: false,
            error: payload.error || 'Sesi ujian tidak dapat dimulai saat ini.',
          };
        }

        const resolvedId = payload.attemptId ?? candidateId;
        const srvState = payload.state;
        const hydratedAttempt: ExamAttempt = {
          id: resolvedId,
          examId: exam.id,
          examTitle: exam.title,
          studentId: student.id,
          studentName: student.name,
          studentIdentifier: student.identifier,
          studentClass: student.departmentOrClass,
          status: 'in_progress',
          startedAt: srvState?.startedAt ?? existing?.startedAt ?? new Date().toISOString(),
          elapsedSeconds: srvState?.elapsedSeconds ?? existing?.elapsedSeconds ?? 0,
          answers: srvState?.answers ?? existing?.answers ?? {},
          flaggedQuestions: srvState?.flaggedQuestions ?? existing?.flaggedQuestions ?? [],
          violations: srvState?.violations ?? existing?.violations ?? [],
          score: 0,
          maxScore,
          percentage: 0,
          passed: false,
          cameraStatus: srvState?.cameraStatus ?? existing?.cameraStatus,
        };
        setState((prev) => ({
          ...prev,
          attempts: [hydratedAttempt, ...prev.attempts.filter((a) => a.id !== resolvedId)],
          auditLogs: payload.resumed
            ? prev.auditLogs
            : appendAudit(prev.auditLogs, student, 'EXAM_STARTED', `${exam.title}`),
        }));
        return { ok: true, attempt: hydratedAttempt };
      }

      if (existing) {
        return { ok: true, attempt: existing };
      }

      const newAttempt: ExamAttempt = {
        id: candidateId,
        examId: exam.id,
        examTitle: exam.title,
        studentId: student.id,
        studentName: student.name,
        studentIdentifier: student.identifier,
        studentClass: student.departmentOrClass,
        status: 'in_progress',
        startedAt: new Date().toISOString(),
        elapsedSeconds: 0,
        answers: {},
        flaggedQuestions: [],
        violations: [],
        score: 0,
        maxScore,
        percentage: 0,
        passed: false,
      };

      setState((prev) => ({
        ...prev,
        attempts: [newAttempt, ...prev.attempts],
        auditLogs: appendAudit(prev.auditLogs, student, 'EXAM_STARTED', `${exam.title}`),
      }));

      return { ok: true, attempt: newAttempt };
    },
    [authedApiRequest],
  );

  const updateAttemptProgress = useCallback(
    async (
      attemptId: string,
      answers: Record<string, string>,
      flaggedQuestions: string[],
      elapsedSeconds: number,
    ): Promise<boolean> => {
      const existing = stateRef.current.attempts.find((a) => a.id === attemptId);
      if (existing) {
        saveAttemptDraft({
          attemptId,
          studentId: existing.studentId,
          examId: existing.examId,
          answers,
          flaggedQuestions,
          elapsedSeconds,
          savedAt: new Date().toISOString(),
          dirty: true,
        });
      }

      setState((prev) => ({
        ...prev,
        attempts: prev.attempts.map((a) =>
          a.id === attemptId ? { ...a, answers, flaggedQuestions, elapsedSeconds } : a,
        ),
      }));

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest(`/api/attempts/${attemptId}/progress`, {
          method: 'PATCH',
          body: JSON.stringify({ answers, flaggedQuestions, elapsedSeconds }),
        });
        if (res && res.ok) {
          markAttemptDraftSynced(attemptId);
          return true;
        }
        return false;
      }

      markAttemptDraftSynced(attemptId);
      return true;
    },
    [authedApiRequest],
  );

  const updateAttemptCamera = useCallback(
    (
      attemptId: string,
      cameraStatus: 'active' | 'denied' | 'unavailable',
      cameraSnapshot?: string,
    ) => {
      setState((prev) => ({
        ...prev,
        attempts: prev.attempts.map((a) =>
          a.id === attemptId
            ? {
                ...a,
                cameraStatus,
                cameraSnapshot: cameraSnapshot ?? a.cameraSnapshot,
              }
            : a,
        ),
      }));

      if (mysqlEnabledRef.current) {
        void authedApiRequest(`/api/attempts/${attemptId}/camera`, {
          method: 'PATCH',
          body: JSON.stringify({ cameraStatus, cameraSnapshot }),
        });
      }
    },
    [authedApiRequest],
  );

  const recordViolationOnAttempt = useCallback(
    (attemptId: string, violation: Violation, shouldLock: boolean) => {
      const target = stateRef.current.attempts.find((a) => a.id === attemptId);

      setState((prev) => {
        const current = prev.attempts.find((a) => a.id === attemptId);
        if (!current) return prev;
        const nextLogs = shouldLock
          ? appendAudit(
              prev.auditLogs,
              {
                id: current.studentId,
                name: current.studentName,
                role: 'siswa',
              },
              'SESSION_AUTO_LOCKED',
              `${current.examTitle} (${current.violations.length + 1} pelanggaran)`,
              'critical',
            )
          : prev.auditLogs;

        return {
          ...prev,
          attempts: prev.attempts.map((a) =>
            a.id === attemptId
              ? {
                  ...a,
                  status: shouldLock ? 'locked' : a.status,
                  violations: [...a.violations, violation],
                }
              : a,
          ),
          auditLogs: nextLogs,
        };
      });

      if (mysqlEnabledRef.current) {
        void authedApiRequest(`/api/attempts/${attemptId}/violations`, {
          method: 'POST',
          body: JSON.stringify({
            violation,
            shouldLock,
            examTitle: target?.examTitle,
            actor: target
              ? { id: target.studentId, name: target.studentName, role: 'siswa' }
              : undefined,
          }),
        });
      }
    },
    [authedApiRequest],
  );

  const submitAttempt = useCallback(
    async (
      attemptId: string,
      exam: Exam,
      answers: Record<string, string>,
      flaggedQuestions: string[],
      elapsedSeconds: number,
      options?: { submissionReason?: 'manual' | 'timeout' },
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const target = stateRef.current.attempts.find((a) => a.id === attemptId);
      const submissionReason: 'manual' | 'timeout' = options?.submissionReason ?? 'manual';
      const activeQuestions = exam.questions.filter((q) => isQuestionActive(q));
      const unansweredActive = activeQuestions.filter((q) => !isQuestionAnswered(q, answers[q.id]));

      if (submissionReason !== 'timeout' && unansweredActive.length > 0) {
        if (target) {
          saveAttemptDraft({
            attemptId,
            studentId: target.studentId,
            examId: exam.id,
            answers,
            flaggedQuestions,
            elapsedSeconds,
            savedAt: new Date().toISOString(),
            dirty: mysqlEnabledRef.current,
          });
        }
        setState((prev) => ({
          ...prev,
          attempts: prev.attempts.map((a) =>
            a.id === attemptId && a.status === 'in_progress'
              ? {
                  ...a,
                  answers,
                  flaggedQuestions,
                  elapsedSeconds: Math.max(a.elapsedSeconds, elapsedSeconds),
                }
              : a,
          ),
        }));
        if (mysqlEnabledRef.current) {
          void authedApiRequest(`/api/attempts/${attemptId}/progress`, {
            method: 'PUT',
            body: JSON.stringify({ answers, flaggedQuestions, elapsedSeconds }),
          });
        }
        return {
          ok: false,
          error: `Masih ada ${unansweredActive.length} soal yang belum dijawab. Lengkapi seluruh soal sebelum mengumpulkan ujian.`,
        };
      }

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        const requestBody = JSON.stringify({
          answers,
          flaggedQuestions,
          elapsedSeconds,
          examTitle: exam.title,
          submissionReason,
        });

        let res = await authedApiRequest(`/api/attempts/${attemptId}/submit`, {
          method: 'POST',
          body: requestBody,
        });
        if (!res || (!res.ok && res.status >= 500)) {
          await new Promise((resolve) => setTimeout(resolve, 900));
          res = await authedApiRequest(`/api/attempts/${attemptId}/submit`, {
            method: 'POST',
            body: requestBody,
          });
        }

        if (!res) {
          if (target) {
            saveAttemptDraft({
              attemptId,
              studentId: target.studentId,
              examId: exam.id,
              answers,
              flaggedQuestions,
              elapsedSeconds,
              savedAt: new Date().toISOString(),
              dirty: true,
            });
          }
          return {
            ok: false,
            error: 'Koneksi ke server terputus saat mengirim jawaban. Jawaban Anda aman tersimpan di perangkat — silakan tekan Kirim Ulang.',
          };
        }

        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
          result?: {
            score: number;
            maxScore: number;
            percentage: number;
            passed: boolean;
            submittedAt: string;
            reviewQuestions?: Array<{
              id: string;
              correctAnswer: string;
              explanation?: string;
            }>;
          };
        };

        if (!res.ok || !payload.ok || !payload.result) {
          return {
            ok: false,
            error: payload.error || 'Server belum dapat mengonfirmasi pengumpulan ujian. Silakan coba kirim ulang.',
          };
        }

        const srv = payload.result;
        const reviewMap = new Map(
          (srv.reviewQuestions ?? []).map((rq) => [rq.id, rq]),
        );
        clearAttemptDraft(attemptId);
        setState((prev) => {
          const current = prev.attempts.find((a) => a.id === attemptId);
          const nextAttempts = current
            ? prev.attempts.map((a) =>
                a.id === attemptId
                  ? {
                      ...a,
                      status: 'submitted' as const,
                      submittedAt: srv.submittedAt,
                      elapsedSeconds,
                      answers,
                      flaggedQuestions,
                      score: srv.score,
                      maxScore: srv.maxScore,
                      percentage: srv.percentage,
                      passed: srv.passed,
                    }
                  : a,
              )
            : prev.attempts;
          const nextExams =
            reviewMap.size > 0
              ? prev.exams.map((ex) =>
                  ex.id === exam.id
                    ? {
                        ...ex,
                        questions: ex.questions.map((q) => {
                          const rev = reviewMap.get(q.id);
                          return rev
                            ? {
                                ...q,
                                correctAnswer: rev.correctAnswer,
                                explanation: rev.explanation,
                              }
                            : q;
                        }),
                      }
                    : ex,
                )
              : prev.exams;
          return {
            ...prev,
            exams: nextExams,
            attempts: nextAttempts,
          };
        });
        return { ok: true };
      }

      let score = 0;
      let maxScore = 0;
      activeQuestions.forEach((q) => {
        maxScore += q.points;
        if (isQuestionAnswerCorrect(q, answers[q.id])) {
          score += q.points;
        }
      });
      const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
      const passed = percentage >= exam.passingScore;
      const submittedAt = new Date().toISOString();

      clearAttemptDraft(attemptId);
      setState((prev) => {
        const current = prev.attempts.find((a) => a.id === attemptId);
        if (!current) return prev;
        const finalized: ExamAttempt = {
          ...current,
          status: 'submitted',
          submittedAt,
          elapsedSeconds,
          answers,
          flaggedQuestions,
          score,
          maxScore,
          percentage,
          passed,
        };
        return {
          ...prev,
          attempts: prev.attempts.map((a) => (a.id === attemptId ? finalized : a)),
          auditLogs: appendAudit(
            prev.auditLogs,
            {
              id: current.studentId,
              name: current.studentName,
              role: 'siswa',
            },
            'EXAM_SUBMITTED',
            `${exam.title} — Nilai: ${percentage}%`,
          ),
        };
      });
      return { ok: true };
    },
    [authedApiRequest],
  );

  const unlockAttempt = useCallback(
    (attemptId: string) => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') return;
      const target = stateRef.current.attempts.find((a) => a.id === attemptId);
      if (!target) return;
      const savedCount = Object.keys(target.answers).length;
      const label = `Reset ujian ${target.studentName} pada ${target.examTitle} (${savedCount} jawaban tersimpan tetap aman)`;

      setState((prev) => ({
        ...prev,
        attempts: prev.attempts.map((a) =>
          a.id === attemptId
            ? {
                ...a,
                status: 'in_progress',
                violations: [],
                cameraStatus: undefined,
              }
            : a,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'ADMIN_EXAM_RESET',
          label,
          'warning',
        ),
      }));

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        void authedApiRequest(`/api/attempts/${attemptId}/unlock`, {
          method: 'POST',
          body: JSON.stringify({
            targetLabel: label,
            actor: { id: actor.id, name: actor.name, role: actor.role },
          }),
        });
      }
    },
    [authedApiRequest],
  );

  const deleteAttempt = useCallback(
    (attemptId: string) => {
      const actor = currentUserRef.current;
      if (!actor) return;
      const target = stateRef.current.attempts.find((a) => a.id === attemptId);
      if (!target) return;
      const targetExam = stateRef.current.exams.find((e) => e.id === target.examId);
      if (!isExamManageableByUser(targetExam, actor, stateRef.current.globalConfig)) return;

      setState((prev) => ({
        ...prev,
        attempts: prev.attempts.filter((a) => a.id !== attemptId),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'ATTEMPT_RESET',
          `Mereset percobaan ujian ${target.studentName}`,
          'warning',
        ),
      }));

      if (mysqlEnabledRef.current) {
        invalidateApiCache('api:session:data');
        void authedApiRequest(`/api/attempts/${attemptId}`, { method: 'DELETE' });
      }
    },
    [authedApiRequest],
  );

  // --- Admin Backup & Restore ---

  const downloadBackupJson = useCallback(async (): Promise<{
    ok: boolean;
    filename?: string;
    error?: string;
  }> => {
    const actor = currentUserRef.current;
    if (!actor || actor.role !== 'admin') {
      return { ok: false, error: 'Hanya Administrator yang dapat mengunduh backup.' };
    }
    const { downloadTextFile, formatBackupTimestamp } = await import('../utils/backupData');
    const stamp = formatBackupTimestamp();
    const filename = `aura-exam-backup-${stamp}.json`;

    if (mysqlEnabledRef.current) {
      const res = await authedApiRequest('/api/admin/backup/json');
      if (!res) {
        return { ok: false, error: 'Gagal menghubungi server untuk membuat backup JSON.' };
      }
      const payload = (await res.json().catch(() => ({ ok: false }))) as {
        ok: boolean;
        archive?: BackupArchive;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.archive) {
        return { ok: false, error: payload.error || 'Gagal membuat backup JSON dari server.' };
      }
      downloadTextFile(
        JSON.stringify(payload.archive, null, 2),
        filename,
        'application/json;charset=utf-8;',
      );
      invalidateApiCache('api:session:data');
      setState((prev) => ({
        ...prev,
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'BACKUP_JSON_CREATED',
          `Mengunduh backup JSON (${payload.archive!.summary.users} akun, ${payload.archive!.summary.exams} ujian)`,
        ),
      }));
      return { ok: true, filename };
    }

    const { archive, jsonText } = await buildBackupJsonAsync(stateRef.current, actor.name, 'local');
    downloadTextFile(jsonText, filename, 'application/json;charset=utf-8;');
    setState((prev) => ({
      ...prev,
      auditLogs: appendAudit(
        prev.auditLogs,
        actor,
        'BACKUP_JSON_CREATED',
        `Mengunduh backup JSON (${archive.summary.users} akun, ${archive.summary.exams} ujian)`,
      ),
    }));
    return { ok: true, filename };
  }, [authedApiRequest]);

  const downloadBackupSql = useCallback(async (): Promise<{
    ok: boolean;
    filename?: string;
    error?: string;
  }> => {
    const actor = currentUserRef.current;
    if (!actor || actor.role !== 'admin') {
      return { ok: false, error: 'Hanya Administrator yang dapat mengunduh backup SQL.' };
    }
    const { downloadTextFile, formatBackupTimestamp } = await import('../utils/backupData');
    const stamp = formatBackupTimestamp();
    const filename = `aura-exam-backup-${stamp}.sql`;

    if (mysqlEnabledRef.current) {
      const res = await authedApiRequest('/api/admin/backup/sql');
      if (!res) {
        return { ok: false, error: 'Gagal menghubungi server untuk membuat backup SQL.' };
      }
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        return { ok: false, error: errPayload.error || 'Gagal mengekspor dump SQL.' };
      }
      const sqlText = await res.text();
      downloadTextFile(sqlText, filename, 'application/sql;charset=utf-8;');
      invalidateApiCache('api:session:data');
      setState((prev) => ({
        ...prev,
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'BACKUP_SQL_CREATED',
          `Mengunduh dump SQL (${prev.users.length} akun, ${prev.exams.length} ujian)`,
        ),
      }));
      return { ok: true, filename };
    }

    const currentSnapshot = stateRef.current;
    const sqlText = await buildBackupSqlAsync(currentSnapshot, actor.name);
    downloadTextFile(sqlText, filename, 'application/sql;charset=utf-8;');
    setState((prev) => ({
      ...prev,
      auditLogs: appendAudit(
        prev.auditLogs,
        actor,
        'BACKUP_SQL_CREATED',
        `Mengunduh dump SQL (${currentSnapshot.users.length} akun, ${currentSnapshot.exams.length} ujian)`,
      ),
    }));
    return { ok: true, filename };
  }, [authedApiRequest]);

  const restoreFromBackup = useCallback(
    async (
      archive: BackupArchive,
      mode: 'merge' | 'replace',
    ): Promise<{ ok: boolean; message?: string; error?: string }> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Hanya Administrator yang dapat memulihkan data backup.' };
      }

      if (mysqlEnabledRef.current) {
        const res = await authedApiRequest('/api/admin/restore', {
          method: 'POST',
          body: JSON.stringify({ mode, data: archive.data }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server saat memulihkan backup.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          message?: string;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          return { ok: false, error: payload.error || 'Pemulihan backup gagal.' };
        }
        clearAllApiCache();
        await syncFromMysql(true);
        return { ok: true, message: payload.message };
      }

      setState((prev) => {
        const incoming = archive.data;
        if (mode === 'replace') {
          const restoredUsers = incoming.users.map((u) => {
            const existing = prev.users.find((pu) => pu.id === u.id);
            return {
              ...u,
              password: u.password || existing?.password || 'password123',
            };
          });
          if (!restoredUsers.some((u) => u.id === actor.id)) {
            restoredUsers.unshift(actor);
          }
          return {
            users: restoredUsers,
            exams: incoming.exams,
            attempts: incoming.attempts,
            auditLogs: appendAudit(
              incoming.auditLogs,
              actor,
              'BACKUP_RESTORED',
              `Pemulihan penuh (${restoredUsers.length} akun, ${incoming.exams.length} ujian)`,
              'warning',
            ),
            userSessions: incoming.userSessions,
            globalConfig: incoming.globalConfig,
          };
        }

        const mergeById = <T extends { id: string }>(base: T[], next: T[]): T[] => {
          const map = new Map(base.map((item) => [item.id, item]));
          next.forEach((item) => map.set(item.id, item));
          return Array.from(map.values());
        };

        const mergedUsers = mergeById(
          prev.users,
          incoming.users.map((u) => {
            const existing = prev.users.find((pu) => pu.id === u.id);
            return {
              ...u,
              password: u.password || existing?.password || 'password123',
            };
          }),
        );
        const mergedExams = mergeById(prev.exams, incoming.exams);
        const mergedAttempts = mergeById(prev.attempts, incoming.attempts);
        return {
          users: mergedUsers,
          exams: mergedExams,
          attempts: mergedAttempts,
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'BACKUP_RESTORED',
            `Penggabungan backup (${incoming.users.length} akun, ${incoming.exams.length} ujian)`,
            'warning',
          ),
          userSessions: prev.userSessions,
          globalConfig: incoming.globalConfig ?? prev.globalConfig,
        };
      });

      return {
        ok: true,
        message: `Data backup berhasil dipulihkan (${archive.summary.users} akun, ${archive.summary.exams} ujian, ${archive.summary.attempts} sesi).`,
      };
    },
    [authedApiRequest, syncFromMysql],
  );

  const fetchTrafficTelemetry = useCallback(async (force = false): Promise<{
    ok: boolean;
    mode: 'mysql' | 'local';
    telemetry?: ServerTrafficTelemetry;
    error?: string;
  }> => {
    if (!mysqlEnabledRef.current) {
      return { ok: true, mode: 'local' };
    }
    return cachedRequest(
      'api:admin:traffic',
      async () => {
        const res = await authedApiRequest('/api/admin/traffic');
        if (!res) {
          return {
            ok: false,
            mode: 'mysql' as const,
            error: 'Gagal menghubungi endpoint telemetri server.',
          };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          telemetry?: ServerTrafficTelemetry;
          globalConfig?: GlobalSecurityConfig;
          error?: string;
        };
        if (!res.ok || !payload.ok || !payload.telemetry) {
          return {
            ok: false,
            mode: 'mysql' as const,
            error: payload.error || 'Telemetri server tidak tersedia.',
          };
        }
        if (payload.globalConfig) {
          setState((prev) => ({
            ...prev,
            globalConfig: { ...INITIAL_GLOBAL_CONFIG, ...payload.globalConfig },
          }));
        }
        return { ok: true, mode: 'mysql' as const, telemetry: payload.telemetry };
      },
      { ttlMs: 3_500, force, shouldCache: (r) => r.ok },
    );
  }, [authedApiRequest]);

  const uploadQuestionMedia = useCallback(
    async (params: {
      examId: string;
      slot: string;
      compressedDataUrl: string;
      previousUrl?: string;
    }): Promise<{ ok: true; url: string } | { ok: false; error: string }> => {
      // In local offline mode (no MySQL/auth token), persist the compressed lightweight WebP/JPEG data URL directly
      if (!mysqlEnabledRef.current || !authTokenRef.current) {
        return { ok: true, url: params.compressedDataUrl };
      }

      const res = await authedApiRequest('/api/media/questions/upload', {
        method: 'POST',
        body: JSON.stringify({
          examId: params.examId,
          slot: params.slot,
          base64Data: params.compressedDataUrl,
          previousUrl: params.previousUrl,
        }),
      });

      if (!res) {
        return { ok: false, error: 'Gagal menghubungi server untuk mengunggah gambar.' };
      }

      const payload = (await res.json().catch(() => ({ ok: false }))) as {
        ok: boolean;
        url?: string;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.url) {
        return {
          ok: false,
          error: payload.error || 'Gagal menyimpan file gambar di server.',
        };
      }
      return { ok: true, url: payload.url };
    },
    [authedApiRequest],
  );

  const deleteQuestionMedia = useCallback(
    async (examId: string, url?: string | null): Promise<void> => {
      if (!url || !url.startsWith('/uploads/questions/')) return;
      if (!mysqlEnabledRef.current || !authTokenRef.current) return;
      await authedApiRequest('/api/media/questions', {
        method: 'DELETE',
        body: JSON.stringify({ examId, url }),
      });
    },
    [authedApiRequest],
  );

  const updateOwnProfile = useCallback(
    async (params: {
      name: string;
      email: string;
      avatarUrl?: string | null;
    }): Promise<{ ok: true; user: UserAccount } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'admin' && actor.role !== 'guru')) {
        return { ok: false, error: 'Akses ditolak. Fitur ini hanya untuk akun Admin dan Guru.' };
      }
      const cleanName = params.name.trim();
      const cleanEmail = params.email.trim().toLowerCase();
      if (cleanName.length < 2 || cleanName.length > 150) {
        return { ok: false, error: 'Nama lengkap harus diisi (2–150 karakter).' };
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { ok: false, error: 'Format alamat email tidak valid.' };
      }

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            name: cleanName,
            email: cleanEmail,
            ...(params.avatarUrl !== undefined ? { avatarUrl: params.avatarUrl } : {}),
          }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk memperbarui profil.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          user?: UserAccount;
          error?: string;
        };
        if (!res.ok || !payload.ok || !payload.user) {
          return { ok: false, error: payload.error || 'Gagal menyimpan perubahan profil.' };
        }
        const updatedUser = payload.user;
        invalidateApiCache('api:session:data');
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === updatedUser.id ? { ...u, ...updatedUser } : u)),
          exams: prev.exams.map((ex) =>
            ex.createdBy === updatedUser.id ? { ...ex, teacherName: updatedUser.name } : ex,
          ),
          userSessions: prev.userSessions.map((s) =>
            s.userId === updatedUser.id
              ? { ...s, userName: updatedUser.name, userEmail: updatedUser.email }
              : s,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            updatedUser,
            'PROFILE_UPDATED',
            `Memperbarui informasi profil (${updatedUser.name} • ${updatedUser.email})`,
          ),
        }));
        return { ok: true, user: updatedUser };
      }

      const duplicate = stateRef.current.users.find(
        (u) => u.email.toLowerCase() === cleanEmail && u.id !== actor.id,
      );
      if (duplicate) {
        return { ok: false, error: 'Alamat email sudah digunakan oleh akun lain.' };
      }

      const nextAvatar =
        params.avatarUrl === undefined
          ? actor.avatarUrl
          : params.avatarUrl === null || params.avatarUrl === ''
            ? undefined
            : params.avatarUrl;

      const updatedLocalUser: UserAccount = {
        ...actor,
        name: cleanName,
        email: cleanEmail,
        avatarUrl: nextAvatar,
      };

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === actor.id ? updatedLocalUser : u)),
        exams: prev.exams.map((ex) =>
          ex.createdBy === actor.id ? { ...ex, teacherName: cleanName } : ex,
        ),
        userSessions: prev.userSessions.map((s) =>
          s.userId === actor.id
            ? { ...s, userName: cleanName, userEmail: cleanEmail }
            : s,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          updatedLocalUser,
          'PROFILE_UPDATED',
          `Memperbarui informasi profil (${cleanName} • ${cleanEmail})`,
        ),
      }));

      return { ok: true, user: updatedLocalUser };
    },
    [authedApiRequest],
  );

  const uploadProfileAvatar = useCallback(
    async (
      compressedDataUrl: string,
    ): Promise<{ ok: true; url: string } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'admin' && actor.role !== 'guru')) {
        return { ok: false, error: 'Akses ditolak. Fitur ini hanya untuk akun Admin dan Guru.' };
      }

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest('/api/profile/avatar', {
          method: 'POST',
          body: JSON.stringify({ base64Data: compressedDataUrl }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk mengunggah foto profil.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          url?: string;
          error?: string;
        };
        if (!res.ok || !payload.ok || !payload.url) {
          return { ok: false, error: payload.error || 'Gagal menyimpan foto profil di server.' };
        }
        const nextUrl = payload.url;
        invalidateApiCache('api:session:data');
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === actor.id ? { ...u, avatarUrl: nextUrl } : u)),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'PROFILE_AVATAR_UPDATED',
            'Mengganti foto profil akun',
          ),
        }));
        return { ok: true, url: nextUrl };
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === actor.id ? { ...u, avatarUrl: compressedDataUrl } : u,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'PROFILE_AVATAR_UPDATED',
          'Mengganti foto profil akun',
        ),
      }));
      return { ok: true, url: compressedDataUrl };
    },
    [authedApiRequest],
  );

  const deleteProfileAvatar = useCallback(async (): Promise<
    { ok: true } | { ok: false; error: string }
  > => {
    const actor = currentUserRef.current;
    if (!actor || (actor.role !== 'admin' && actor.role !== 'guru')) {
      return { ok: false, error: 'Akses ditolak.' };
    }

    if (mysqlEnabledRef.current && authTokenRef.current) {
      const res = await authedApiRequest('/api/profile/avatar', { method: 'DELETE' });
      if (!res || !res.ok) {
        return { ok: false, error: 'Gagal menghapus foto profil di server.' };
      }
      invalidateApiCache('api:session:data');
    }

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === actor.id ? { ...u, avatarUrl: undefined } : u)),
      auditLogs: appendAudit(
        prev.auditLogs,
        actor,
        'PROFILE_AVATAR_REMOVED',
        'Menghapus foto profil akun',
      ),
    }));
    return { ok: true };
  }, [authedApiRequest]);

  const changeOwnPassword = useCallback(
    async (params: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<{ ok: true; message: string } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'admin' && actor.role !== 'guru')) {
        return { ok: false, error: 'Akses ditolak. Fitur ini hanya untuk akun Admin dan Guru.' };
      }

      const { currentPassword, newPassword, confirmPassword } = params;
      if (!currentPassword || !newPassword || !confirmPassword) {
        return {
          ok: false,
          error: 'Password lama, password baru, dan konfirmasi password wajib diisi.',
        };
      }
      if (newPassword.length < 8) {
        return { ok: false, error: 'Password baru minimal harus 8 karakter.' };
      }
      if (newPassword !== confirmPassword) {
        return { ok: false, error: 'Konfirmasi password baru tidak cocok.' };
      }

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest('/api/profile/password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk memperbarui password.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          message?: string;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          return { ok: false, error: payload.error || 'Gagal memperbarui password.' };
        }
        setState((prev) => ({
          ...prev,
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'PASSWORD_CHANGED',
            'Mengubah password akun secara mandiri (bcrypt)',
            'warning',
          ),
        }));
        return { ok: true, message: payload.message || 'Password berhasil diperbarui.' };
      }

      const storedPass = actor.password || '';
      const isHashed =
        storedPass.startsWith('$2a$') ||
        storedPass.startsWith('$2b$') ||
        storedPass.startsWith('$2y$');
      const bcrypt = await loadBcrypt();
      const oldValid = isHashed
        ? await bcrypt.compare(currentPassword, storedPass)
        : storedPass === currentPassword;

      if (!oldValid) {
        return { ok: false, error: 'Password lama yang Anda masukkan tidak sesuai.' };
      }

      const hashedNew = await bcrypt.hash(newPassword, 10);
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === actor.id ? { ...u, password: hashedNew } : u,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'PASSWORD_CHANGED',
          'Mengubah password akun secara mandiri (bcrypt)',
          'warning',
        ),
      }));

      return { ok: true, message: 'Password berhasil diperbarui dan disimpan terenkripsi.' };
    },
    [authedApiRequest],
  );

  const updateTeacherSubjects = useCallback(
    async (
      additionalSubjects: string[],
    ): Promise<{ ok: true; additionalSubjects: string[] } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'guru') {
        return {
          ok: false,
          error: 'Hanya akun Guru yang dapat mengelola daftar mata pelajaran.',
        };
      }

      const cleanAdditional = normalizeAdditionalSubjects(
        additionalSubjects,
        actor.departmentOrClass,
      );

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest('/api/profile/subjects', {
          method: 'PATCH',
          body: JSON.stringify({ additionalSubjects: cleanAdditional }),
        });
        if (!res) {
          return {
            ok: false,
            error: 'Gagal menghubungi server untuk memperbarui mata pelajaran.',
          };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          additionalSubjects?: string[];
          error?: string;
        };
        if (!res.ok || !payload.ok || !Array.isArray(payload.additionalSubjects)) {
          return {
            ok: false,
            error: payload.error || 'Gagal menyimpan mata pelajaran tambahan.',
          };
        }
        const serverSubjects = payload.additionalSubjects;
        invalidateApiCache('api:session:data');
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === actor.id ? { ...u, additionalSubjects: serverSubjects } : u,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'TEACHER_SUBJECTS_UPDATED',
            `Memperbarui mata pelajaran tambahan: ${serverSubjects.join(', ') || 'Kosong'}`,
          ),
        }));
        return { ok: true, additionalSubjects: serverSubjects };
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === actor.id ? { ...u, additionalSubjects: cleanAdditional } : u,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'TEACHER_SUBJECTS_UPDATED',
          `Memperbarui mata pelajaran tambahan: ${cleanAdditional.join(', ') || 'Kosong'}`,
        ),
      }));
      return { ok: true, additionalSubjects: cleanAdditional };
    },
    [authedApiRequest],
  );

  // --- Admin-Only User Account Edit & Password Recovery Operations ---

  const toLocalManagedDetail = useCallback(
    (user: UserAccount, sessions: UserLoginSession[]): AdminManagedUserDetail => {
      const sess = sessions.find((s) => s.userId === user.id);
      return {
        ...user,
        username:
          user.username ||
          (user.email.includes('@') ? user.email.split('@')[0] : user.identifier.toLowerCase()),
        sessionStatus: sess?.status === 'online' ? 'online' : 'offline',
        lastLoginAt: sess?.loginAt,
        lastActiveAt: sess?.lastActiveAt,
        deviceInfo: sess?.deviceInfo,
        rateLimitLocked: Boolean(user.rateLimitLocked),
        failedLoginAttempts: Number(user.failedLoginAttempts ?? 0),
        rateLimitRemainingSeconds: Number(user.rateLimitRemainingSeconds ?? 0),
      };
    },
    [],
  );

  const fetchAdminUsers = useCallback(
    async (params?: {
      search?: string;
      role?: 'all' | UserRole;
    }): Promise<
      | { ok: true; users: AdminManagedUserDetail[] }
      | { ok: false; error: string }
    > => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Akses ditolak: hanya Administrator yang dapat mengelola akun pengguna.' };
      }

      const search = (params?.search ?? '').trim();
      const role = params?.role ?? 'all';

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const qs = new URLSearchParams();
        if (search) qs.set('search', search);
        if (role && role !== 'all') qs.set('role', role);
        const res = await authedApiRequest(`/api/admin/users?${qs.toString()}`);
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk memuat daftar akun.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          users?: AdminManagedUserDetail[];
          error?: string;
        };
        if (!res.ok || !payload.ok || !Array.isArray(payload.users)) {
          return { ok: false, error: payload.error || 'Gagal memuat daftar akun pengguna.' };
        }
        return { ok: true, users: payload.users };
      }

      const q = search.toLowerCase();
      const sessions = stateRef.current.userSessions;
      const list = stateRef.current.users
        .filter((u) => {
          if (role !== 'all' && u.role !== role) return false;
          if (!q) return true;
          return (
            u.name.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            (u.username || '').toLowerCase().includes(q) ||
            u.identifier.toLowerCase().includes(q) ||
            u.departmentOrClass.toLowerCase().includes(q)
          );
        })
        .map((u) => toLocalManagedDetail(u, sessions))
        .sort((a, b) => {
          if (a.role !== b.role) return a.role.localeCompare(b.role);
          return a.name.localeCompare(b.name);
        });
      return { ok: true, users: list };
    },
    [authedApiRequest, toLocalManagedDetail],
  );

  const fetchAdminUserDetail = useCallback(
    async (
      userId: string,
    ): Promise<
      | { ok: true; user: AdminManagedUserDetail }
      | { ok: false; error: string }
    > => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Akses ditolak: hanya Administrator yang dapat membuka detail akun.' };
      }

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest(`/api/admin/users/${encodeURIComponent(userId)}`);
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk memuat detail akun.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          user?: AdminManagedUserDetail;
          error?: string;
        };
        if (!res.ok || !payload.ok || !payload.user) {
          return { ok: false, error: payload.error || 'Akun pengguna tidak ditemukan.' };
        }
        return { ok: true, user: payload.user };
      }

      const found = stateRef.current.users.find((u) => u.id === userId);
      if (!found) {
        return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
      }
      return {
        ok: true,
        user: toLocalManagedDetail(found, stateRef.current.userSessions),
      };
    },
    [authedApiRequest, toLocalManagedDetail],
  );

  const adminUpdateUser = useCallback(
    async (
      userId: string,
      payload: AdminUserUpdatePayload,
    ): Promise<AdminUserUpdateResult> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return {
          ok: false,
          error: 'Akses ditolak: hanya Administrator yang dapat memperbarui akun pengguna.',
        };
      }

      const cleanName = payload.name.trim().slice(0, 150);
      const cleanEmail = payload.email.trim().toLowerCase().slice(0, 190);
      const cleanUsername = payload.username.trim().toLowerCase().slice(0, 80);
      const cleanIdentifier = payload.identifier.trim().slice(0, 80);
      const cleanDept = payload.departmentOrClass.trim().slice(0, 120);
      const cleanRole = payload.role;
      const cleanActive = Boolean(payload.active);

      if (cleanName.length < 2) {
        return { ok: false, field: 'name', error: 'Nama lengkap minimal 2 karakter.' };
      }
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { ok: false, field: 'email', error: 'Format alamat email tidak valid.' };
      }
      if (!cleanUsername || !/^[a-z0-9._-]{3,80}$/.test(cleanUsername)) {
        return {
          ok: false,
          field: 'username',
          error: 'Username minimal 3 karakter (hanya huruf kecil, angka, titik, garis bawah, atau tanda hubung).',
        };
      }
      if (!cleanIdentifier) {
        return {
          ok: false,
          field: 'identifier',
          error: 'Nomor identitas (NISN / NIP / ID Staf) wajib diisi.',
        };
      }
      if (!cleanDept) {
        return {
          ok: false,
          field: 'departmentOrClass',
          error: 'Kelas atau bidang studi wajib diisi.',
        };
      }
      if (userId === actor.id && !cleanActive) {
        return {
          ok: false,
          field: 'active',
          error: 'Administrator tidak dapat menonaktifkan akun sendiri.',
        };
      }
      if (userId === actor.id && cleanRole !== 'admin') {
        return {
          ok: false,
          field: 'role',
          error: 'Administrator tidak dapat mengubah peran akun yang sedang digunakan sendiri.',
        };
      }

      const managedLookup = new Map(
        getAdminManagedClasses(stateRef.current.globalConfig).map((c) => [c.toLowerCase(), c]),
      );
      const cleanAssignedClasses =
        cleanRole === 'guru'
          ? normalizeClassList(payload.assignedClasses ?? [])
              .map((c) => managedLookup.get(c.toLowerCase()))
              .filter((c): c is string => Boolean(c))
          : undefined;

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: cleanName,
            email: cleanEmail,
            username: cleanUsername,
            identifier: cleanIdentifier,
            role: cleanRole,
            departmentOrClass: cleanDept,
            assignedClasses: cleanAssignedClasses,
            active: cleanActive,
          }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk menyimpan perubahan akun.' };
        }
        const resJson = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          user?: AdminManagedUserDetail;
          error?: string;
          field?: AdminUserFieldErrorKey;
        };
        if (!res.ok || !resJson.ok || !resJson.user) {
          return {
            ok: false,
            error: resJson.error || 'Gagal memperbarui data akun pengguna.',
            field: resJson.field,
            status: res.status,
          };
        }
        invalidateApiCache('api:session:data');
        const updatedUser = resJson.user;
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === userId ? { ...u, ...updatedUser } : u)),
          userSessions: !cleanActive
            ? prev.userSessions.map((s) =>
                s.userId === userId
                  ? { ...s, status: 'offline', lastActiveAt: new Date().toISOString() }
                  : s,
              )
            : prev.userSessions.map((s) =>
                s.userId === userId
                  ? {
                      ...s,
                      userName: updatedUser.name,
                      userEmail: updatedUser.email,
                      userRole: updatedUser.role,
                      identifier: updatedUser.identifier,
                      departmentOrClass: updatedUser.departmentOrClass,
                    }
                  : s,
              ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'ADMIN_USER_UPDATED',
            `Memperbarui data akun ${updatedUser.role.toUpperCase()}: ${updatedUser.name} (${updatedUser.email})`,
            cleanActive ? 'info' : 'warning',
          ),
        }));
        return { ok: true, user: updatedUser };
      }

      const existing = stateRef.current.users.find((u) => u.id === userId);
      if (!existing) {
        return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
      }
      const dup = stateRef.current.users.find(
        (u) =>
          u.id !== userId &&
          (u.email.toLowerCase() === cleanEmail ||
            (u.username || '').toLowerCase() === cleanUsername ||
            u.identifier.toLowerCase() === cleanIdentifier.toLowerCase()),
      );
      if (dup) {
        if (dup.email.toLowerCase() === cleanEmail) {
          return {
            ok: false,
            status: 409,
            field: 'email',
            error: `Email "${cleanEmail}" sudah digunakan oleh akun lain.`,
          };
        }
        if ((dup.username || '').toLowerCase() === cleanUsername) {
          return {
            ok: false,
            status: 409,
            field: 'username',
            error: `Username "${cleanUsername}" sudah digunakan oleh akun lain.`,
          };
        }
        return {
          ok: false,
          status: 409,
          field: 'identifier',
          error: `Nomor identitas "${cleanIdentifier}" sudah terdaftar pada akun lain.`,
        };
      }

      const updatedUser: UserAccount = {
        ...existing,
        name: cleanName,
        email: cleanEmail,
        username: cleanUsername,
        identifier: cleanIdentifier,
        role: cleanRole,
        departmentOrClass: cleanDept,
        assignedClasses: cleanAssignedClasses,
        active: cleanActive,
      };
      const nowIso = new Date().toISOString();
      const nextSessions = stateRef.current.userSessions.map((s) =>
        s.userId === userId
          ? {
              ...s,
              userName: updatedUser.name,
              userEmail: updatedUser.email,
              userRole: updatedUser.role,
              identifier: updatedUser.identifier,
              departmentOrClass: updatedUser.departmentOrClass,
              ...(cleanActive ? {} : { status: 'offline' as const, lastActiveAt: nowIso }),
            }
          : s,
      );

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? updatedUser : u)),
        userSessions: nextSessions,
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'ADMIN_USER_UPDATED',
          `Memperbarui data akun ${updatedUser.role.toUpperCase()}: ${updatedUser.name} (${updatedUser.email}) · Status: ${cleanActive ? 'Aktif' : 'Nonaktif'}`,
          cleanActive ? 'info' : 'warning',
        ),
      }));

      return { ok: true, user: toLocalManagedDetail(updatedUser, nextSessions) };
    },
    [authedApiRequest, toLocalManagedDetail],
  );

  const adminResetUserPassword = useCallback(
    async (
      userId: string,
      params: { newPassword: string; mustChangePassword: boolean },
    ): Promise<AdminPasswordResetResult> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return {
          ok: false,
          error: 'Akses ditolak: hanya Administrator yang dapat mereset kata sandi pengguna.',
        };
      }

      const nextPassword = String(params.newPassword ?? '');
      if (nextPassword.length < 6 || nextPassword.length > 128) {
        return {
          ok: false,
          field: 'newPassword',
          error: 'Kata sandi baru minimal harus terdiri dari 6 karakter.',
        };
      }
      const requireReset = Boolean(params.mustChangePassword);

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest(
          `/api/admin/users/${encodeURIComponent(userId)}/reset-password`,
          {
            method: 'PUT',
            body: JSON.stringify({
              newPassword: nextPassword,
              mustChangePassword: requireReset,
            }),
          },
        );
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk mereset kata sandi.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          user?: AdminManagedUserDetail;
          message?: string;
          error?: string;
          field?: AdminUserFieldErrorKey;
        };
        if (!res.ok || !payload.ok || !payload.user) {
          return {
            ok: false,
            error: payload.error || 'Gagal mereset kata sandi pengguna.',
            field: payload.field,
          };
        }
        invalidateApiCache('api:session:data');
        const updated = payload.user;
        const nowIso = new Date().toISOString();
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === userId ? { ...u, ...updated } : u)),
          userSessions: prev.userSessions.map((s) =>
            s.userId === userId ? { ...s, status: 'offline', lastActiveAt: nowIso } : s,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'ADMIN_PASSWORD_RESET',
            `Reset kata sandi akun ${updated.role.toUpperCase()} [target:${userId}]: ${updated.name} (${updated.email})`,
            'warning',
          ),
        }));
        return {
          ok: true,
          user: updated,
          message: payload.message || `Kata sandi ${updated.name} berhasil direset.`,
        };
      }

      const target = stateRef.current.users.find((u) => u.id === userId);
      if (!target) {
        return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
      }

      const bcrypt = await loadBcrypt();
      const hashedNew = await bcrypt.hash(nextPassword, 10);
      const nowIso = new Date().toISOString();
      const updatedUser: UserAccount = {
        ...target,
        password: hashedNew,
        mustChangePassword: requireReset,
        rateLimitLocked: false,
        failedLoginAttempts: 0,
        rateLimitRemainingSeconds: 0,
      };
      const nextSessions = stateRef.current.userSessions.map((s) =>
        s.userId === userId ? { ...s, status: 'offline' as const, lastActiveAt: nowIso } : s,
      );

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? updatedUser : u)),
        userSessions: nextSessions,
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'ADMIN_PASSWORD_RESET',
          `Reset kata sandi akun ${updatedUser.role.toUpperCase()} [target:${userId}]: ${updatedUser.name} (${updatedUser.email})${requireReset ? ' · Wajib ganti sandi saat login berikutnya' : ''}`,
          'warning',
        ),
      }));

      return {
        ok: true,
        user: toLocalManagedDetail(updatedUser, nextSessions),
        message: `Kata sandi untuk ${updatedUser.name} berhasil direset dan dienkripsi.`,
      };
    },
    [authedApiRequest, toLocalManagedDetail],
  );

  const adminUnlockUserRateLimit = useCallback(
    async (
      userId: string,
    ): Promise<{ ok: true; message: string } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Akses ditolak: hanya Administrator yang dapat membuka kunci login.' };
      }
      const target = stateRef.current.users.find((u) => u.id === userId);

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest(
          `/api/admin/users/${encodeURIComponent(userId)}/unlock-rate-limit`,
          { method: 'POST' },
        );
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server saat membuka kunci rate limit.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          message?: string;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          return { ok: false, error: payload.error || 'Gagal membuka kunci rate limit.' };
        }
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === userId
              ? { ...u, rateLimitLocked: false, failedLoginAttempts: 0, rateLimitRemainingSeconds: 0 }
              : u,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'ADMIN_RATE_LIMIT_UNLOCKED',
            `Membuka kunci rate-limit login untuk ${target?.name || userId}`,
            'info',
          ),
        }));
        return {
          ok: true,
          message: payload.message || `Kunci rate-limit login telah dibuka.`,
        };
      }

      if (!target) {
        return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId
            ? { ...u, rateLimitLocked: false, failedLoginAttempts: 0, rateLimitRemainingSeconds: 0 }
            : u,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'ADMIN_RATE_LIMIT_UNLOCKED',
          `Membuka kunci rate-limit login untuk ${target.name} (${target.username || target.email})`,
          'info',
        ),
      }));
      return {
        ok: true,
        message: `Kunci rate-limit login untuk ${target.name} berhasil dibuka.`,
      };
    },
    [authedApiRequest],
  );

  const adminResetUserSessions = useCallback(
    async (
      userId: string,
    ): Promise<{ ok: true; message: string } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Akses ditolak: hanya Administrator yang dapat mereset sesi perangkat.' };
      }
      const target = stateRef.current.users.find((u) => u.id === userId);
      const nowIso = new Date().toISOString();

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest(
          `/api/admin/users/${encodeURIComponent(userId)}/reset-sessions`,
          { method: 'POST' },
        );
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server saat mereset sesi perangkat.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          message?: string;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          return { ok: false, error: payload.error || 'Gagal mereset sesi perangkat.' };
        }
        invalidateApiCache('api:session:data');
        setState((prev) => ({
          ...prev,
          userSessions: prev.userSessions.map((s) =>
            s.userId === userId ? { ...s, status: 'offline', lastActiveAt: nowIso } : s,
          ),
          auditLogs: appendAudit(
            prev.auditLogs,
            actor,
            'ADMIN_USER_SESSION_RESET',
            `Mereset sesi perangkat aktif untuk ${target?.name || userId}`,
            'warning',
          ),
        }));
        return {
          ok: true,
          message: payload.message || `Sesi perangkat aktif berhasil diputus.`,
        };
      }

      if (!target) {
        return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
      }

      setState((prev) => ({
        ...prev,
        userSessions: prev.userSessions.map((s) =>
          s.userId === userId ? { ...s, status: 'offline', lastActiveAt: nowIso } : s,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'ADMIN_USER_SESSION_RESET',
          `Mereset sesi perangkat aktif untuk ${target.name} (${target.email})`,
          'warning',
        ),
      }));
      return {
        ok: true,
        message: `Seluruh sesi perangkat untuk ${target.name} telah diputus.`,
      };
    },
    [authedApiRequest],
  );

  const completeFirstLoginPasswordChange = useCallback(
    async (params: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<{ ok: true } | { ok: false; error: string }> => {
      const actor = currentUserRef.current;
      if (!actor) {
        return { ok: false, error: 'Sesi pengguna tidak ditemukan.' };
      }
      const oldPass = String(params.currentPassword ?? '');
      const nextPass = String(params.newPassword ?? '');
      const confirmPass = String(params.confirmPassword ?? '');

      if (!oldPass || !nextPass || !confirmPass) {
        return { ok: false, error: 'Sandi sementara, sandi baru, dan konfirmasi wajib diisi.' };
      }
      if (nextPass.length < 8 || nextPass.length > 128) {
        return { ok: false, error: 'Kata sandi baru minimal harus terdiri dari 8 karakter.' };
      }
      if (nextPass !== confirmPass) {
        return { ok: false, error: 'Konfirmasi kata sandi baru tidak cocok.' };
      }
      if (nextPass === oldPass) {
        return { ok: false, error: 'Kata sandi baru harus berbeda dari kata sandi sementara.' };
      }

      if (mysqlEnabledRef.current && authTokenRef.current) {
        const res = await authedApiRequest('/api/auth/complete-password-reset', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: oldPass,
            newPassword: nextPass,
            confirmPassword: confirmPass,
          }),
        });
        if (!res) {
          return { ok: false, error: 'Gagal menghubungi server untuk memperbarui kata sandi.' };
        }
        const payload = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          error?: string;
        };
        if (!res.ok || !payload.ok) {
          return { ok: false, error: payload.error || 'Gagal memperbarui kata sandi.' };
        }
        invalidateApiCache('api:session:data');
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === actor.id ? { ...u, mustChangePassword: false } : u,
          ),
        }));
        return { ok: true };
      }

      const storedPass = actor.password || '';
      const isHashed =
        storedPass.startsWith('$2a$') ||
        storedPass.startsWith('$2b$') ||
        storedPass.startsWith('$2y$');
      const bcrypt = await loadBcrypt();
      const oldValid = isHashed
        ? await bcrypt.compare(oldPass, storedPass)
        : storedPass === oldPass;
      if (!oldValid) {
        return { ok: false, error: 'Kata sandi sementara yang Anda masukkan tidak sesuai.' };
      }
      const hashedNew = await bcrypt.hash(nextPass, 10);
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === actor.id ? { ...u, password: hashedNew, mustChangePassword: false } : u,
        ),
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'PASSWORD_CHANGED_ON_LOGIN',
          'Menyelesaikan pembaruan kata sandi wajib setelah reset oleh Administrator',
          'info',
        ),
      }));
      return { ok: true };
    },
    [authedApiRequest],
  );

  return useMemo(
    () => ({
      state,
      currentUser,
      sessionRoleHint,
      dbStatus,
      authStatus,
      isBootstrapping,
      isRefreshing,
      isSessionLoading,
      syncFromMysql,
      loginWithCredentials,
      loginAsUser,
      logout,
      createUser,
      createUsersBatch,
      updateTeacherAssignedClasses,
      toggleUserActive,
      deleteUser,
      updateGlobalConfig,
      resetDemoData,
      fetchMyExams,
      createExam,
      updateExam,
      updateExamStatus,
      deleteExam,
      addQuestionToExam,
      updateQuestionInExam,
      toggleQuestionStatus,
      deleteQuestionFromExam,
      addQuestionsBatchToExam,
      copyQuestionsFromExam,
      fetchQuestionsPage,
      fetchQuestionDetail,
      ensureExamQuestionsLoaded,
      duplicateExamForTeacher,
      startOrResumeAttempt,
      updateAttemptProgress,
      updateAttemptCamera,
      recordViolationOnAttempt,
      submitAttempt,
      unlockAttempt,
      deleteAttempt,
      downloadBackupJson,
      downloadBackupSql,
      restoreFromBackup,
      fetchTrafficTelemetry,
      uploadQuestionMedia,
      deleteQuestionMedia,
      updateOwnProfile,
      updateTeacherSubjects,
      uploadProfileAvatar,
      deleteProfileAvatar,
      changeOwnPassword,
      fetchAdminUsers,
      fetchAdminUserDetail,
      adminUpdateUser,
      adminResetUserPassword,
      adminUnlockUserRateLimit,
      adminResetUserSessions,
      completeFirstLoginPasswordChange,
    }),
    [
      state,
      currentUser,
      sessionRoleHint,
      dbStatus,
      authStatus,
      isBootstrapping,
      isRefreshing,
      isSessionLoading,
      syncFromMysql,
      loginWithCredentials,
      loginAsUser,
      logout,
      createUser,
      createUsersBatch,
      updateTeacherAssignedClasses,
      toggleUserActive,
      deleteUser,
      updateGlobalConfig,
      resetDemoData,
      fetchMyExams,
      createExam,
      updateExam,
      updateExamStatus,
      deleteExam,
      addQuestionToExam,
      updateQuestionInExam,
      toggleQuestionStatus,
      deleteQuestionFromExam,
      addQuestionsBatchToExam,
      copyQuestionsFromExam,
      fetchQuestionsPage,
      fetchQuestionDetail,
      ensureExamQuestionsLoaded,
      duplicateExamForTeacher,
      startOrResumeAttempt,
      updateAttemptProgress,
      updateAttemptCamera,
      recordViolationOnAttempt,
      submitAttempt,
      unlockAttempt,
      deleteAttempt,
      downloadBackupJson,
      downloadBackupSql,
      restoreFromBackup,
      fetchTrafficTelemetry,
      uploadQuestionMedia,
      deleteQuestionMedia,
      updateOwnProfile,
      updateTeacherSubjects,
      uploadProfileAvatar,
      deleteProfileAvatar,
      changeOwnPassword,
      fetchAdminUsers,
      fetchAdminUserDetail,
      adminUpdateUser,
      adminResetUserPassword,
      adminUnlockUserRateLimit,
      adminResetUserSessions,
      completeFirstLoginPasswordChange,
    ],
  );
}
