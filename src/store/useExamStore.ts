import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_GLOBAL_CONFIG } from '../constants';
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
  isQuestionAnswered,
} from '../utils/questionMeta';

export interface PlatformState {
  users: UserAccount[];
  exams: Exam[];
  attempts: ExamAttempt[];
  auditLogs: AuditLogEntry[];
  userSessions: UserLoginSession[];
  globalConfig: GlobalSecurityConfig;
}

export interface DatabaseStatus {
  mode: 'checking' | 'mysql' | 'error';
  host?: string;
  port?: number;
  database?: string;
  error?: string;
}

function getDefaultState(): PlatformState {
  return {
    users: [],
    exams: [],
    attempts: [],
    auditLogs: [],
    userSessions: [],
    globalConfig: INITIAL_GLOBAL_CONFIG,
  };
}

export interface CreatedUserCredential {
  id: string;
  name: string;
  email: string;
  role: string;
  identifier: string;
  temporaryPassword: string;
}

export type CreateUserResult =
  | { ok: true; temporaryPassword?: string }
  | { ok: false; error: string };

export type CreateUsersBatchResult =
  | { ok: true; insertedCount: number; createdCredentials: CreatedUserCredential[] }
  | { ok: false; error: string };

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
  const [state, setState] = useState<PlatformState>(getDefaultState);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [sessionRoleHint, setSessionRoleHint] = useState<UserRole | null>(loadSessionRoleHint);
  const [dbStatus, setDbStatus] = useState<DatabaseStatus>({ mode: 'checking' });
  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isSessionLoading, setIsSessionLoading] = useState<boolean>(false);
  const hasHydratedSessionRef = useRef(false);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  // Bearer token held strictly in memory (never written to localStorage/sessionStorage)
  const authTokenRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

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
            async (): Promise<
              | {
                  ok: true;
                  health: {
                    connected: boolean;
                    host?: string;
                    port?: number;
                    database?: string;
                    error?: string;
                  };
                }
              | { ok: false; error: string }
            > => {
              const healthRes = await apiRequest('/api/health');
              if (!healthRes || !healthRes.ok) {
                return {
                  ok: false,
                  error: 'Backend Express / API server tidak dapat dihubungi. Pastikan layanan Node.js berjalan.',
                };
              }
              try {
                const health = (await healthRes.json()) as {
                  connected?: unknown;
                  host?: string;
                  port?: number;
                  database?: string;
                  error?: string;
                };
                if (!health || typeof health.connected !== 'boolean') {
                  return {
                    ok: false,
                    error:
                      'Endpoint /api/health tidak mengembalikan status API yang valid (kemungkinan terkena fallback halaman HTML).',
                  };
                }
                return {
                  ok: true,
                  health: {
                    connected: health.connected,
                    host: health.host,
                    port: health.port,
                    database: health.database,
                    error: health.error,
                  },
                };
              } catch {
                return {
                  ok: false,
                  error: 'Respon /api/health bukan JSON valid. Pastikan backend Express aktif.',
                };
              }
            },
            { ttlMs: 5_000, force, shouldCache: (r) => 'health' in r && r.health.connected },
          );

          if (!('health' in healthResult) || !healthResult.health.connected) {
            const errMsg =
              'error' in healthResult
                ? healthResult.error
                : healthResult.health.error || 'Server MySQL belum terhubung ke backend.';
            const meta: { host?: string; port?: number; database?: string } =
              'health' in healthResult
                ? {
                    host: healthResult.health.host,
                    port: healthResult.health.port,
                    database: healthResult.health.database,
                  }
                : {};
            authTokenRef.current = null;
            setDbStatusIfChanged({
              mode: 'error',
              ...meta,
              error: errMsg,
            });
            if (hasHydratedSessionRef.current) {
              setAuthStatus('error');
            } else {
              hasHydratedSessionRef.current = false;
              writeSessionPresenceHint(false);
              updateSessionRoleHint(null);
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
            }
            return;
          }

          const { health } = healthResult;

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
              if (hasSessionPresenceHint) {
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
    try {
      window.localStorage.removeItem('aura_exambrowser_state_v2');
      window.localStorage.removeItem('aura_exambrowser_current_user_v2');
    } catch {
      // ignore storage cleanup errors
    }
    void syncFromMysql(false);
  }, [syncFromMysql]);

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

  const loginWithCredentials = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<{ ok: true; user: UserAccount } | { ok: false; error: string }> => {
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
        } else {
          void syncFromMysql(true);
        }
      } finally {
        setIsSessionLoading(false);
      }
      return { ok: true, user: payload.user };
    },
    [updateSessionRoleHint, syncFromMysql],
  );

  const logout = useCallback(() => {
    void apiRequest('/api/auth/logout', { method: 'POST' }, authTokenRef.current);
    clearAllApiCache();
    writeSessionPresenceHint(false);
    updateSessionRoleHint(null);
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
  }, [updateSessionRoleHint]);

  // --- Admin Actions ---

  const createUser = useCallback(
    async (
      payload: Omit<UserAccount, 'id' | 'createdAt' | 'active'>,
    ): Promise<CreateUserResult> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Hanya Administrator yang dapat membuat akun baru.' };
      }
      const res = await authedApiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          password: '',
          actor: { id: actor.id, name: actor.name, role: actor.role },
        }),
      });
      if (!res) {
        return { ok: false, error: 'Tidak dapat menghubungi server saat membuat akun pengguna.' };
      }
      const result = (await res.json().catch(() => ({ ok: false }))) as {
        ok: boolean;
        temporaryPassword?: string;
        error?: string;
      };
      if (!res.ok || !result.ok) {
        void syncFromMysql(true);
        return {
          ok: false,
          error: result.error || 'Gagal membuat akun pengguna di server. Periksa data dan coba lagi.',
        };
      }
      invalidateApiCache('api:session:data');
      await syncFromMysql(true);
      return { ok: true, temporaryPassword: result.temporaryPassword };
    },
    [authedApiRequest, syncFromMysql],
  );

  const createUsersBatch = useCallback(
    async (
      payloads: Array<Omit<UserAccount, 'id' | 'createdAt' | 'active'>>,
    ): Promise<CreateUsersBatchResult> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Hanya Administrator yang dapat mengimpor akun pengguna.' };
      }
      if (!Array.isArray(payloads) || payloads.length === 0) {
        return { ok: false, error: 'Tidak ada baris pengguna valid untuk diimpor.' };
      }
      const normalized = payloads.map((p) => ({
        name: p.name.trim(),
        username: (p.username || '').trim().toLowerCase() || undefined,
        email: p.email.trim().toLowerCase(),
        password: '',
        role: p.role,
        identifier: p.identifier.trim(),
        departmentOrClass: p.departmentOrClass.trim(),
        assignedClasses: p.assignedClasses,
        additionalSubjects: p.additionalSubjects,
      }));
      const res = await authedApiRequest('/api/users/batch', {
        method: 'POST',
        body: JSON.stringify({
          users: normalized,
          summaryText: `${normalized.length} pengguna`,
          actor: { id: actor.id, name: actor.name, role: actor.role },
        }),
      });
      if (!res) {
        return { ok: false, error: 'Tidak dapat menghubungi server saat impor massal pengguna.' };
      }
      const result = (await res.json().catch(() => ({ ok: false }))) as {
        ok: boolean;
        insertedCount?: number;
        createdCredentials?: CreatedUserCredential[];
        error?: string;
      };
      if (!res.ok || !result.ok) {
        void syncFromMysql(true);
        return {
          ok: false,
          error: result.error || 'Impor massal pengguna gagal diproses server.',
        };
      }
      invalidateApiCache('api:session:data');
      await syncFromMysql(true);
      const createdCredentials = result.createdCredentials ?? [];
      return {
        ok: true,
        insertedCount: typeof result.insertedCount === 'number' ? result.insertedCount : createdCredentials.length,
        createdCredentials,
      };
    },
    [authedApiRequest, syncFromMysql],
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

      invalidateApiCache('api:session:data');
      void authedApiRequest(`/api/users/${userId}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({
          active: nextActive,
          targetLabel: `${target.name} (${target.role})`,
          actor: { id: actor.id, name: actor.name, role: actor.role },
        }),
      }).then((res) => {
        if (!res || !res.ok) void syncFromMysql(true);
      });
    },
    [authedApiRequest, syncFromMysql],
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
        if (!res || !res.ok) {
          void syncFromMysql(true);
        }
      });
    },
    [authedApiRequest, syncFromMysql],
  );

  // --- Guru / Exam Management Actions ---

  const getAttemptCountForExam = useCallback((examId: string, exam?: Exam | null): number => {
    const liveCount = stateRef.current.attempts.filter((a) => a.examId === examId).length;
    return Math.max(exam?.attemptCount ?? 0, liveCount);
  }, []);

  const fetchMyExams = useCallback(
    async (force = false): Promise<Exam[]> => {
      const actor = currentUserRef.current;
      if (!actor || (actor.role !== 'guru' && actor.role !== 'admin')) return [];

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
    },
    [authedApiRequest],
  );

  const createExam = useCallback(
    async (
      examData: Omit<Exam, 'id' | 'createdAt' | 'createdBy' | 'teacherName' | 'questions'>,
    ): Promise<string> => {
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

      const newId = `exam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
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

      invalidateApiCache('api:session:data');
      invalidateApiCachePrefix('api:exams:mine:');
      const res = await authedApiRequest('/api/exams', {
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
      });
      if (!res || !res.ok) {
        void syncFromMysql(true);
        return '';
      }
      const payload = (await res.json().catch(() => ({ ok: false }))) as { ok: boolean };
      if (!payload.ok) {
        void syncFromMysql(true);
        return '';
      }

      setState((prev) => ({
        ...prev,
        exams: [newExam, ...prev.exams.filter((e) => e.id !== newExam.id)],
        auditLogs: appendAudit(
          prev.auditLogs,
          actor,
          'EXAM_CREATED',
          `Membuat paket ujian "${newExam.title}" (${newExam.token})`,
        ),
      }));
      void syncFromMysql(true);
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
    },
    [authedApiRequest],
  );

  const fetchQuestionDetail = useCallback(
    async (
      examId: string,
      questionId: string,
      force = false,
    ): Promise<QuestionDetailResult | null> => {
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

      const res = await authedApiRequest(`/api/attempts/${attemptId}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ answers, flaggedQuestions, elapsedSeconds }),
      });
      if (res && res.ok) {
        markAttemptDraftSynced(attemptId);
        return true;
      }
      return false;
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

      void authedApiRequest(`/api/attempts/${attemptId}/camera`, {
        method: 'PATCH',
        body: JSON.stringify({ cameraStatus, cameraSnapshot }),
      }).then((res) => {
        if (!res || !res.ok) void syncFromMysql(true);
      });
    },
    [authedApiRequest, syncFromMysql],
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
      }).then((res) => {
        if (!res || !res.ok) void syncFromMysql(true);
      });
    },
    [authedApiRequest, syncFromMysql],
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
            dirty: true,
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
        void authedApiRequest(`/api/attempts/${attemptId}/progress`, {
          method: 'PATCH',
          body: JSON.stringify({ answers, flaggedQuestions, elapsedSeconds }),
        });
        return {
          ok: false,
          error: `Masih ada ${unansweredActive.length} soal yang belum dijawab. Lengkapi seluruh soal sebelum mengumpulkan ujian.`,
        };
      }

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

      invalidateApiCache('api:session:data');
      void authedApiRequest(`/api/attempts/${attemptId}/unlock`, {
        method: 'POST',
        body: JSON.stringify({
          targetLabel: label,
          actor: { id: actor.id, name: actor.name, role: actor.role },
        }),
      }).then((res) => {
        if (!res || !res.ok) void syncFromMysql(true);
      });
    },
    [authedApiRequest, syncFromMysql],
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

      invalidateApiCache('api:session:data');
      void authedApiRequest(`/api/attempts/${attemptId}`, { method: 'DELETE' }).then((res) => {
        if (!res || !res.ok) void syncFromMysql(true);
      });
    },
    [authedApiRequest, syncFromMysql],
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
  }, [authedApiRequest]);

  const restoreFromBackup = useCallback(
    async (
      archive: BackupArchive,
      mode: 'merge' | 'replace',
    ): Promise<{
      ok: boolean;
      message?: string;
      error?: string;
      restoredCredentials?: Array<{ id: string; name: string; email: string; temporaryPassword: string }>;
    }> => {
      const actor = currentUserRef.current;
      if (!actor || actor.role !== 'admin') {
        return { ok: false, error: 'Hanya Administrator yang dapat memulihkan data backup.' };
      }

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
        restoredCredentials?: Array<{ id: string; name: string; email: string; temporaryPassword: string }>;
      };
      if (!res.ok || !payload.ok) {
        return { ok: false, error: payload.error || 'Pemulihan backup gagal.' };
      }
      clearAllApiCache();
      await syncFromMysql(true);
      return { ok: true, message: payload.message, restoredCredentials: payload.restoredCredentials };
    },
    [authedApiRequest, syncFromMysql],
  );

  const fetchTrafficTelemetry = useCallback(async (force = false): Promise<{
    ok: boolean;
    mode: 'mysql';
    telemetry?: ServerTrafficTelemetry;
    error?: string;
  }> => {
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

    const res = await authedApiRequest('/api/profile/avatar', { method: 'DELETE' });
    if (!res || !res.ok) {
      return { ok: false, error: 'Gagal menghapus foto profil di server.' };
    }
    invalidateApiCache('api:session:data');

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
    },
    [authedApiRequest],
  );

  // --- Admin-Only User Account Edit & Password Recovery Operations ---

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
    },
    [authedApiRequest],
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
    },
    [authedApiRequest],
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
    },
    [authedApiRequest],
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
    },
    [authedApiRequest],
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
      logout,
      createUser,
      createUsersBatch,
      updateTeacherAssignedClasses,
      toggleUserActive,
      deleteUser,
      updateGlobalConfig,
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
      logout,
      createUser,
      createUsersBatch,
      updateTeacherAssignedClasses,
      toggleUserActive,
      deleteUser,
      updateGlobalConfig,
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