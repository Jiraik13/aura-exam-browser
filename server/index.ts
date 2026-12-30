import helmet from "helmet";
import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "node:url";
import express, { Request, Response } from "express";
import mysql, { RowDataPacket } from "mysql2/promise";
import { checkDbHealth, getPool, initializeDatabase } from "./db";
import {
  clearAccountRateLimit,
  clearAuthCookie,
  createRateLimiter,
  generateTemporaryPassword,
  getAccountRateLimitStatus,
  hashPassword,
  isBcryptHash,
  isScryptHash,
  isServerExamBeforeStart,
  readAuthContext,
  recordFailedLoginAttempt,
  requireAuth,
  requireRole,
  revokeUserTokensBefore,
  setAuthCookie,
  signAuthToken,
  syncUserTokenRevocationEpoch,
  UserRole,
  verifyPassword,
} from "./security";
import {
  getTrafficSnapshot,
  recordConcurrencyRejected,
  recordRateLimited,
  trafficMiddleware,
} from "./traffic";
import {
  deleteStructuredAvatarImage,
  deleteStructuredQuestionImage,
  ensureUploadsDir,
  saveStructuredAvatarImage,
  saveStructuredQuestionImage,
  UPLOADS_ROOT,
} from "./media";
import { registerAIRoutes } from "./ai";

const app = express();
app.disable("x-powered-by");
const PORT = Number(process.env.PORT || process.env.API_PORT || 3000);

try {
  ensureUploadsDir();
} catch (err) {
  console.warn(
    "[Media] Upload directory initialization skipped:",
    err instanceof Error ? err.message : err,
  );
}

app.set("trust proxy", 1);
app.use("/api/admin/restore", express.json({ limit: "15mb" }));
app.use("/api/media/questions/upload", express.json({ limit: "900kb" }));
app.use(express.json({ limit: "512kb" }));

app.use(
  helmet({
    contentSecurityPolicy: {
      reportOnly: true,
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'"],
        fontSrc: ["'self'", "data:"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        connectSrc: ["'self'", "'unsafe-inline'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        "upgrade-insecure-requests": null,
      },
    },
  }),
);
// Serve structured question media files with long browser cache for 400+ concurrent students

app.use(
  "/uploads",
  express.static(UPLOADS_ROOT, {
    maxAge: "7d",
    immutable: true,
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
    },
  }),
);

// Allow ETag revalidation on safe private GETs while blocking shared proxy caching & no-store on auth/backups
app.use("/api", (req, res, next) => {
  if (
    req.method === "GET" &&
    !req.path.startsWith("/admin/backup") &&
    !req.path.startsWith("/auth")
  ) {
    res.setHeader("Cache-Control", "private, no-cache");
  } else {
    res.setHeader("Cache-Control", "no-store");
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
app.use("/api", trafficMiddleware);
registerAIRoutes(app);
app.use((req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(), fullscreen=(self)",
  );

  next();
});
const liveTrafficLimits = {
  loginPerMin: 30,
  apiWritePer10s: 120,
};

const loginRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: () => liveTrafficLimits.loginPerMin,
  message:
    "Terlalu banyak percobaan login. Silakan tunggu 1 menit lalu coba lagi.",
  onBlocked: recordRateLimited,
});

const apiWriteLimiter = createRateLimiter({
  windowMs: 10 * 1000,
  maxRequests: () => liveTrafficLimits.apiWritePer10s,
  message: "Server sedang menerima banyak permintaan. Mohon tunggu sebentar.",
  onBlocked: recordRateLimited,
});

type ServerQuestionType =
  | "multiple-choice"
  | "complex-multiple-choice"
  | "true-false"
  | "essay";

interface ServerQuestion {
  id: string;
  code?: string;
  subject?: string;
  classLevel?: string;
  topic?: string;
  active?: boolean;
  type: ServerQuestionType;
  text: string;
  imageUrl?: string;
  options: string[];
  optionImages?: (string | null)[];
  correctAnswer: string;
  points: number;
  explanation?: string;
}

function parseServerComplexAnswers(raw?: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((v) => String(v))
          .filter(Boolean)
          .sort();
      }
    } catch {
      // fall through
    }
  }
  return [trimmed];
}

function isServerQuestionAnswered(
  q: ServerQuestion,
  userAnswer?: string,
): boolean {
  if (typeof userAnswer !== "string") return false;
  if (q.type === "complex-multiple-choice") {
    return parseServerComplexAnswers(userAnswer).length > 0;
  }
  return userAnswer.trim().length > 0;
}

function deterministicShuffleServer(
  questions: ServerQuestion[],
  seed: string,
): ServerQuestion[] {
  const arr = [...questions];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  for (let i = arr.length - 1; i > 0; i--) {
    hash = (hash * 1664525 + 1013904223) | 0;
    const j = Math.abs(hash) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isServerQuestionCorrect(
  q: ServerQuestion,
  userAnswer?: string,
): boolean {
  if (!userAnswer) return false;
  if (q.type === "complex-multiple-choice") {
    const expected = parseServerComplexAnswers(q.correctAnswer);
    const actual = parseServerComplexAnswers(userAnswer);
    return (
      expected.length > 0 &&
      expected.length === actual.length &&
      expected.every((val, i) => val === actual[i])
    );
  }
  if (q.type === "essay") {
    const expected = q.correctAnswer.trim().toLowerCase();
    return Boolean(expected) && userAnswer.trim().toLowerCase() === expected;
  }
  return userAnswer === q.correctAnswer;
}

interface ServerExam {
  id: string;
  title: string;
  subject: string;
  targetClasses: string[];
  scheduledDate?: string;
  scheduledStartTime?: string;
  token: string;
  durationMinutes: number;
  passingScore: number;
  status: "draft" | "published" | "closed";
  createdBy: string;
  teacherName: string;
  questions: ServerQuestion[];
  questionCount?: number;
  totalPoints?: number;
  attemptCount?: number;
  security: {
    requireFullscreen: boolean;
    blockShortcuts: boolean;
    maxViolations: number;
    shuffleQuestions: boolean;
    showResultToStudent: boolean;
  };
  createdAt: string;
}

const DEFAULT_MANAGED_CLASSES: string[] = [
  "X IPA 1",
  "X IPA 2",
  "XI IPA 1",
  "XI IPA 2",
  "XII IPA 1",
  "XII IPA 2",
  "XII IPA 3",
  "XII IPS 1",
  "XII IPS 2",
];

function normalizeServerClassList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item ?? "")
      .trim()
      .replace(/\s+/g, " ");
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean.slice(0, 64));
  }
  return out;
}

function parseJsonStringArray(raw: unknown): string[] | undefined {
  if (raw === null || raw === undefined) return undefined;
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(parsed)) return undefined;
  return normalizeServerClassList(parsed);
}

function normalizeServerSubjectName(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function normalizeServerAdditionalSubjects(
  raw: unknown,
  primarySubject?: string,
): string[] {
  if (!Array.isArray(raw)) return [];
  const primaryKey = normalizeServerSubjectName(primarySubject).toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = normalizeServerSubjectName(item);
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if ((primaryKey && key === primaryKey) || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 10) break;
  }
  return out;
}

type ServerExamLifecycleStatus =
  | "draft"
  | "scheduled"
  | "ongoing"
  | "completed";

function getServerExamLifecycleStatus(
  status: string,
  scheduledDate?: string | null,
  scheduledStartTime?: string | null,
): ServerExamLifecycleStatus {
  if (status === "draft") return "draft";
  if (status === "closed") return "completed";
  if (
    isServerExamBeforeStart(
      scheduledDate ?? undefined,
      scheduledStartTime ?? undefined,
    )
  ) {
    return "scheduled";
  }
  return "ongoing";
}

interface ServerGlobalConfig {
  enforceFullscreenDefault: boolean;
  defaultMaxViolations: number;
  strictContextMenuBlock: boolean;
  maintenanceMode: boolean;
  maxConcurrentExamSessions: number;
  apiWriteRateLimitPer10s: number;
  loginRateLimitPerMin: number;
  disableCameraSnapshotUpload: boolean;
  progressSaveIntervalSeconds: number;
  shedNonEssentialReads: boolean;
  managedClasses: string[];
}

// --- In-Memory Cache for High-Concurrency Read Scaling (400+ simultaneous users) ---

const CACHE_TTL_MS = 30_000;
const USERS_CACHE_TTL_MS = 15_000;
const TRAFFIC_CACHE_TTL_MS = 4_000;

interface ServerUserRecord {
  id: string;
  name: string;
  username: string;
  email: string;
  password: string;
  role: UserRole;
  identifier: string;
  departmentOrClass: string;
  assignedClasses?: string[];
  additionalSubjects?: string[];
  avatarUrl?: string;
  active: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
}

let cachedExams: { data: ServerExam[]; expiresAt: number } | null = null;
let cachedExamSummaries: { data: ServerExam[]; expiresAt: number } | null =
  null;
let cachedConfig: { data: ServerGlobalConfig; expiresAt: number } | null = null;
let cachedUsers: { data: ServerUserRecord[]; expiresAt: number } | null = null;
let cachedTrafficCounts: {
  data: { onlineUsers: number; inProgressExams: number; lockedExams: number };
  expiresAt: number;
} | null = null;

function invalidateExamCache() {
  cachedExams = null;
  cachedExamSummaries = null;
}

function invalidateTrafficCache() {
  cachedTrafficCounts = null;
}

function invalidateConfigCache() {
  cachedConfig = null;
}

function invalidateUsersCache() {
  cachedUsers = null;
}

function isMysqlDuplicateError(err: unknown): boolean {
  return Boolean(
    err &&
    typeof err === "object" &&
    "code" in err &&
    (err as { code?: string }).code === "ER_DUP_ENTRY",
  );
}

function isMysqlFkReferencedError(err: unknown): boolean {
  return Boolean(
    err &&
    typeof err === "object" &&
    "code" in err &&
    ((err as { code?: string }).code === "ER_ROW_IS_REFERENCED_2" ||
      (err as { code?: string }).code === "ER_ROW_IS_REFERENCED"),
  );
}

async function touchUserSessionActivity(userId: string): Promise<void> {
  try {
    const pool = getPool();
    await pool.execute(
      `UPDATE user_sessions SET status = 'online', last_active_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
      [userId],
    );
  } catch {
    // Non-critical telemetry update
  }
}

function toIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

function deriveUsername(
  username: unknown,
  email: unknown,
  identifier: unknown,
): string {
  if (typeof username === "string" && username.trim()) return username.trim();
  const emailStr = String(email ?? "")
    .trim()
    .toLowerCase();
  if (emailStr.includes("@")) {
    return emailStr.split("@")[0];
  }
  return String(identifier ?? "user")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "");
}

async function appendAuditLog(
  actor: { id: string; name: string; role: UserRole },
  action: string,
  target: string,
  severity: "info" | "warning" | "critical" = "info",
) {
  const pool = getPool();
  const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await pool.execute(
    `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, target, severity)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, actor.id, actor.name, actor.role, action, target, severity],
  );
}

async function getGlobalConfigCached(): Promise<ServerGlobalConfig> {
  if (cachedConfig && Date.now() < cachedConfig.expiresAt) {
    return cachedConfig.data;
  }
  const pool = getPool();
  const [configRows] = await pool.query<RowDataPacket[]>(
    `SELECT enforce_fullscreen_default, default_max_violations, strict_context_menu_block, maintenance_mode,
            max_concurrent_exam_sessions, api_write_rate_limit_per_10s, login_rate_limit_per_min,
            disable_camera_snapshot_upload, progress_save_interval_seconds, shed_non_essential_reads,
            managed_classes_json
     FROM global_security_config WHERE id = 1 LIMIT 1`,
  );
  const cfg = configRows[0];
  const parsedManaged = cfg
    ? parseJsonStringArray(cfg.managed_classes_json)
    : undefined;
  const parsed: ServerGlobalConfig = cfg
    ? {
        enforceFullscreenDefault: Boolean(cfg.enforce_fullscreen_default),
        defaultMaxViolations: Number(cfg.default_max_violations),
        strictContextMenuBlock: Boolean(cfg.strict_context_menu_block),
        maintenanceMode: Boolean(cfg.maintenance_mode),
        maxConcurrentExamSessions: Math.max(
          50,
          Number(cfg.max_concurrent_exam_sessions ?? 500),
        ),
        apiWriteRateLimitPer10s: Math.max(
          20,
          Number(cfg.api_write_rate_limit_per_10s ?? 120),
        ),
        loginRateLimitPerMin: Math.max(
          10,
          Number(cfg.login_rate_limit_per_min ?? 30),
        ),
        disableCameraSnapshotUpload: Boolean(
          cfg.disable_camera_snapshot_upload,
        ),
        progressSaveIntervalSeconds: Math.max(
          10,
          Number(cfg.progress_save_interval_seconds ?? 25),
        ),
        shedNonEssentialReads: Boolean(cfg.shed_non_essential_reads),
        managedClasses: parsedManaged ?? [...DEFAULT_MANAGED_CLASSES],
      }
    : {
        enforceFullscreenDefault: true,
        defaultMaxViolations: 3,
        strictContextMenuBlock: true,
        maintenanceMode: false,
        maxConcurrentExamSessions: 500,
        apiWriteRateLimitPer10s: 120,
        loginRateLimitPerMin: 30,
        disableCameraSnapshotUpload: false,
        progressSaveIntervalSeconds: 25,
        shedNonEssentialReads: false,
        managedClasses: [...DEFAULT_MANAGED_CLASSES],
      };
  liveTrafficLimits.loginPerMin = parsed.loginRateLimitPerMin;
  liveTrafficLimits.apiWritePer10s = parsed.apiWriteRateLimitPer10s;
  cachedConfig = { data: parsed, expiresAt: Date.now() + CACHE_TTL_MS };
  return parsed;
}

async function getAllUsersCached(): Promise<ServerUserRecord[]> {
  if (cachedUsers && Date.now() < cachedUsers.expiresAt) {
    return cachedUsers.data;
  }
  const pool = getPool();
  const [userRows] = await pool.query<RowDataPacket[]>(
    `SELECT id, name, username, email, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, must_change_password, tokens_invalid_before, created_at
     FROM users ORDER BY created_at DESC`,
  );
  const parsed = userRows.map((r) => {
    const id = String(r.id);
    const role = r.role as UserRole;
    const dept = String(r.department_or_class);
    const invalidBefore = Number(r.tokens_invalid_before ?? 0);
    if (invalidBefore > 0) {
      syncUserTokenRevocationEpoch(id, invalidBefore);
    }
    return {
      id,
      name: String(r.name),
      username: deriveUsername(r.username, r.email, r.identifier),
      email: String(r.email),
      password: "",
      role,
      identifier: String(r.identifier),
      departmentOrClass: dept,
      assignedClasses:
        role === "guru"
          ? (parseJsonStringArray(r.assigned_classes_json) ?? [])
          : undefined,
      additionalSubjects:
        role === "guru"
          ? normalizeServerAdditionalSubjects(
              parseJsonStringArray(r.additional_subjects_json) ?? [],
              dept,
            )
          : undefined,
      avatarUrl: r.avatar_url ? String(r.avatar_url) : undefined,
      active: Boolean(r.active),
      mustChangePassword: Boolean(r.must_change_password),
      createdAt: toIso(r.created_at),
    };
  });
  cachedUsers = { data: parsed, expiresAt: Date.now() + USERS_CACHE_TTL_MS };
  return parsed;
}

async function getAllExamsCached(): Promise<ServerExam[]> {
  if (cachedExams && Date.now() < cachedExams.expiresAt) {
    return cachedExams.data;
  }
  const pool = getPool();
  const [[examRows], [questionRows]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time,
              token, duration_minutes, passing_score, status, created_by, teacher_name,
              require_fullscreen, block_shortcuts, max_violations, shuffle_questions, show_result_to_student, created_at
       FROM exams ORDER BY created_at DESC`,
    ),
    pool.query<RowDataPacket[]>(
      `SELECT id, exam_id, code, subject, class_level, topic, active, type, text, image_url,
              options_json, option_images_json, correct_answer, points, explanation
       FROM questions ORDER BY sort_order ASC, id ASC`,
    ),
  ]);

  const questionsByExam = new Map<string, ServerQuestion[]>();
  for (const q of questionRows) {
    const examId = String(q.exam_id);
    const list = questionsByExam.get(examId) ?? [];
    const parsedOptions =
      typeof q.options_json === "string"
        ? JSON.parse(q.options_json)
        : q.options_json;
    let parsedOptionImages: (string | null)[] | undefined;
    if (q.option_images_json) {
      try {
        const rawImgs =
          typeof q.option_images_json === "string"
            ? JSON.parse(q.option_images_json)
            : q.option_images_json;
        if (Array.isArray(rawImgs)) {
          parsedOptionImages = rawImgs.map((img) =>
            typeof img === "string" && img ? img : null,
          );
        }
      } catch {
        parsedOptionImages = undefined;
      }
    }
    list.push({
      id: String(q.id),
      code: q.code ? String(q.code) : undefined,
      subject: q.subject ? String(q.subject) : undefined,
      classLevel: q.class_level ? String(q.class_level) : undefined,
      topic: q.topic ? String(q.topic) : undefined,
      active:
        q.active === undefined || q.active === null ? true : Boolean(q.active),
      type: q.type as ServerQuestionType,
      text: String(q.text),
      imageUrl: q.image_url ? String(q.image_url) : undefined,
      options: Array.isArray(parsedOptions) ? parsedOptions.map(String) : [],
      optionImages: parsedOptionImages,
      correctAnswer: String(q.correct_answer),
      points: Number(q.points),
      explanation: q.explanation ? String(q.explanation) : undefined,
    });
    questionsByExam.set(examId, list);
  }

  const exams: ServerExam[] = examRows.map((e) => {
    let targetClasses: string[] = [];
    if (e.target_classes_json) {
      const parsed =
        typeof e.target_classes_json === "string"
          ? JSON.parse(e.target_classes_json)
          : e.target_classes_json;
      if (Array.isArray(parsed)) {
        targetClasses = parsed.map((c) => String(c));
      }
    }
    if (targetClasses.length === 0 && e.target_class) {
      targetClasses = String(e.target_class)
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
    }
    const qs = questionsByExam.get(String(e.id)) ?? [];
    return {
      id: String(e.id),
      title: String(e.title),
      subject: String(e.subject),
      targetClasses,
      scheduledDate: e.scheduled_date ? String(e.scheduled_date) : undefined,
      scheduledStartTime: e.scheduled_start_time
        ? String(e.scheduled_start_time)
        : undefined,
      token: String(e.token),
      durationMinutes: Number(e.duration_minutes),
      passingScore: Number(e.passing_score),
      status: e.status as "draft" | "published" | "closed",
      createdBy: String(e.created_by),
      teacherName: String(e.teacher_name),
      questions: qs,
      questionCount: qs.length,
      totalPoints: qs.reduce((acc, q) => acc + q.points, 0),
      security: {
        requireFullscreen: Boolean(e.require_fullscreen),
        blockShortcuts: Boolean(e.block_shortcuts),
        maxViolations: Number(e.max_violations),
        shuffleQuestions: Boolean(e.shuffle_questions),
        showResultToStudent: Boolean(e.show_result_to_student),
      },
      createdAt: toIso(e.created_at),
    };
  });

  cachedExams = { data: exams, expiresAt: Date.now() + CACHE_TTL_MS };
  return exams;
}

async function getExamSummariesCached(): Promise<ServerExam[]> {
  if (cachedExamSummaries && Date.now() < cachedExamSummaries.expiresAt) {
    return cachedExamSummaries.data;
  }
  const pool = getPool();
  const [[examRows], [aggRows], [attemptAggRows]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time,
              token, duration_minutes, passing_score, status, created_by, teacher_name,
              require_fullscreen, block_shortcuts, max_violations, shuffle_questions, show_result_to_student, created_at
       FROM exams ORDER BY created_at DESC`,
    ),
    pool.query<RowDataPacket[]>(
      `SELECT exam_id, COUNT(*) AS question_count, COALESCE(SUM(points), 0) AS total_points
       FROM questions GROUP BY exam_id`,
    ),
    pool.query<RowDataPacket[]>(
      `SELECT exam_id, COUNT(*) AS attempt_count
       FROM exam_attempts GROUP BY exam_id`,
    ),
  ]);

  const aggByExam = new Map<string, { count: number; totalPoints: number }>();
  for (const row of aggRows) {
    aggByExam.set(String(row.exam_id), {
      count: Number(row.question_count ?? 0),
      totalPoints: Number(row.total_points ?? 0),
    });
  }

  const attemptsByExam = new Map<string, number>();
  for (const row of attemptAggRows) {
    attemptsByExam.set(String(row.exam_id), Number(row.attempt_count ?? 0));
  }

  const summaries: ServerExam[] = examRows.map((e) => {
    let targetClasses: string[] = [];
    if (e.target_classes_json) {
      const parsed =
        typeof e.target_classes_json === "string"
          ? JSON.parse(e.target_classes_json)
          : e.target_classes_json;
      if (Array.isArray(parsed)) {
        targetClasses = parsed.map((c) => String(c));
      }
    }
    if (targetClasses.length === 0 && e.target_class) {
      targetClasses = String(e.target_class)
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
    }
    const agg = aggByExam.get(String(e.id));
    return {
      id: String(e.id),
      title: String(e.title),
      subject: String(e.subject),
      targetClasses,
      scheduledDate: e.scheduled_date ? String(e.scheduled_date) : undefined,
      scheduledStartTime: e.scheduled_start_time
        ? String(e.scheduled_start_time)
        : undefined,
      token: String(e.token),
      durationMinutes: Number(e.duration_minutes),
      passingScore: Number(e.passing_score),
      status: e.status as "draft" | "published" | "closed",
      createdBy: String(e.created_by),
      teacherName: String(e.teacher_name),
      questions: [],
      questionCount: agg?.count ?? 0,
      totalPoints: agg?.totalPoints ?? 0,
      attemptCount: attemptsByExam.get(String(e.id)) ?? 0,
      security: {
        requireFullscreen: Boolean(e.require_fullscreen),
        blockShortcuts: Boolean(e.block_shortcuts),
        maxViolations: Number(e.max_violations),
        shuffleQuestions: Boolean(e.shuffle_questions),
        showResultToStudent: Boolean(e.show_result_to_student),
      },
      createdAt: toIso(e.created_at),
    };
  });

  cachedExamSummaries = {
    data: summaries,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };
  return summaries;
}

function parseOptionImagesJson(raw: unknown): (string | null)[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed)) {
      return parsed.map((img) => (typeof img === "string" && img ? img : null));
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function mapQuestionRow(q: RowDataPacket): ServerQuestion {
  const parsedOptions =
    typeof q.options_json === "string"
      ? JSON.parse(q.options_json)
      : q.options_json;
  return {
    id: String(q.id),
    code: q.code ? String(q.code) : undefined,
    subject: q.subject ? String(q.subject) : undefined,
    classLevel: q.class_level ? String(q.class_level) : undefined,
    topic: q.topic ? String(q.topic) : undefined,
    active:
      q.active === undefined || q.active === null ? true : Boolean(q.active),
    type: q.type as ServerQuestionType,
    text: String(q.text),
    imageUrl: q.image_url ? String(q.image_url) : undefined,
    options: Array.isArray(parsedOptions) ? parsedOptions.map(String) : [],
    optionImages: parseOptionImagesJson(q.option_images_json),
    correctAnswer: String(q.correct_answer),
    points: Number(q.points),
    explanation: q.explanation ? String(q.explanation) : undefined,
  };
}

function extractQuestionMediaRefs(
  imageUrl?: string | null,
  optionImages?: (string | null)[] | null,
): Array<{ slot: string; url: string }> {
  const refs: Array<{ slot: string; url: string }> = [];
  if (typeof imageUrl === "string" && imageUrl.trim()) {
    refs.push({ slot: "question", url: imageUrl.trim() });
  }
  if (Array.isArray(optionImages)) {
    for (let i = 0; i < optionImages.length; i++) {
      const url = optionImages[i];
      if (typeof url === "string" && url.trim()) {
        refs.push({ slot: `opt_${i}`, url: url.trim() });
      }
    }
  }
  return refs;
}

async function syncQuestionMediaRefs(
  executor: Pick<ReturnType<typeof getPool>, "execute">,
  questionId: string,
  imageUrl?: string | null,
  optionImages?: (string | null)[] | null,
): Promise<void> {
  await executor.execute(
    `DELETE FROM question_media_refs WHERE question_id = ?`,
    [questionId],
  );
  const refs = extractQuestionMediaRefs(imageUrl, optionImages);
  if (refs.length === 0) return;
  const placeholders = refs.map(() => "(?, ?, ?)").join(", ");
  const values: string[] = [];
  for (const r of refs) {
    values.push(questionId, r.slot, r.url);
  }
  await executor.execute(
    `INSERT IGNORE INTO question_media_refs (question_id, slot, media_url) VALUES ${placeholders}`,
    values,
  );
}

function escapeSqlLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function cleanupUnreferencedQuestionMedia(
  candidateUrls: Array<string | null | undefined>,
  excludeQuestionId?: string,
): Promise<number> {
  const uniqueUrls = Array.from(
    new Set(
      candidateUrls
        .map((u) => (typeof u === "string" ? u.trim() : ""))
        .filter((u) => u.startsWith("/uploads/questions/")),
    ),
  );
  if (uniqueUrls.length === 0) return 0;

  const pool = getPool();
  let deletedCount = 0;

  for (const url of uniqueUrls) {
    const [refRows] = excludeQuestionId
      ? await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM question_media_refs WHERE media_url = ? AND question_id <> ?`,
          [url, excludeQuestionId],
        )
      : await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM question_media_refs WHERE media_url = ?`,
          [url],
        );
    const refCount = Number(refRows[0]?.cnt ?? 0);
    if (refCount > 0) continue;

    // Fallback check against questions columns in case of legacy unindexed rows
    const likePattern = `%${escapeSqlLike(url)}%`;
    const [legacyRows] = excludeQuestionId
      ? await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM questions
           WHERE id <> ? AND (image_url = ? OR option_images_json LIKE ? ESCAPE '\\\\')`,
          [excludeQuestionId, url, likePattern],
        )
      : await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM questions
           WHERE image_url = ? OR option_images_json LIKE ? ESCAPE '\\\\'`,
          [url, likePattern],
        );
    const legacyCount = Number(legacyRows[0]?.cnt ?? 0);
    if (legacyCount > 0) continue;

    if (deleteStructuredQuestionImage(url)) {
      deletedCount += 1;
    }
    await pool.execute(`DELETE FROM question_media WHERE url = ?`, [url]);
  }

  return deletedCount;
}

function sanitizeAttemptAnswersMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = String(k ?? "")
      .trim()
      .slice(0, 64);
    if (!cleanKey || v === null || v === undefined) continue;
    out[cleanKey] = String(v).slice(0, 12000);
  }
  return out;
}

function sanitizeFlaggedQuestionIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item ?? "")
      .trim()
      .slice(0, 64);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

async function bulkUpsertAttemptAnswers(
  attemptId: string,
  answers: Record<string, string>,
  flaggedQuestions: string[],
  elapsedSeconds: number,
  extraSetClause?: string,
  extraParams?: Array<string | number | boolean | null>,
  extraWhereClause?: string,
): Promise<number> {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let affectedRows = 0;
    const whereSuffix = extraWhereClause ? ` AND ${extraWhereClause}` : "";
    if (extraSetClause && extraParams) {
      const [updResult] = await conn.execute(
        `UPDATE exam_attempts SET ${extraSetClause} WHERE id = ?${whereSuffix}`,
        [...extraParams, attemptId],
      );
      affectedRows =
        updResult &&
        typeof updResult === "object" &&
        "affectedRows" in updResult
          ? Number((updResult as { affectedRows: number }).affectedRows || 0)
          : 0;
      if (extraWhereClause && affectedRows === 0) {
        await conn.rollback();
        return 0;
      }
    } else {
      const [updResult] = await conn.execute(
        `UPDATE exam_attempts SET elapsed_seconds = ? WHERE id = ?${whereSuffix}`,
        [elapsedSeconds, attemptId],
      );
      affectedRows =
        updResult &&
        typeof updResult === "object" &&
        "affectedRows" in updResult
          ? Number((updResult as { affectedRows: number }).affectedRows || 0)
          : 0;
    }

    const allQuestionIds = Array.from(
      new Set([...Object.keys(answers), ...flaggedQuestions]),
    );
    if (allQuestionIds.length > 0) {
      const placeholders = allQuestionIds.map(() => "(?, ?, ?, ?)").join(", ");
      const values: Array<string | number | null> = [];
      for (const qId of allQuestionIds) {
        values.push(
          attemptId,
          qId,
          answers[qId] ?? null,
          flaggedQuestions.includes(qId) ? 1 : 0,
        );
      }
      await conn.execute(
        `INSERT INTO attempt_answers (attempt_id, question_id, selected_answer, is_flagged)
         VALUES ${placeholders}
         ON DUPLICATE KEY UPDATE selected_answer = VALUES(selected_answer), is_flagged = VALUES(is_flagged)`,
        values,
      );
    }
    await conn.commit();
    return affectedRows;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function fetchAttemptsHydrated(filter: {
  studentId?: string;
  includeSnapshots?: boolean;
}) {
  const pool = getPool();
  const snapshotCol = filter.includeSnapshots
    ? "a.camera_snapshot"
    : "NULL AS camera_snapshot";
  const whereClause = filter.studentId ? "WHERE a.student_id = ?" : "";
  const params = filter.studentId ? [filter.studentId] : [];

  const [attemptRows] = await pool.query<RowDataPacket[]>(
    `SELECT a.id, a.exam_id, a.student_id, a.status, a.started_at, a.submitted_at,
            a.elapsed_seconds, a.score, a.max_score, a.percentage, a.passed,
            a.camera_status, ${snapshotCol},
            e.title AS exam_title, u.name AS student_name,
            u.identifier AS student_identifier, u.department_or_class AS student_class
     FROM exam_attempts a
     JOIN exams e ON e.id = a.exam_id
     JOIN users u ON u.id = a.student_id
     ${whereClause}
     ORDER BY a.started_at DESC`,
    params,
  );

  if (attemptRows.length === 0) return [];

  const attemptIds = attemptRows.map((a) => String(a.id));
  const idPlaceholders = attemptIds.map(() => "?").join(", ");

  const [[answerRows], [violationRows]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT attempt_id, question_id, selected_answer, is_flagged
       FROM attempt_answers WHERE attempt_id IN (${idPlaceholders})`,
      attemptIds,
    ),
    pool.query<RowDataPacket[]>(
      `SELECT id, attempt_id, type, detail, created_at
       FROM violations WHERE attempt_id IN (${idPlaceholders}) ORDER BY created_at ASC`,
      attemptIds,
    ),
  ]);

  const answersByAttempt = new Map<string, Record<string, string>>();
  const flaggedByAttempt = new Map<string, string[]>();
  for (const ans of answerRows) {
    const attId = String(ans.attempt_id);
    if (ans.selected_answer !== null && ans.selected_answer !== undefined) {
      const map = answersByAttempt.get(attId) ?? {};
      map[String(ans.question_id)] = String(ans.selected_answer);
      answersByAttempt.set(attId, map);
    }
    if (ans.is_flagged) {
      const flags = flaggedByAttempt.get(attId) ?? [];
      flags.push(String(ans.question_id));
      flaggedByAttempt.set(attId, flags);
    }
  }

  const violationsByAttempt = new Map<string, unknown[]>();
  for (const v of violationRows) {
    const attId = String(v.attempt_id);
    const list = violationsByAttempt.get(attId) ?? [];
    list.push({
      id: String(v.id),
      type: v.type,
      detail: String(v.detail),
      timestamp: toIso(v.created_at),
    });
    violationsByAttempt.set(attId, list);
  }

  return attemptRows.map((a) => ({
    id: String(a.id),
    examId: String(a.exam_id),
    examTitle: String(a.exam_title),
    studentId: String(a.student_id),
    studentName: String(a.student_name),
    studentIdentifier: String(a.student_identifier),
    studentClass: String(a.student_class),
    status: a.status,
    startedAt: toIso(a.started_at),
    submittedAt: a.submitted_at ? toIso(a.submitted_at) : undefined,
    elapsedSeconds: Number(a.elapsed_seconds),
    answers: answersByAttempt.get(String(a.id)) ?? {},
    flaggedQuestions: flaggedByAttempt.get(String(a.id)) ?? [],
    violations: violationsByAttempt.get(String(a.id)) ?? [],
    score: Number(a.score),
    maxScore: Number(a.max_score),
    percentage: Number(a.percentage),
    passed: Boolean(a.passed),
    cameraStatus: a.camera_status || undefined,
    cameraSnapshot: a.camera_snapshot || undefined,
  }));
}

// --- Public Endpoints ---

app.get("/api/health", async (_req: Request, res: Response) => {
  const status = await checkDbHealth();
  res.json(status);
});

app.get("/api/public-config", async (_req: Request, res: Response) => {
  try {
    const globalConfig = await getGlobalConfigCached();
    res.json({ ok: true, globalConfig });
  } catch (err) {
    res.status(503).json({
      ok: false,
      error: err instanceof Error ? err.message : "MySQL unavailable",
    });
  }
});

// Server-side Authentication (verifies password with bcrypt/scrypt, enforces account rate-limit & issues signed Bearer token)
app.post(
  "/api/auth/login",
  loginRateLimiter,
  async (req: Request, res: Response) => {
    try {
      const { email, password, deviceInfo } = req.body as {
        email?: string;
        password?: string;
        deviceInfo?: string;
      };
      const normalizedIdentifier = String(email ?? "")
        .trim()
        .toLowerCase();
      const rawPassword = String(password ?? "");

      if (!normalizedIdentifier || !rawPassword) {
        res.status(400).json({
          ok: false,
          error: "Email atau username dan kata sandi wajib diisi.",
        });
        return;
      }

      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, must_change_password, tokens_invalid_before, created_at
       FROM users WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1`,
        [normalizedIdentifier, normalizedIdentifier],
      );
      const row = rows[0];
      const rateKeys = row
        ? [
            normalizedIdentifier,
            String(row.id),
            String(row.email),
            deriveUsername(row.username, row.email, row.identifier),
          ]
        : [normalizedIdentifier];

      const rateStatus = getAccountRateLimitStatus(rateKeys);
      if (rateStatus.locked) {
        const retryMins = Math.max(
          1,
          Math.ceil(rateStatus.remainingSeconds / 60),
        );
        res.status(429).json({
          ok: false,
          rateLimitLocked: true,
          error: `Terlalu banyak percobaan login gagal. Akun terkunci sementara selama ${retryMins} menit atau hubungi Administrator untuk membuka kunci.`,
        });
        return;
      }

      if (!row || !verifyPassword(rawPassword, String(row.password_hash))) {
        const failure = recordFailedLoginAttempt(
          rateKeys,
          req.ip || req.socket.remoteAddress,
        );
        if (failure.locked) {
          res.status(429).json({
            ok: false,
            rateLimitLocked: true,
            error:
              "Terlalu banyak percobaan login gagal (5 kali). Akun terkunci sementara; hubungi Administrator untuk pemulihan akses.",
          });
          return;
        }
        res.status(401).json({
          ok: false,
          error:
            "Email atau kata sandi salah. Silakan periksa kembali dan coba lagi.",
        });
        return;
      }

      if (!row.active) {
        res.status(403).json({
          ok: false,
          error: "Akun Anda sedang dinonaktifkan oleh Administrator.",
        });
        return;
      }

      const role = row.role as UserRole;
      const globalConfig = await getGlobalConfigCached();
      if (globalConfig.maintenanceMode && role !== "admin") {
        res.status(403).json({
          ok: false,
          error:
            "Sistem sedang dalam Mode Pemeliharaan. Hanya Administrator yang dapat masuk.",
        });
        return;
      }

      clearAccountRateLimit(rateKeys);

      // Transparently upgrade legacy scrypt hashes to bcrypt on login
      const storedHash = String(row.password_hash);
      if (!isBcryptHash(storedHash)) {
        const upgraded = hashPassword(rawPassword);
        await pool.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [
          upgraded,
          row.id,
        ]);
      }

      const userId = String(row.id);
      const userName = String(row.name);
      const dept = String(row.department_or_class);
      const cleanDevice = String(deviceInfo || "Web Browser").slice(0, 120);
      const invalidBefore = Number(row.tokens_invalid_before ?? 0);
      if (invalidBefore > 0) {
        syncUserTokenRevocationEpoch(userId, invalidBefore);
      }

      await pool.execute(
        `INSERT INTO user_sessions (user_id, status, login_at, last_active_at, device_info)
       VALUES (?, 'online', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)
       ON DUPLICATE KEY UPDATE status = 'online', login_at = CURRENT_TIMESTAMP, last_active_at = CURRENT_TIMESTAMP, device_info = VALUES(device_info)`,
        [userId, cleanDevice],
      );
      await appendAuditLog(
        { id: userId, name: userName, role },
        "USER_LOGIN",
        `Masuk ke portal (${cleanDevice})`,
      );

      const token = signAuthToken(userId, role, invalidBefore);
      setAuthCookie(req, res, token);
      res.json({
        ok: true,
        token,
        globalConfig,
        user: {
          id: userId,
          name: userName,
          username: deriveUsername(row.username, row.email, row.identifier),
          email: String(row.email),
          password: "",
          role,
          identifier: String(row.identifier),
          departmentOrClass: dept,
          assignedClasses:
            role === "guru"
              ? (parseJsonStringArray(row.assigned_classes_json) ?? [])
              : undefined,
          additionalSubjects:
            role === "guru"
              ? normalizeServerAdditionalSubjects(
                  parseJsonStringArray(row.additional_subjects_json) ?? [],
                  dept,
                )
              : undefined,
          avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
          active: Boolean(row.active),
          mustChangePassword: Boolean(row.must_change_password),
          createdAt: toIso(row.created_at),
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Login gagal",
      });
    }
  },
);

app.post(
  "/api/auth/complete-password-reset",
  requireAuth,
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const { currentPassword, newPassword, confirmPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
        confirmPassword?: string;
      };
      const oldPass = String(currentPassword ?? "");
      const nextPass = String(newPassword ?? "");
      const confirmPass = String(confirmPassword ?? "");

      if (!oldPass || !nextPass || !confirmPass) {
        res.status(400).json({
          ok: false,
          error: "Sandi sementara, sandi baru, dan konfirmasi wajib diisi.",
        });
        return;
      }
      if (nextPass.length < 8 || nextPass.length > 128) {
        res.status(400).json({
          ok: false,
          error: "Kata sandi baru harus terdiri dari 8 hingga 128 karakter.",
        });
        return;
      }
      if (nextPass !== confirmPass) {
        res.status(400).json({
          ok: false,
          error: "Konfirmasi kata sandi baru tidak cocok.",
        });
        return;
      }
      if (nextPass === oldPass) {
        res.status(400).json({
          ok: false,
          error: "Kata sandi baru harus berbeda dari kata sandi sementara.",
        });
        return;
      }

      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, role, password_hash, active FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const userRow = rows[0];
      if (!userRow || !userRow.active) {
        res.status(403).json({
          ok: false,
          error: "Akun tidak ditemukan atau sedang nonaktif.",
        });
        return;
      }
      if (!verifyPassword(oldPass, String(userRow.password_hash))) {
        res
          .status(400)
          .json({ ok: false, error: "Kata sandi sementara tidak sesuai." });
        return;
      }

      const hashed = hashPassword(nextPass);
      await pool.execute(
        `UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?`,
        [hashed, auth.userId],
      );
      invalidateUsersCache();
      await appendAuditLog(
        {
          id: auth.userId,
          name: String(userRow.name),
          role: userRow.role as UserRole,
        },
        "PASSWORD_CHANGED_ON_LOGIN",
        "Menyelesaikan pembaruan kata sandi wajib setelah reset oleh Administrator",
        "info",
      );
      res.json({ ok: true, mustChangePassword: false });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error ? err.message : "Gagal memperbarui kata sandi.",
      });
    }
  },
);

app.post(
  "/api/auth/logout",
  requireAuth,
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      await pool.execute(
        `UPDATE user_sessions SET status = 'offline', last_active_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
        [req.auth!.userId],
      );
      clearAuthCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      clearAuthCookie(req, res);
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// Lightweight auth status check (no 401 for anonymous users; avoids noisy session probe)
app.get("/api/auth/me", async (req: Request, res: Response) => {
  try {
    const auth = readAuthContext(req);
    if (!auth) {
      res.json({ ok: true, authenticated: false });
      return;
    }

    const pool = getPool();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, role, active, must_change_password, tokens_invalid_before
       FROM users WHERE id = ? LIMIT 1`,
      [auth.userId],
    );
    const row = rows[0];
    if (!row || !row.active) {
      res.json({ ok: true, authenticated: false });
      return;
    }

    const invalidBefore = Number(row.tokens_invalid_before ?? 0);
    if (invalidBefore > 0) {
      syncUserTokenRevocationEpoch(auth.userId, invalidBefore);
      if (auth.iat < invalidBefore) {
        res.json({ ok: true, authenticated: false });
        return;
      }
    }

    res.json({
      ok: true,
      authenticated: true,
      userId: String(row.id),
      role: String(row.role) as UserRole,
      mustChangePassword: Boolean(row.must_change_password),
    });
  } catch (err) {
    // Do not leak internals; frontend can retry/fallback.
    res.status(503).json({
      ok: false,
      authenticated: false,
      error: err instanceof Error ? err.message : "Auth check unavailable",
    });
  }
});

// Role-Scoped Authenticated Session Data (replaces unprotected global /api/bootstrap)
app.get(
  "/api/session/data",
  requireAuth,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const pool = getPool();
      const globalConfig = await getGlobalConfigCached();

      const [selfRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, username, email, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, must_change_password, tokens_invalid_before, created_at
       FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const selfRow = selfRows[0];
      if (!selfRow || !selfRow.active) {
        res
          .status(403)
          .json({ ok: false, error: "Akun tidak aktif atau tidak ditemukan." });
        return;
      }
      const invalidBefore = Number(selfRow.tokens_invalid_before ?? 0);
      if (invalidBefore > 0) {
        syncUserTokenRevocationEpoch(auth.userId, invalidBefore);
        if (auth.iat < invalidBefore) {
          res.status(401).json({
            ok: false,
            error:
              "Sesi login Anda telah direset oleh Administrator. Silakan masuk kembali.",
          });
          return;
        }
      }

      const selfRole = selfRow.role as UserRole;
      const selfDept = String(selfRow.department_or_class);
      const selfUser = {
        id: String(selfRow.id),
        name: String(selfRow.name),
        username: deriveUsername(
          selfRow.username,
          selfRow.email,
          selfRow.identifier,
        ),
        email: String(selfRow.email),
        password: "",
        role: selfRole,
        identifier: String(selfRow.identifier),
        departmentOrClass: selfDept,
        assignedClasses:
          selfRole === "guru"
            ? (parseJsonStringArray(selfRow.assigned_classes_json) ?? [])
            : undefined,
        additionalSubjects:
          selfRole === "guru"
            ? normalizeServerAdditionalSubjects(
                parseJsonStringArray(selfRow.additional_subjects_json) ?? [],
                selfDept,
              )
            : undefined,
        avatarUrl: selfRow.avatar_url ? String(selfRow.avatar_url) : undefined,
        active: Boolean(selfRow.active),
        mustChangePassword: Boolean(selfRow.must_change_password),
        createdAt: toIso(selfRow.created_at),
      };

      if (auth.role === "siswa") {
        const [allExams, myAttempts] = await Promise.all([
          getAllExamsCached(),
          fetchAttemptsHydrated({
            studentId: auth.userId,
            includeSnapshots: false,
          }),
        ]);

        // Students ONLY see published exams for their own class, with answer keys stripped
        const studentExams = allExams
          .filter(
            (exam) =>
              exam.status === "published" &&
              (exam.targetClasses.length === 0 ||
                exam.targetClasses.includes(selfUser.departmentOrClass)),
          )
          .map((exam) => {
            const submittedAttempt = myAttempts.find(
              (a) => a.examId === exam.id && a.status === "submitted",
            );
            const canRevealKey = Boolean(
              submittedAttempt && exam.security.showResultToStudent,
            );
            const activeQuestions = exam.questions.filter(
              (q) => q.active !== false,
            );
            return {
              ...exam,
              questionCount: activeQuestions.length,
              totalPoints: activeQuestions.reduce(
                (acc, q) => acc + q.points,
                0,
              ),
              questions: activeQuestions.map((q) => ({
                ...q,
                correctAnswer: canRevealKey ? q.correctAnswer : "",
                explanation: canRevealKey ? q.explanation : undefined,
              })),
            };
          });

        res.json({
          ok: true,
          userId: selfUser.id,
          data: {
            users: [selfUser],
            exams: studentExams,
            attempts: myAttempts,
            auditLogs: [],
            userSessions: [],
            globalConfig,
          },
        });
        return;
      }

      // Guru & Admin receive lightweight exam metadata summaries (questions & media loaded via pagination/detail endpoints)
      if (auth.role === "guru") {
        const [examSummaries, attempts] = await Promise.all([
          getExamSummariesCached(),
          fetchAttemptsHydrated({ includeSnapshots: false }),
        ]);
        res.json({
          ok: true,
          userId: selfUser.id,
          data: {
            users: [selfUser],
            exams: examSummaries,
            attempts,
            auditLogs: [],
            userSessions: [],
            globalConfig,
          },
        });
        return;
      }

      // Admin gets full operational data (password hashes NEVER included) via parallel queries
      const auditLimit = globalConfig.shedNonEssentialReads ? 25 : 100;
      const [examSummaries, users, [auditRows], [sessionRows], attempts] =
        await Promise.all([
          getExamSummariesCached(),
          getAllUsersCached(),
          pool.query<RowDataPacket[]>(
            `SELECT id, actor_id, actor_name, actor_role, action, target, severity, created_at
         FROM audit_logs ORDER BY created_at DESC LIMIT ?`,
            [auditLimit],
          ),
          pool.query<RowDataPacket[]>(
            `SELECT s.user_id, s.status, s.login_at, s.last_active_at, s.device_info,
                u.name AS user_name, u.email AS user_email, u.role AS user_role,
                u.identifier, u.department_or_class
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id
         ORDER BY s.last_active_at DESC`,
          ),
          fetchAttemptsHydrated({
            includeSnapshots: !globalConfig.shedNonEssentialReads,
          }),
        ]);

      const userSessions = sessionRows.map((s) => ({
        userId: String(s.user_id),
        userName: String(s.user_name),
        userEmail: String(s.user_email),
        userRole: s.user_role as UserRole,
        identifier: String(s.identifier),
        departmentOrClass: String(s.department_or_class),
        status: (s.status === "online" ? "online" : "offline") as
          | "online"
          | "offline",
        loginAt: toIso(s.login_at),
        lastActiveAt: toIso(s.last_active_at),
        deviceInfo: String(s.device_info || "Web Browser"),
      }));

      const auditLogs = auditRows.map((l) => ({
        id: String(l.id),
        actorId: String(l.actor_id),
        actorName: String(l.actor_name),
        actorRole: l.actor_role,
        action: String(l.action),
        target: String(l.target),
        severity: l.severity,
        timestamp: toIso(l.created_at),
      }));

      res.json({
        ok: true,
        userId: selfUser.id,
        data: {
          users,
          exams: examSummaries,
          attempts,
          auditLogs,
          userSessions,
          globalConfig,
        },
      });
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : "MySQL unavailable",
      });
    }
  },
);

// --- Self-Service Profile & Password Management (Admin & Guru only, strictly own account) ---

app.patch(
  "/api/profile",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const body = req.body as {
        name?: string;
        email?: string;
        role?: unknown;
        id?: unknown;
        assignedClasses?: unknown;
        departmentOrClass?: unknown;
        managedClasses?: unknown;
        avatarUrl?: string | null;
      };

      // Reject any attempt to tamper with role, target ID, or class assignment fields
      if (
        body.role !== undefined ||
        body.id !== undefined ||
        body.assignedClasses !== undefined ||
        body.departmentOrClass !== undefined ||
        body.managedClasses !== undefined
      ) {
        res.status(403).json({
          ok: false,
          error:
            "Perubahan role, ID akun, atau data penugasan kelas tidak diizinkan melalui halaman profil.",
        });
        return;
      }

      const cleanName = String(body.name ?? "").trim();
      const cleanEmail = String(body.email ?? "")
        .trim()
        .toLowerCase();
      if (cleanName.length < 2 || cleanName.length > 150) {
        res.status(400).json({
          ok: false,
          error: "Nama lengkap harus diisi (2–150 karakter).",
        });
        return;
      }
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
        cleanEmail.length > 190
      ) {
        res
          .status(400)
          .json({ ok: false, error: "Format alamat email tidak valid." });
        return;
      }

      const pool = getPool();
      const [selfRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, username, email, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, created_at
         FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const selfRow = selfRows[0];
      if (!selfRow || !selfRow.active) {
        res
          .status(403)
          .json({ ok: false, error: "Akun tidak ditemukan atau tidak aktif." });
        return;
      }

      const [dupRows] = await pool.query<RowDataPacket[]>(
        `SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1`,
        [cleanEmail, auth.userId],
      );
      if (dupRows.length > 0) {
        res.status(409).json({
          ok: false,
          error: "Alamat email sudah digunakan oleh akun lain.",
        });
        return;
      }

      const prevAvatarUrl = selfRow.avatar_url
        ? String(selfRow.avatar_url)
        : undefined;
      let nextAvatarUrl: string | null = prevAvatarUrl ?? null;
      if (body.avatarUrl !== undefined) {
        if (body.avatarUrl === null || body.avatarUrl === "") {
          nextAvatarUrl = null;
        } else {
          const requestedAvatar = String(body.avatarUrl).trim();
          const safeSegment =
            auth.userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "user";
          if (!requestedAvatar.startsWith(`/uploads/avatars/${safeSegment}/`)) {
            res.status(400).json({
              ok: false,
              error: "URL foto profil tidak valid untuk akun ini.",
            });
            return;
          }
          nextAvatarUrl = requestedAvatar;
        }
      }

      await pool.execute(
        `UPDATE users SET name = ?, email = ?, avatar_url = ? WHERE id = ?`,
        [cleanName, cleanEmail, nextAvatarUrl, auth.userId],
      );
      invalidateUsersCache();

      if (cleanName !== String(selfRow.name)) {
        await pool.execute(
          `UPDATE exams SET teacher_name = ? WHERE created_by = ?`,
          [cleanName, auth.userId],
        );
        invalidateExamCache();
      }

      if (prevAvatarUrl && prevAvatarUrl !== nextAvatarUrl) {
        deleteStructuredAvatarImage(prevAvatarUrl);
      }

      await appendAuditLog(
        { id: auth.userId, name: cleanName, role: auth.role },
        "PROFILE_UPDATED",
        `Memperbarui informasi profil (${cleanName} • ${cleanEmail})`,
      );

      const selfRole = selfRow.role as UserRole;
      const selfDept = String(selfRow.department_or_class);
      res.json({
        ok: true,
        user: {
          id: String(selfRow.id),
          name: cleanName,
          username: deriveUsername(
            selfRow.username,
            cleanEmail,
            selfRow.identifier,
          ),
          email: cleanEmail,
          password: "",
          role: selfRole,
          identifier: String(selfRow.identifier),
          departmentOrClass: selfDept,
          assignedClasses:
            selfRole === "guru"
              ? (parseJsonStringArray(selfRow.assigned_classes_json) ?? [])
              : undefined,
          additionalSubjects:
            selfRole === "guru"
              ? normalizeServerAdditionalSubjects(
                  parseJsonStringArray(selfRow.additional_subjects_json) ?? [],
                  selfDept,
                )
              : undefined,
          avatarUrl: nextAvatarUrl ?? undefined,
          active: Boolean(selfRow.active),
          createdAt: toIso(selfRow.created_at),
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal memperbarui profil.",
      });
    }
  },
);

// Guru-only self-service management of additional teaching subjects (strictly bound to req.auth.userId)
app.patch(
  "/api/profile/subjects",
  requireAuth,
  requireRole("guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const body = req.body as {
        additionalSubjects?: unknown;
        userId?: unknown;
        id?: unknown;
        departmentOrClass?: unknown;
        role?: unknown;
      };
      if (
        body.userId !== undefined ||
        body.id !== undefined ||
        body.departmentOrClass !== undefined ||
        body.role !== undefined
      ) {
        res.status(403).json({
          ok: false,
          error:
            "Perubahan identitas atau mata pelajaran utama tidak diizinkan melalui rute ini.",
        });
        return;
      }
      if (!Array.isArray(body.additionalSubjects)) {
        res.status(400).json({
          ok: false,
          error: "Daftar mata pelajaran tambahan harus berupa array.",
        });
        return;
      }

      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, department_or_class, active FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const row = rows[0];
      if (!row || !row.active) {
        res.status(403).json({
          ok: false,
          error: "Akun guru tidak ditemukan atau tidak aktif.",
        });
        return;
      }

      const primarySubject = String(row.department_or_class);
      const cleanAdditional = normalizeServerAdditionalSubjects(
        body.additionalSubjects,
        primarySubject,
      );

      await pool.execute(
        `UPDATE users SET additional_subjects_json = ? WHERE id = ?`,
        [JSON.stringify(cleanAdditional), auth.userId],
      );
      invalidateUsersCache();

      await appendAuditLog(
        { id: auth.userId, name: String(row.name), role: "guru" },
        "TEACHER_SUBJECTS_UPDATED",
        `Memperbarui mata pelajaran tambahan: ${cleanAdditional.join(", ") || "Kosong"}`,
      );

      res.json({ ok: true, additionalSubjects: cleanAdditional });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal memperbarui daftar mata pelajaran.",
      });
    }
  },
);

app.post(
  "/api/profile/avatar",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const { base64Data } = req.body as { base64Data?: string };
      if (!base64Data) {
        res
          .status(400)
          .json({ ok: false, error: "File foto profil wajib disertakan." });
        return;
      }

      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT name, avatar_url FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const userRow = rows[0];
      if (!userRow) {
        res
          .status(404)
          .json({ ok: false, error: "Akun pengguna tidak ditemukan." });
        return;
      }

      const saved = saveStructuredAvatarImage({
        userId: auth.userId,
        base64Data,
      });

      const prevAvatar = userRow.avatar_url
        ? String(userRow.avatar_url)
        : undefined;
      await pool.execute(`UPDATE users SET avatar_url = ? WHERE id = ?`, [
        saved.url,
        auth.userId,
      ]);
      invalidateUsersCache();
      if (prevAvatar && prevAvatar !== saved.url) {
        deleteStructuredAvatarImage(prevAvatar);
      }

      await appendAuditLog(
        { id: auth.userId, name: String(userRow.name), role: auth.role },
        "PROFILE_AVATAR_UPDATED",
        `Mengganti foto profil akun`,
      );

      res.json({ ok: true, url: saved.url });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error ? err.message : "Gagal mengunggah foto profil.",
      });
    }
  },
);

app.delete(
  "/api/profile/avatar",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT name, avatar_url FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const userRow = rows[0];
      if (!userRow) {
        res
          .status(404)
          .json({ ok: false, error: "Akun pengguna tidak ditemukan." });
        return;
      }

      const prevAvatar = userRow.avatar_url
        ? String(userRow.avatar_url)
        : undefined;
      await pool.execute(`UPDATE users SET avatar_url = NULL WHERE id = ?`, [
        auth.userId,
      ]);
      invalidateUsersCache();
      if (prevAvatar) {
        deleteStructuredAvatarImage(prevAvatar);
      }

      await appendAuditLog(
        { id: auth.userId, name: String(userRow.name), role: auth.role },
        "PROFILE_AVATAR_REMOVED",
        `Menghapus foto profil akun`,
      );

      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error ? err.message : "Gagal menghapus foto profil.",
      });
    }
  },
);

app.post(
  "/api/profile/password",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const { currentPassword, newPassword, confirmPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
        confirmPassword?: string;
      };

      const oldPass = String(currentPassword ?? "");
      const nextPass = String(newPassword ?? "");
      const confirmPass = String(confirmPassword ?? "");

      if (!oldPass || !nextPass || !confirmPass) {
        res.status(400).json({
          ok: false,
          error:
            "Password lama, password baru, dan konfirmasi password wajib diisi.",
        });
        return;
      }
      if (nextPass.length < 8) {
        res.status(400).json({
          ok: false,
          error: "Password baru minimal harus terdiri dari 8 karakter.",
        });
        return;
      }
      if (nextPass.length > 128) {
        res.status(400).json({
          ok: false,
          error: "Password baru maksimal 128 karakter.",
        });
        return;
      }
      if (nextPass !== confirmPass) {
        res.status(400).json({
          ok: false,
          error: "Konfirmasi password baru tidak cocok.",
        });
        return;
      }

      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, role, password_hash, active FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const userRow = rows[0];
      if (!userRow || !userRow.active) {
        res
          .status(403)
          .json({ ok: false, error: "Akun tidak ditemukan atau tidak aktif." });
        return;
      }

      if (!verifyPassword(oldPass, String(userRow.password_hash))) {
        res.status(400).json({
          ok: false,
          error: "Password lama yang Anda masukkan tidak sesuai.",
        });
        return;
      }

      const hashedNewPassword = hashPassword(nextPass);
      await pool.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [
        hashedNewPassword,
        auth.userId,
      ]);

      await appendAuditLog(
        {
          id: auth.userId,
          name: String(userRow.name),
          role: userRow.role as UserRole,
        },
        "PASSWORD_CHANGED",
        `Mengubah password akun secara mandiri (bcrypt)`,
        "warning",
      );

      res.json({
        ok: true,
        message: "Password berhasil diperbarui dan disimpan terenkripsi.",
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal mengubah password.",
      });
    }
  },
);

// --- Admin-Only User & Platform Management ---

function hydrateAdminManagedUserRow(r: RowDataPacket) {
  const id = String(r.id);
  const role = r.role as UserRole;
  const dept = String(r.department_or_class);
  const email = String(r.email);
  const identifier = String(r.identifier);
  const username = deriveUsername(r.username, email, identifier);
  const rateStatus = getAccountRateLimitStatus([id, email, username]);
  return {
    id,
    name: String(r.name),
    username,
    email,
    password: "",
    role,
    identifier,
    departmentOrClass: dept,
    assignedClasses:
      role === "guru"
        ? (parseJsonStringArray(r.assigned_classes_json) ?? [])
        : undefined,
    additionalSubjects:
      role === "guru"
        ? normalizeServerAdditionalSubjects(
            parseJsonStringArray(r.additional_subjects_json) ?? [],
            dept,
          )
        : undefined,
    avatarUrl: r.avatar_url ? String(r.avatar_url) : undefined,
    active: Boolean(r.active),
    mustChangePassword: Boolean(r.must_change_password),
    createdAt: toIso(r.created_at),
    sessionStatus: (r.session_status === "online" ? "online" : "offline") as
      | "online"
      | "offline",
    lastLoginAt: r.login_at ? toIso(r.login_at) : undefined,
    lastActiveAt: r.last_active_at ? toIso(r.last_active_at) : undefined,
    deviceInfo: r.device_info ? String(r.device_info) : undefined,
    rateLimitLocked: rateStatus.locked,
    failedLoginAttempts: rateStatus.failedAttempts,
    rateLimitRemainingSeconds: rateStatus.remainingSeconds,
  };
}

app.get(
  "/api/admin/users",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response) => {
    try {
      const rawSearch = String(req.query.search ?? "")
        .trim()
        .toLowerCase()
        .slice(0, 120);
      const rawRole = String(req.query.role ?? "all")
        .trim()
        .toLowerCase();

      const pool = getPool();
      const whereClauses: string[] = [];
      const params: unknown[] = [];

      if (rawRole === "siswa" || rawRole === "guru" || rawRole === "admin") {
        whereClauses.push("u.role = ?");
        params.push(rawRole);
      }
      if (rawSearch) {
        const like = `%${rawSearch}%`;
        whereClauses.push(
          '(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE(u.username, "")) LIKE ? OR LOWER(u.identifier) LIKE ? OR LOWER(u.department_or_class) LIKE ?)',
        );
        params.push(like, like, like, like, like);
      }

      const whereSql =
        whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT u.id, u.name, u.username, u.email, u.role, u.identifier, u.department_or_class,
              u.assigned_classes_json, u.additional_subjects_json, u.avatar_url, u.active,
              u.must_change_password, u.created_at,
              s.status AS session_status, s.login_at, s.last_active_at, s.device_info
       FROM users u
       LEFT JOIN user_sessions s ON s.user_id = u.id
       ${whereSql}
       ORDER BY u.role ASC, u.name ASC`,
        params,
      );

      res.json({
        ok: true,
        users: rows.map(hydrateAdminManagedUserRow),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error ? err.message : "Gagal memuat daftar pengguna.",
      });
    }
  },
);

app.get(
  "/api/admin/users/:id",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT u.id, u.name, u.username, u.email, u.role, u.identifier, u.department_or_class,
              u.assigned_classes_json, u.additional_subjects_json, u.avatar_url, u.active,
              u.must_change_password, u.created_at,
              s.status AS session_status, s.login_at, s.last_active_at, s.device_info
       FROM users u
       LEFT JOIN user_sessions s ON s.user_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
        [id],
      );
      const row = rows[0];
      if (!row) {
        res
          .status(404)
          .json({ ok: false, error: "Akun pengguna tidak ditemukan." });
        return;
      }
      res.json({ ok: true, user: hydrateAdminManagedUserRow(row) });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal memuat detail akun pengguna.",
      });
    }
  },
);

app.patch(
  "/api/admin/users/:id",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const body = req.body as {
        name?: string;
        email?: string;
        username?: string;
        identifier?: string;
        role?: UserRole;
        departmentOrClass?: string;
        assignedClasses?: unknown;
        active?: boolean;
      };

      const pool = getPool();
      const [[existingRows], globalConfig] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT id, name, username, email, role, identifier, department_or_class, assigned_classes_json, active
         FROM users WHERE id = ? LIMIT 1`,
          [id],
        ),
        getGlobalConfigCached(),
      ]);
      const existing = existingRows[0];
      if (!existing) {
        res
          .status(404)
          .json({ ok: false, error: "Akun pengguna tidak ditemukan." });
        return;
      }

      const cleanName = String(body.name ?? existing.name)
        .trim()
        .slice(0, 150);
      const cleanEmail = String(body.email ?? existing.email)
        .trim()
        .toLowerCase()
        .slice(0, 190);
      const cleanUsername = String(
        body.username ??
          deriveUsername(
            existing.username,
            existing.email,
            existing.identifier,
          ),
      )
        .trim()
        .toLowerCase()
        .slice(0, 80);
      const cleanIdentifier = String(body.identifier ?? existing.identifier)
        .trim()
        .slice(0, 80);
      const cleanRole: UserRole =
        body.role === "admin" || body.role === "guru" || body.role === "siswa"
          ? body.role
          : (existing.role as UserRole);
      const cleanDept = String(
        body.departmentOrClass ?? existing.department_or_class,
      )
        .trim()
        .slice(0, 120);
      const cleanActive =
        body.active !== undefined
          ? Boolean(body.active)
          : Boolean(existing.active);

      if (cleanName.length < 2) {
        res.status(400).json({
          ok: false,
          field: "name",
          error: "Nama lengkap minimal 2 karakter.",
        });
        return;
      }
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({
          ok: false,
          field: "email",
          error: "Format alamat email tidak valid.",
        });
        return;
      }
      if (!cleanUsername || !/^[a-z0-9._-]{3,80}$/.test(cleanUsername)) {
        res.status(400).json({
          ok: false,
          field: "username",
          error:
            "Username minimal 3 karakter dan hanya boleh huruf kecil, angka, titik, garis bawah, atau tanda hubung.",
        });
        return;
      }
      if (!cleanIdentifier) {
        res.status(400).json({
          ok: false,
          field: "identifier",
          error: "Nomor identitas (NISN / NIP / ID Staf) wajib diisi.",
        });
        return;
      }
      if (!cleanDept) {
        res.status(400).json({
          ok: false,
          field: "departmentOrClass",
          error: "Kelas atau bidang studi wajib diisi.",
        });
        return;
      }
      if (id === req.auth!.userId && !cleanActive) {
        res.status(400).json({
          ok: false,
          field: "active",
          error: "Administrator tidak dapat menonaktifkan akun sendiri.",
        });
        return;
      }
      if (id === req.auth!.userId && cleanRole !== "admin") {
        res.status(400).json({
          ok: false,
          field: "role",
          error:
            "Administrator tidak dapat mengubah peran akun yang sedang digunakan sendiri.",
        });
        return;
      }

      const [dupRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, email, username, identifier FROM users
       WHERE id <> ? AND (LOWER(email) = ? OR LOWER(COALESCE(username, '')) = ? OR LOWER(identifier) = ?)
       LIMIT 1`,
        [id, cleanEmail, cleanUsername, cleanIdentifier.toLowerCase()],
      );
      const dup = dupRows[0];
      if (dup) {
        if (String(dup.email).toLowerCase() === cleanEmail) {
          res.status(409).json({
            ok: false,
            field: "email",
            error: `Email "${cleanEmail}" sudah digunakan oleh akun lain.`,
          });
          return;
        }
        if (String(dup.username ?? "").toLowerCase() === cleanUsername) {
          res.status(409).json({
            ok: false,
            field: "username",
            error: `Username "${cleanUsername}" sudah digunakan oleh akun lain.`,
          });
          return;
        }
        res.status(409).json({
          ok: false,
          field: "identifier",
          error: `Nomor identitas "${cleanIdentifier}" sudah terdaftar pada akun lain.`,
        });
        return;
      }

      const managedMap = new Map<string, string>(
        globalConfig.managedClasses.map((c) => [c.toLowerCase(), c]),
      );
      let cleanAssigned: string[] | null = null;
      if (cleanRole === "guru") {
        const sourceClasses =
          body.assignedClasses !== undefined
            ? normalizeServerClassList(body.assignedClasses)
            : (parseJsonStringArray(existing.assigned_classes_json) ?? []);
        cleanAssigned = sourceClasses
          .map((c) => managedMap.get(c.toLowerCase()))
          .filter((c): c is string => Boolean(c));
      }

      await pool.execute(
        `UPDATE users
       SET name = ?, username = ?, email = ?, identifier = ?, role = ?, department_or_class = ?, assigned_classes_json = ?, active = ?
       WHERE id = ?`,
        [
          cleanName,
          cleanUsername,
          cleanEmail,
          cleanIdentifier,
          cleanRole,
          cleanDept,
          cleanAssigned !== null ? JSON.stringify(cleanAssigned) : null,
          cleanActive ? 1 : 0,
          id,
        ],
      );

      if (!cleanActive) {
        const cutoff = Math.floor(Date.now() / 1000) + 1;
        revokeUserTokensBefore(id, cutoff);
        await pool.execute(
          `UPDATE users SET tokens_invalid_before = ? WHERE id = ?`,
          [cutoff, id],
        );
        await pool.execute(
          `UPDATE user_sessions SET status = 'offline', last_active_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
          [id],
        );
      }

      invalidateUsersCache();
      invalidateTrafficCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "ADMIN_USER_UPDATED",
        `Memperbarui data akun ${cleanRole.toUpperCase()}: ${cleanName} (${cleanEmail}) · Status: ${cleanActive ? "Aktif" : "Nonaktif"}`,
        cleanActive ? "info" : "warning",
      );

      const [updatedRows] = await pool.query<RowDataPacket[]>(
        `SELECT u.id, u.name, u.username, u.email, u.role, u.identifier, u.department_or_class,
              u.assigned_classes_json, u.additional_subjects_json, u.avatar_url, u.active,
              u.must_change_password, u.created_at,
              s.status AS session_status, s.login_at, s.last_active_at, s.device_info
       FROM users u
       LEFT JOIN user_sessions s ON s.user_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
        [id],
      );
      res.json({ ok: true, user: hydrateAdminManagedUserRow(updatedRows[0]) });
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        res.status(409).json({
          ok: false,
          field: "email",
          error:
            "Email, username, atau nomor identitas sudah digunakan oleh akun lain.",
        });
        return;
      }
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal memperbarui data akun pengguna.",
      });
    }
  },
);

app.put(
  "/api/admin/users/:id/reset-password",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { newPassword, mustChangePassword = true } = req.body as {
        newPassword?: string;
        mustChangePassword?: boolean;
      };

      const nextPass = String(newPassword ?? "");
      if (nextPass.length < 6 || nextPass.length > 128) {
        res.status(400).json({
          ok: false,
          field: "newPassword",
          error: "Kata sandi baru harus terdiri dari 6 hingga 128 karakter.",
        });
        return;
      }

      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, username, email, role, identifier FROM users WHERE id = ? LIMIT 1`,
        [id],
      );
      const target = rows[0];
      if (!target) {
        res
          .status(404)
          .json({ ok: false, error: "Akun pengguna tidak ditemukan." });
        return;
      }

      const hashed = hashPassword(nextPass);
      const requireResetFlag = Boolean(mustChangePassword);
      const cutoff = Math.floor(Date.now() / 1000) + 1;

      await pool.execute(
        `UPDATE users SET password_hash = ?, must_change_password = ?, tokens_invalid_before = ? WHERE id = ?`,
        [hashed, requireResetFlag ? 1 : 0, cutoff, id],
      );
      await pool.execute(
        `UPDATE user_sessions SET status = 'offline', last_active_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
        [id],
      );

      revokeUserTokensBefore(id, cutoff);
      clearAccountRateLimit([
        id,
        String(target.email),
        deriveUsername(target.username, target.email, target.identifier),
      ]);
      invalidateUsersCache();
      invalidateTrafficCache();

      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "ADMIN_PASSWORD_RESET",
        `Reset kata sandi akun ${String(target.role).toUpperCase()} [target:${id}]: ${String(target.name)} (${String(target.email)})${requireResetFlag ? " · Wajib ganti sandi saat login berikutnya" : ""}`,
        "warning",
      );

      const [updatedRows] = await pool.query<RowDataPacket[]>(
        `SELECT u.id, u.name, u.username, u.email, u.role, u.identifier, u.department_or_class,
              u.assigned_classes_json, u.additional_subjects_json, u.avatar_url, u.active,
              u.must_change_password, u.created_at,
              s.status AS session_status, s.login_at, s.last_active_at, s.device_info
       FROM users u
       LEFT JOIN user_sessions s ON s.user_id = u.id
       WHERE u.id = ?
       LIMIT 1`,
        [id],
      );

      res.json({
        ok: true,
        user: hydrateAdminManagedUserRow(updatedRows[0]),
        message: `Kata sandi untuk ${String(target.name)} berhasil direset dan dienkripsi.`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal mereset kata sandi pengguna.",
      });
    }
  },
);

app.post(
  "/api/admin/users/:id/unlock-rate-limit",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, username, email, role, identifier FROM users WHERE id = ? LIMIT 1`,
        [id],
      );
      const target = rows[0];
      if (!target) {
        res
          .status(404)
          .json({ ok: false, error: "Akun pengguna tidak ditemukan." });
        return;
      }

      const username = deriveUsername(
        target.username,
        target.email,
        target.identifier,
      );
      clearAccountRateLimit([id, String(target.email), username]);

      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "ADMIN_RATE_LIMIT_UNLOCKED",
        `Membuka kunci rate-limit login untuk ${String(target.name)} (${username}) [target:${id}]`,
        "info",
      );

      res.json({
        ok: true,
        rateLimitLocked: false,
        failedLoginAttempts: 0,
        message: `Kunci rate-limit login untuk ${String(target.name)} telah dibuka.`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal membuka kunci rate limit.",
      });
    }
  },
);

app.post(
  "/api/admin/users/:id/reset-sessions",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, username, email, role, identifier FROM users WHERE id = ? LIMIT 1`,
        [id],
      );
      const target = rows[0];
      if (!target) {
        res
          .status(404)
          .json({ ok: false, error: "Akun pengguna tidak ditemukan." });
        return;
      }

      const cutoff = Math.floor(Date.now() / 1000) + 1;
      await pool.execute(
        `UPDATE users SET tokens_invalid_before = ? WHERE id = ?`,
        [cutoff, id],
      );
      await pool.execute(
        `UPDATE user_sessions SET status = 'offline', last_active_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
        [id],
      );
      revokeUserTokensBefore(id, cutoff);
      invalidateUsersCache();
      invalidateTrafficCache();

      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "ADMIN_USER_SESSION_RESET",
        `Mereset sesi perangkat aktif untuk ${String(target.name)} (${String(target.email)}) [target:${id}]`,
        "warning",
      );

      res.json({
        ok: true,
        sessionStatus: "offline",
        message: `Seluruh sesi perangkat untuk ${String(target.name)} telah diputus.`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error ? err.message : "Gagal mereset sesi perangkat.",
      });
    }
  },
);

app.post(
  "/api/users",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const {
        id,
        name,
        username,
        email,
        role,
        identifier,
        departmentOrClass,
        assignedClasses,
        additionalSubjects,
      } = req.body;

      const cleanName = String(name ?? "")
        .trim()
        .slice(0, 150);
      const cleanEmail = String(email ?? "")
        .trim()
        .toLowerCase()
        .slice(0, 190);
      const cleanRole = role as UserRole;
      const cleanIdentifier = String(identifier ?? "")
        .trim()
        .slice(0, 80);
      const cleanDept = String(departmentOrClass ?? "")
        .trim()
        .slice(0, 120);

      if (!cleanName || !cleanEmail || !cleanEmail.includes("@")) {
        res.status(400).json({
          ok: false,
          error: "Nama lengkap dan alamat email yang valid wajib diisi.",
        });
        return;
      }
      if (
        cleanRole !== "admin" &&
        cleanRole !== "guru" &&
        cleanRole !== "siswa"
      ) {
        res
          .status(400)
          .json({ ok: false, error: "Peran pengguna tidak valid." });
        return;
      }
      if (!cleanIdentifier || !cleanDept) {
        res.status(400).json({
          ok: false,
          error: "Nomor identitas dan kelas/bidang studi wajib diisi.",
        });
        return;
      }

      const cleanId =
        typeof id === "string" && id.trim()
          ? id.trim().slice(0, 64)
          : `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const pool = getPool();
      const globalConfig = await getGlobalConfigCached();
      const managedMap = new Map<string, string>(
        globalConfig.managedClasses.map((c) => [c.toLowerCase(), c]),
      );
      const cleanUsername = deriveUsername(
        username,
        cleanEmail,
        cleanIdentifier,
      );
      const temporaryPassword = generateTemporaryPassword();
      const hashed = hashPassword(temporaryPassword);
      const cleanAssigned =
        cleanRole === "guru"
          ? normalizeServerClassList(assignedClasses)
              .map((c) => managedMap.get(c.toLowerCase()))
              .filter((c): c is string => Boolean(c))
          : null;
      const cleanAdditionalSubjects =
        cleanRole === "guru"
          ? normalizeServerAdditionalSubjects(additionalSubjects, cleanDept)
          : null;
      await pool.execute(
        `INSERT INTO users (id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, active, must_change_password)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
        [
          cleanId,
          cleanName,
          cleanUsername,
          cleanEmail,
          hashed,
          cleanRole,
          cleanIdentifier,
          cleanDept,
          cleanAssigned !== null ? JSON.stringify(cleanAssigned) : null,
          cleanAdditionalSubjects !== null
            ? JSON.stringify(cleanAdditionalSubjects)
            : null,
        ],
      );
      invalidateUsersCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "USER_CREATED",
        `Menambahkan ${cleanRole}: ${cleanName} (${cleanEmail})`,
      );
      res.json({ ok: true, id: cleanId, temporaryPassword });
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        res.status(409).json({
          ok: false,
          error: "Email atau ID pengguna sudah terdaftar.",
        });
        return;
      }
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error ? err.message : "Gagal menambahkan pengguna.",
      });
    }
  },
);

app.post(
  "/api/users/batch",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { users, summaryText } = req.body as {
        users: Array<{
          id: string;
          name: string;
          email: string;
          role: UserRole;
          identifier: string;
          departmentOrClass: string;
          assignedClasses?: string[];
          additionalSubjects?: string[];
        }>;
        summaryText?: string;
      };

      if (!Array.isArray(users) || users.length === 0) {
        res.status(400).json({ ok: false, error: "Daftar pengguna kosong." });
        return;
      }

      const pool = getPool();
      const globalConfig = await getGlobalConfigCached();
      const managedMap = new Map<string, string>(
        globalConfig.managedClasses.map((c) => [c.toLowerCase(), c]),
      );
      const conn = await pool.getConnection();
      let insertedCount = 0;
      const createdCredentials: Array<{
        id: string;
        name: string;
        email: string;
        role: string;
        identifier: string;
        temporaryPassword: string;
      }> = [];
      try {
        await conn.beginTransaction();
        for (const u of users) {
          const cleanEmail = String(u.email ?? "")
            .trim()
            .toLowerCase()
            .slice(0, 190);
          const cleanName = String(u.name ?? "")
            .trim()
            .slice(0, 150);
          const cleanIdentifier = String(u.identifier ?? "")
            .trim()
            .slice(0, 80);
          const cleanDept = String(u.departmentOrClass ?? "")
            .trim()
            .slice(0, 120);
          if (!cleanName || !cleanEmail || !cleanEmail.includes("@")) continue;
          if (!cleanIdentifier || !cleanDept) continue;
          const cleanRole: UserRole =
            u.role === "admin" || u.role === "guru" || u.role === "siswa"
              ? u.role
              : "siswa";
          const cleanUsername = deriveUsername(
            undefined,
            cleanEmail,
            cleanIdentifier,
          );
          const cleanId = (
            typeof u.id === "string" && u.id.trim()
              ? u.id.trim()
              : `usr-${cleanRole}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
          ).slice(0, 64);
          const temporaryPassword = generateTemporaryPassword();
          const hashed = hashPassword(temporaryPassword);
          const cleanAssigned =
            cleanRole === "guru"
              ? normalizeServerClassList(u.assignedClasses)
                  .map((c) => managedMap.get(c.toLowerCase()))
                  .filter((c): c is string => Boolean(c))
              : null;
          const cleanAdditional =
            cleanRole === "guru"
              ? normalizeServerAdditionalSubjects(
                  u.additionalSubjects,
                  cleanDept,
                )
              : null;
          const [result] = await conn.execute(
            `INSERT IGNORE INTO users (id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, active, must_change_password)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
            [
              cleanId,
              cleanName,
              cleanUsername,
              cleanEmail,
              hashed,
              cleanRole,
              cleanIdentifier,
              cleanDept,
              cleanAssigned !== null ? JSON.stringify(cleanAssigned) : null,
              cleanAdditional !== null ? JSON.stringify(cleanAdditional) : null,
            ],
          );
          const affected =
            result &&
            typeof result === "object" &&
            "affectedRows" in result
              ? Number((result as { affectedRows: number }).affectedRows || 0)
              : 0;
          if (affected > 0) {
            insertedCount += affected;
            createdCredentials.push({
              id: cleanId,
              name: cleanName,
              email: cleanEmail,
              role: cleanRole,
              identifier: cleanIdentifier,
              temporaryPassword,
            });
          }
        }
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }

      invalidateUsersCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "USERS_IMPORTED",
        `Import massal ${summaryText || `${insertedCount} pengguna`}`,
      );
      res.json({ ok: true, insertedCount, createdCredentials });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.patch(
  "/api/users/:id/assigned-classes",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { assignedClasses } = req.body as { assignedClasses?: unknown };
      if (!Array.isArray(assignedClasses)) {
        res.status(400).json({
          ok: false,
          error: "Daftar kelas penugasan harus berupa array.",
        });
        return;
      }

      const pool = getPool();
      const [[userRows], globalConfig] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT id, name, role FROM users WHERE id = ? LIMIT 1`,
          [id],
        ),
        getGlobalConfigCached(),
      ]);
      const targetRow = userRows[0];
      if (!targetRow) {
        res
          .status(404)
          .json({ ok: false, error: "Akun guru tidak ditemukan." });
        return;
      }
      if (targetRow.role !== "guru") {
        res.status(400).json({
          ok: false,
          error: "Penugasan kelas hanya berlaku untuk akun Guru.",
        });
        return;
      }

      const requested = normalizeServerClassList(assignedClasses);
      const managedLookup = new Map<string, string>(
        globalConfig.managedClasses.map((c) => [c.toLowerCase(), c]),
      );
      const canonical: string[] = [];
      const unknown: string[] = [];
      for (const cls of requested) {
        const match = managedLookup.get(cls.toLowerCase());
        if (!match) unknown.push(cls);
        else if (!canonical.includes(match)) canonical.push(match);
      }

      if (unknown.length > 0) {
        res.status(400).json({
          ok: false,
          error: `Kelas berikut belum terdaftar dalam daftar kelas resmi Admin: ${unknown.join(", ")}.`,
        });
        return;
      }

      await pool.execute(
        `UPDATE users SET assigned_classes_json = ? WHERE id = ?`,
        [JSON.stringify(canonical), id],
      );
      invalidateUsersCache();

      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "TEACHER_CLASSES_ASSIGNED",
        `Menetapkan ${canonical.length} kelas (${canonical.join(", ") || "Kosong"}) untuk ${String(targetRow.name)}`,
      );

      res.json({ ok: true, assignedClasses: canonical });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan penugasan kelas.",
      });
    }
  },
);

app.patch(
  "/api/users/:id/toggle",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { active, targetLabel } = req.body;
      if (id === req.auth!.userId && !active) {
        res.status(400).json({
          ok: false,
          error: "Administrator tidak dapat menonaktifkan akun sendiri.",
        });
        return;
      }
      const pool = getPool();
      await pool.execute(`UPDATE users SET active = ? WHERE id = ?`, [
        active ? 1 : 0,
        id,
      ]);
      invalidateUsersCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        active ? "USER_ACTIVATED" : "USER_SUSPENDED",
        String(targetLabel || id).slice(0, 400),
        active ? "info" : "warning",
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.delete(
  "/api/users/:id",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      if (id === req.auth!.userId) {
        res.status(400).json({
          ok: false,
          error: "Admin tidak dapat menghapus akun sendiri.",
        });
        return;
      }
      const pool = getPool();
      const [[userRows], [examCountRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT id, name, role, email FROM users WHERE id = ? LIMIT 1`,
          [id],
        ),
        pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM exams WHERE created_by = ?`,
          [id],
        ),
      ]);
      const targetUser = userRows[0];
      if (!targetUser) {
        res.status(404).json({ ok: false, error: "Pengguna tidak ditemukan." });
        return;
      }
      const ownedExamCount = Number(examCountRows[0]?.cnt ?? 0);
      if (ownedExamCount > 0) {
        res.status(409).json({
          ok: false,
          error: `Akun "${String(targetUser.name)}" tidak dapat dihapus karena masih memiliki ${ownedExamCount} paket ujian. Nonaktifkan akun sebagai gantinya.`,
        });
        return;
      }

      await pool.execute(`DELETE FROM users WHERE id = ?`, [id]);
      invalidateUsersCache();
      invalidateTrafficCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "USER_DELETED",
        `Menghapus akun ${String(targetUser.role)}: ${String(targetUser.name)} (${String(targetUser.email)})`,
        "warning",
      );
      res.json({ ok: true });
    } catch (err) {
      if (isMysqlFkReferencedError(err)) {
        res.status(409).json({
          ok: false,
          error:
            "Akun tidak dapat dihapus karena masih terhubung dengan data ujian. Nonaktifkan akun sebagai gantinya.",
        });
        return;
      }
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal menghapus pengguna.",
      });
    }
  },
);

app.patch(
  "/api/config/global",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const {
        enforceFullscreenDefault,
        defaultMaxViolations,
        strictContextMenuBlock,
        maintenanceMode,
        maxConcurrentExamSessions,
        apiWriteRateLimitPer10s,
        loginRateLimitPerMin,
        disableCameraSnapshotUpload,
        progressSaveIntervalSeconds,
        shedNonEssentialReads,
        managedClasses,
      } = req.body;

      const currentConfig = await getGlobalConfigCached();
      let nextManagedClasses = currentConfig.managedClasses;
      if (managedClasses !== undefined) {
        if (!Array.isArray(managedClasses)) {
          res
            .status(400)
            .json({ ok: false, error: "Daftar kelas harus berupa array." });
          return;
        }
        const cleanedClasses = normalizeServerClassList(managedClasses);
        if (cleanedClasses.length === 0) {
          res.status(400).json({
            ok: false,
            error: "Minimal 1 kelas harus tersedia dalam pengaturan Admin.",
          });
          return;
        }
        nextManagedClasses = cleanedClasses;
      }

      const safeMaxConcurrent = Math.max(
        50,
        Math.min(2000, Number(maxConcurrentExamSessions ?? 500)),
      );
      const safeApiRate = Math.max(
        20,
        Math.min(1000, Number(apiWriteRateLimitPer10s ?? 120)),
      );
      const safeLoginRate = Math.max(
        10,
        Math.min(300, Number(loginRateLimitPerMin ?? 30)),
      );
      const safeSaveInterval = Math.max(
        10,
        Math.min(120, Number(progressSaveIntervalSeconds ?? 25)),
      );

      const pool = getPool();
      await pool.execute(
        `UPDATE global_security_config
       SET enforce_fullscreen_default = ?,
           default_max_violations = ?,
           strict_context_menu_block = ?,
           maintenance_mode = ?,
           max_concurrent_exam_sessions = ?,
           api_write_rate_limit_per_10s = ?,
           login_rate_limit_per_min = ?,
           disable_camera_snapshot_upload = ?,
           progress_save_interval_seconds = ?,
           shed_non_essential_reads = ?,
           managed_classes_json = ?
       WHERE id = 1`,
        [
          enforceFullscreenDefault ? 1 : 0,
          defaultMaxViolations,
          strictContextMenuBlock ? 1 : 0,
          maintenanceMode ? 1 : 0,
          safeMaxConcurrent,
          safeApiRate,
          safeLoginRate,
          disableCameraSnapshotUpload ? 1 : 0,
          safeSaveInterval,
          shedNonEssentialReads ? 1 : 0,
          JSON.stringify(nextManagedClasses),
        ],
      );
      liveTrafficLimits.loginPerMin = safeLoginRate;
      liveTrafficLimits.apiWritePer10s = safeApiRate;
      invalidateConfigCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "GLOBAL_SECURITY_UPDATED",
        "Memperbarui kebijakan keamanan & pengaturan kelas platform",
      );
      res.json({ ok: true, managedClasses: nextManagedClasses });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// Admin-only real-time server traffic & load telemetry (with 4s count micro-cache & parallel query)
app.get(
  "/api/admin/traffic",
  requireAuth,
  requireRole("admin"),
  async (_req: Request, res: Response) => {
    try {
      const pool = getPool();
      const globalConfig = await getGlobalConfigCached();

      let counts =
        cachedTrafficCounts && Date.now() < cachedTrafficCounts.expiresAt
          ? cachedTrafficCounts.data
          : null;

      if (!counts) {
        const [[sessionCountRows], [attemptCounts]] = await Promise.all([
          pool.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS cnt FROM user_sessions WHERE status = 'online'`,
          ),
          pool.query<RowDataPacket[]>(
            `SELECT
             SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress_cnt,
             SUM(CASE WHEN status = 'locked' THEN 1 ELSE 0 END) AS locked_cnt
           FROM exam_attempts`,
          ),
        ]);

        counts = {
          onlineUsers: Number(sessionCountRows[0]?.cnt ?? 0),
          inProgressExams: Number(attemptCounts[0]?.in_progress_cnt ?? 0),
          lockedExams: Number(attemptCounts[0]?.locked_cnt ?? 0),
        };
        cachedTrafficCounts = {
          data: counts,
          expiresAt: Date.now() + TRAFFIC_CACHE_TTL_MS,
        };
      }

      const mysqlPoolLimit = Math.max(
        10,
        Math.min(100, Number(process.env.MYSQL_POOL_LIMIT || 40)),
      );

      const telemetry = getTrafficSnapshot({
        onlineUsers: counts.onlineUsers,
        inProgressExams: counts.inProgressExams,
        lockedExams: counts.lockedExams,
        mysqlPoolLimit,
        examCacheActive: Boolean(
          cachedExams && Date.now() < cachedExams.expiresAt,
        ),
        maxConcurrentExamSessions: globalConfig.maxConcurrentExamSessions,
      });

      res.json({ ok: true, telemetry, globalConfig });
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : "Telemetry unavailable",
      });
    }
  },
);

// --- Teacher & Admin Exam Management (Ownership & Assigned Class Enforcement) ---

function extractExamTargetClassesFromRow(row: RowDataPacket): string[] {
  const fromJson = parseJsonStringArray(row.target_classes_json);
  if (fromJson && fromJson.length > 0) return fromJson;
  if (row.target_class) {
    return normalizeServerClassList(String(row.target_class).split(","));
  }
  return [];
}

async function getUserClassAccess(
  userId: string,
  role: UserRole,
): Promise<{
  managedClasses: string[];
  assignedClasses: string[];
  allowedClasses: string[];
}> {
  const globalConfig = await getGlobalConfigCached();
  const managedClasses = globalConfig.managedClasses;
  if (role === "admin") {
    return {
      managedClasses,
      assignedClasses: managedClasses,
      allowedClasses: managedClasses,
    };
  }
  if (role !== "guru") {
    return { managedClasses, assignedClasses: [], allowedClasses: [] };
  }

  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT assigned_classes_json FROM users WHERE id = ? LIMIT 1`,
    [userId],
  );
  const assignedClasses = rows[0]
    ? (parseJsonStringArray(rows[0].assigned_classes_json) ?? [])
    : [];
  const managedLookup = new Map<string, string>(
    managedClasses.map((c) => [c.toLowerCase(), c]),
  );
  const allowedClasses: string[] = [];
  for (const cls of assignedClasses) {
    const match = managedLookup.get(cls.toLowerCase());
    if (match && !allowedClasses.includes(match)) {
      allowedClasses.push(match);
    }
  }
  return { managedClasses, assignedClasses, allowedClasses };
}

function validateTargetClassesAgainstAllowed(
  requestedRaw: unknown,
  allowedClasses: string[],
  role: UserRole,
):
  | { ok: true; classes: string[] }
  | { ok: false; status: number; error: string } {
  if (role === "guru" && allowedClasses.length === 0) {
    return {
      ok: false,
      status: 403,
      error:
        "Anda belum memiliki penugasan kelas dari Admin. Hubungi Administrator untuk mengatur hak akses kelas.",
    };
  }
  const requested = normalizeServerClassList(requestedRaw);
  if (requested.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Pilih minimal 1 kelas peserta ujian.",
    };
  }
  const allowedLookup = new Map<string, string>(
    allowedClasses.map((c) => [c.toLowerCase(), c]),
  );
  const canonical: string[] = [];
  const unauthorized: string[] = [];
  for (const cls of requested) {
    const match = allowedLookup.get(cls.toLowerCase());
    if (!match) unauthorized.push(cls);
    else if (!canonical.includes(match)) canonical.push(match);
  }
  if (unauthorized.length > 0) {
    return {
      ok: false,
      status: role === "guru" ? 403 : 400,
      error: `Kelas berikut tidak sesuai dengan pengaturan atau penugasan Admin: ${unauthorized.join(", ")}.`,
    };
  }
  return { ok: true, classes: canonical };
}

async function verifyExamAccess(
  examId: string,
  auth: { userId: string; role: UserRole },
  opts?: { requireTargetClassesMatch?: boolean },
): Promise<
  | {
      ok: true;
      examRow: RowDataPacket;
      existingClasses: string[];
      allowedClasses: string[];
      attemptCount: number;
      lifecycle: ServerExamLifecycleStatus;
    }
  | { ok: false; status: number; error: string }
> {
  const pool = getPool();
  const [[rows], [attRows]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT id, title, subject, created_by, target_class, target_classes_json, scheduled_date, scheduled_start_time,
              token, duration_minutes, passing_score, status, require_fullscreen, block_shortcuts,
              max_violations, shuffle_questions, show_result_to_student
       FROM exams WHERE id = ? LIMIT 1`,
      [examId],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM exam_attempts WHERE exam_id = ?`,
      [examId],
    ),
  ]);
  const examRow = rows[0];
  if (!examRow) {
    return { ok: false, status: 404, error: "Paket ujian tidak ditemukan." };
  }
  const existingClasses = extractExamTargetClassesFromRow(examRow);
  const attemptCount = Number(attRows[0]?.cnt ?? 0);
  const lifecycle = getServerExamLifecycleStatus(
    String(examRow.status),
    examRow.scheduled_date ? String(examRow.scheduled_date) : null,
    examRow.scheduled_start_time ? String(examRow.scheduled_start_time) : null,
  );
  const { allowedClasses } = await getUserClassAccess(auth.userId, auth.role);

  if (auth.role === "admin") {
    return {
      ok: true,
      examRow,
      existingClasses,
      allowedClasses,
      attemptCount,
      lifecycle,
    };
  }
  if (auth.role !== "guru" || String(examRow.created_by) !== auth.userId) {
    return {
      ok: false,
      status: 403,
      error: "Anda hanya dapat mengelola paket ujian milik sendiri.",
    };
  }
  if (allowedClasses.length === 0) {
    return {
      ok: false,
      status: 403,
      error:
        "Anda belum memiliki penugasan kelas dari Admin. Hubungi Administrator.",
    };
  }
  if (opts?.requireTargetClassesMatch !== false) {
    const allowedSet = new Set(allowedClasses.map((c) => c.toLowerCase()));
    if (
      existingClasses.length === 0 ||
      existingClasses.some((cls) => !allowedSet.has(cls.toLowerCase()))
    ) {
      return {
        ok: false,
        status: 403,
        error:
          "Paket ujian ini memiliki kelas di luar penugasan Admin Anda saat ini.",
      };
    }
  }
  return {
    ok: true,
    examRow,
    existingClasses,
    allowedClasses,
    attemptCount,
    lifecycle,
  };
}

async function getAuthenticatedUserIdentity(userId: string): Promise<{
  id: string;
  name: string;
  role: UserRole;
  departmentOrClass: string;
  additionalSubjects: string[];
} | null> {
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, name, role, department_or_class, additional_subjects_json, active FROM users WHERE id = ? LIMIT 1`,
    [userId],
  );
  const row = rows[0];
  if (!row || !row.active) return null;
  const dept = String(row.department_or_class);
  return {
    id: String(row.id),
    name: String(row.name),
    role: row.role as UserRole,
    departmentOrClass: dept,
    additionalSubjects: normalizeServerAdditionalSubjects(
      parseJsonStringArray(row.additional_subjects_json) ?? [],
      dept,
    ),
  };
}

async function resolveAuditActor(auth: {
  userId: string;
  role: UserRole;
}): Promise<{
  id: string;
  name: string;
  role: UserRole;
}> {
  const identity = await getAuthenticatedUserIdentity(auth.userId);
  if (identity) {
    return { id: identity.id, name: identity.name, role: identity.role };
  }
  return {
    id: auth.userId,
    name:
      auth.role === "admin"
        ? "Administrator"
        : auth.role === "guru"
          ? "Guru"
          : "Siswa",
    role: auth.role,
  };
}

// Session-scoped "Ujian Saya" endpoint: strictly filters by req.auth.userId (ignores any client identity params)
app.get(
  "/api/exams/mine",
  requireAuth,
  requireRole("guru", "admin"),
  async (req: Request, res: Response) => {
    try {
      const authUserId = req.auth!.userId;
      const pool = getPool();
      const [[examRows], [qAggRows], [attAggRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time,
                token, duration_minutes, passing_score, status, created_by, teacher_name,
                require_fullscreen, block_shortcuts, max_violations, shuffle_questions, show_result_to_student, created_at
         FROM exams
         WHERE created_by = ?
         ORDER BY created_at DESC`,
          [authUserId],
        ),
        pool.query<RowDataPacket[]>(
          `SELECT q.exam_id, COUNT(*) AS question_count, COALESCE(SUM(q.points), 0) AS total_points
         FROM questions q
         JOIN exams e ON e.id = q.exam_id
         WHERE e.created_by = ?
         GROUP BY q.exam_id`,
          [authUserId],
        ),
        pool.query<RowDataPacket[]>(
          `SELECT a.exam_id, COUNT(*) AS attempt_count
         FROM exam_attempts a
         JOIN exams e ON e.id = a.exam_id
         WHERE e.created_by = ?
         GROUP BY a.exam_id`,
          [authUserId],
        ),
      ]);

      const qAggMap = new Map<string, { count: number; totalPoints: number }>();
      for (const r of qAggRows) {
        qAggMap.set(String(r.exam_id), {
          count: Number(r.question_count ?? 0),
          totalPoints: Number(r.total_points ?? 0),
        });
      }
      const attAggMap = new Map<string, number>();
      for (const r of attAggRows) {
        attAggMap.set(String(r.exam_id), Number(r.attempt_count ?? 0));
      }

      const exams: ServerExam[] = examRows.map((e) => {
        const targetClasses = extractExamTargetClassesFromRow(e);
        const qAgg = qAggMap.get(String(e.id));
        return {
          id: String(e.id),
          title: String(e.title),
          subject: String(e.subject),
          targetClasses,
          scheduledDate: e.scheduled_date
            ? String(e.scheduled_date)
            : undefined,
          scheduledStartTime: e.scheduled_start_time
            ? String(e.scheduled_start_time)
            : undefined,
          token: String(e.token),
          durationMinutes: Number(e.duration_minutes),
          passingScore: Number(e.passing_score),
          status: e.status as "draft" | "published" | "closed",
          createdBy: String(e.created_by),
          teacherName: String(e.teacher_name),
          questions: [],
          questionCount: qAgg?.count ?? 0,
          totalPoints: qAgg?.totalPoints ?? 0,
          attemptCount: attAggMap.get(String(e.id)) ?? 0,
          security: {
            requireFullscreen: Boolean(e.require_fullscreen),
            blockShortcuts: Boolean(e.block_shortcuts),
            maxViolations: Number(e.max_violations),
            shuffleQuestions: Boolean(e.shuffle_questions),
            showResultToStudent: Boolean(e.show_result_to_student),
          },
          createdAt: toIso(e.created_at),
        };
      });

      res.json({ ok: true, ownerId: authUserId, exams });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal memuat daftar ujian milik Anda.",
      });
    }
  },
);

app.post(
  "/api/exams",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { exam } = req.body;
      if (!exam || !String(exam.title ?? "").trim()) {
        res
          .status(400)
          .json({ ok: false, error: "Judul paket ujian wajib diisi." });
        return;
      }

      const actorIdentity = await getAuthenticatedUserIdentity(
        req.auth!.userId,
      );
      if (!actorIdentity) {
        res.status(403).json({
          ok: false,
          error: "Sesi pengguna tidak aktif atau tidak ditemukan.",
        });
        return;
      }

      const { allowedClasses } = await getUserClassAccess(
        req.auth!.userId,
        req.auth!.role,
      );
      const requestedClasses = Array.isArray(exam.targetClasses)
        ? exam.targetClasses
        : exam.targetClass
          ? String(exam.targetClass).split(",")
          : [];
      const validation = validateTargetClassesAgainstAllowed(
        requestedClasses,
        allowedClasses,
        req.auth!.role,
      );
      if ("error" in validation) {
        res
          .status(validation.status)
          .json({ ok: false, error: validation.error });
        return;
      }
      const targetClasses = validation.classes;

      const cleanTitle = String(exam.title).trim().slice(0, 255);
      const cleanSubject =
        normalizeServerSubjectName(exam.subject) ||
        actorIdentity.departmentOrClass ||
        "Umum";
      const cleanToken =
        String(exam.token ?? "")
          .trim()
          .toUpperCase()
          .slice(0, 16) || Math.random().toString(36).slice(2, 8).toUpperCase();
      const cleanDuration = Math.max(
        5,
        Math.min(360, Number(exam.durationMinutes) || 30),
      );
      const cleanPassing = Math.max(
        0,
        Math.min(100, Number(exam.passingScore) || 75),
      );
      const cleanStatus: "draft" | "published" | "closed" =
        exam.status === "published" || exam.status === "closed"
          ? exam.status
          : "draft";

      const pool = getPool();
      await pool.execute(
        `INSERT INTO exams (
        id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time, token, duration_minutes, passing_score, status,
        created_by, teacher_name, require_fullscreen, block_shortcuts, max_violations,
        shuffle_questions, show_result_to_student
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          exam.id,
          cleanTitle,
          cleanSubject,
          targetClasses.join(", "),
          JSON.stringify(targetClasses),
          exam.scheduledDate ?? null,
          exam.scheduledStartTime ?? null,
          cleanToken,
          cleanDuration,
          cleanPassing,
          cleanStatus,
          actorIdentity.id,
          actorIdentity.name,
          exam.security?.requireFullscreen ? 1 : 0,
          exam.security?.blockShortcuts ? 1 : 0,
          Math.max(1, Math.min(20, Number(exam.security?.maxViolations ?? 3))),
          exam.security?.shuffleQuestions ? 1 : 0,
          exam.security?.showResultToStudent ? 1 : 0,
        ],
      );
      invalidateExamCache();
      await appendAuditLog(
        {
          id: actorIdentity.id,
          name: actorIdentity.name,
          role: actorIdentity.role,
        },
        "EXAM_CREATED",
        `Membuat paket ujian "${cleanTitle}" (${cleanToken})`,
      );
      res.json({
        ok: true,
        targetClasses,
        createdBy: actorIdentity.id,
        teacherName: actorIdentity.name,
      });
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        res.status(409).json({
          ok: false,
          error: "Token atau ID ujian sudah digunakan oleh paket ujian lain.",
        });
        return;
      }
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.patch(
  "/api/exams/:id",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const access = await verifyExamAccess(id, req.auth!, {
        requireTargetClassesMatch: false,
      });
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }

      const { exam } = req.body;
      const existing = access.examRow;
      const existingSubject = String(existing.subject);
      const existingDate = existing.scheduled_date
        ? String(existing.scheduled_date)
        : null;
      const existingTime = existing.scheduled_start_time
        ? String(existing.scheduled_start_time)
        : null;
      const existingDuration = Number(existing.duration_minutes);
      const existingPassing = Number(existing.passing_score);
      const existingSec = {
        requireFullscreen: Boolean(existing.require_fullscreen),
        blockShortcuts: Boolean(existing.block_shortcuts),
        maxViolations: Number(existing.max_violations),
        shuffleQuestions: Boolean(existing.shuffle_questions),
        showResultToStudent: Boolean(existing.show_result_to_student),
      };

      const requestedClasses = Array.isArray(exam?.targetClasses)
        ? exam.targetClasses
        : exam?.targetClass
          ? String(exam.targetClass).split(",")
          : access.existingClasses;

      let targetClasses = normalizeServerClassList(requestedClasses);
      if (
        req.auth!.role === "guru" ||
        exam?.targetClasses !== undefined ||
        exam?.targetClass !== undefined
      ) {
        const validation = validateTargetClassesAgainstAllowed(
          requestedClasses,
          access.allowedClasses,
          req.auth!.role,
        );
        if ("error" in validation) {
          res
            .status(validation.status)
            .json({ ok: false, error: validation.error });
          return;
        }
        targetClasses = validation.classes;
      }

      const nextTitle =
        String(exam?.title ?? existing.title)
          .trim()
          .slice(0, 255) || String(existing.title);
      const nextSubject =
        normalizeServerSubjectName(exam?.subject ?? existingSubject) ||
        existingSubject;
      const nextDate =
        exam?.scheduledDate !== undefined
          ? exam.scheduledDate || null
          : existingDate;
      const nextTime =
        exam?.scheduledStartTime !== undefined
          ? exam.scheduledStartTime || null
          : existingTime;
      const nextToken =
        String(exam?.token ?? existing.token)
          .trim()
          .toUpperCase()
          .slice(0, 16) || String(existing.token);
      const nextDuration = Math.max(
        5,
        Math.min(360, Number(exam?.durationMinutes ?? existingDuration)),
      );
      const nextPassing = Math.max(
        0,
        Math.min(100, Number(exam?.passingScore ?? existingPassing)),
      );
      const nextStatus: "draft" | "published" | "closed" =
        exam?.status === "draft" ||
        exam?.status === "published" ||
        exam?.status === "closed"
          ? exam.status
          : (existing.status as "draft" | "published" | "closed");
      const nextSec = {
        requireFullscreen:
          exam?.security?.requireFullscreen !== undefined
            ? Boolean(exam.security.requireFullscreen)
            : existingSec.requireFullscreen,
        blockShortcuts:
          exam?.security?.blockShortcuts !== undefined
            ? Boolean(exam.security.blockShortcuts)
            : existingSec.blockShortcuts,
        maxViolations: Math.max(
          1,
          Math.min(
            20,
            Number(exam?.security?.maxViolations ?? existingSec.maxViolations),
          ),
        ),
        shuffleQuestions:
          exam?.security?.shuffleQuestions !== undefined
            ? Boolean(exam.security.shuffleQuestions)
            : existingSec.shuffleQuestions,
        showResultToStudent:
          exam?.security?.showResultToStudent !== undefined
            ? Boolean(exam.security.showResultToStudent)
            : existingSec.showResultToStudent,
      };

      if (req.auth!.role === "guru") {
        if (access.lifecycle === "completed") {
          res.status(409).json({
            ok: false,
            error:
              "Paket ujian berstatus Selesai bersifat arsip dan tidak dapat diedit lagi.",
          });
          return;
        }

        const classesChanged =
          targetClasses.length !== access.existingClasses.length ||
          targetClasses.some((c, idx) => c !== access.existingClasses[idx]);
        const secChanged =
          nextSec.requireFullscreen !== existingSec.requireFullscreen ||
          nextSec.blockShortcuts !== existingSec.blockShortcuts ||
          nextSec.maxViolations !== existingSec.maxViolations ||
          nextSec.shuffleQuestions !== existingSec.shuffleQuestions ||
          nextSec.showResultToStudent !== existingSec.showResultToStudent;
        const structureChanged =
          nextSubject !== existingSubject ||
          classesChanged ||
          nextDate !== existingDate ||
          nextTime !== existingTime ||
          nextDuration !== existingDuration ||
          nextPassing !== existingPassing ||
          secChanged;

        if (access.lifecycle === "ongoing") {
          if (nextStatus === "draft" && access.attemptCount > 0) {
            res.status(409).json({
              ok: false,
              error: `Ujian sudah diikuti oleh ${access.attemptCount} peserta sehingga tidak dapat dikembalikan ke Draft.`,
            });
            return;
          }
          if (structureChanged) {
            res.status(409).json({
              ok: false,
              error:
                "Saat ujian berstatus Berlangsung, kelas, mata pelajaran, jadwal, durasi, KKM, dan aturan keamanan tidak dapat diubah.",
            });
            return;
          }
        } else if (access.attemptCount > 0) {
          if (nextStatus === "draft") {
            res.status(409).json({
              ok: false,
              error: `Ujian sudah memiliki ${access.attemptCount} peserta sehingga tidak dapat dikembalikan ke Draft.`,
            });
            return;
          }
          if (structureChanged) {
            res.status(409).json({
              ok: false,
              error: `Ujian sudah memiliki ${access.attemptCount} peserta sehingga struktur paket tidak dapat diubah.`,
            });
            return;
          }
        }

        // Require at least 1 active/total question before publishing
        if (existing.status !== "published" && nextStatus === "published") {
          const pool = getPool();
          const [qCntRows] = await pool.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS cnt FROM questions WHERE exam_id = ?`,
            [id],
          );
          if (Number(qCntRows[0]?.cnt ?? 0) === 0) {
            res.status(400).json({
              ok: false,
              error:
                "Tambahkan minimal 1 soal sebelum mempublikasikan paket ujian.",
            });
            return;
          }
        }
      }

      const pool = getPool();
      await pool.execute(
        `UPDATE exams
       SET title = ?, subject = ?, target_class = ?, target_classes_json = ?, scheduled_date = ?, scheduled_start_time = ?, token = ?, duration_minutes = ?,
           passing_score = ?, status = ?, require_fullscreen = ?, block_shortcuts = ?,
           max_violations = ?, shuffle_questions = ?, show_result_to_student = ?
       WHERE id = ?`,
        [
          nextTitle,
          nextSubject,
          targetClasses.join(", "),
          JSON.stringify(targetClasses),
          nextDate,
          nextTime,
          nextToken,
          nextDuration,
          nextPassing,
          nextStatus,
          nextSec.requireFullscreen ? 1 : 0,
          nextSec.blockShortcuts ? 1 : 0,
          nextSec.maxViolations,
          nextSec.shuffleQuestions ? 1 : 0,
          nextSec.showResultToStudent ? 1 : 0,
          id,
        ],
      );
      invalidateExamCache();
      res.json({ ok: true, targetClasses });
    } catch (err) {
      if (isMysqlDuplicateError(err)) {
        res.status(409).json({
          ok: false,
          error: "Token ujian sudah digunakan oleh paket ujian lain.",
        });
        return;
      }
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.delete(
  "/api/exams/:id",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const access = await verifyExamAccess(req.params.id, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }

      if (access.attemptCount > 0) {
        res.status(409).json({
          ok: false,
          error: `Paket ujian tidak dapat dihapus karena sudah digunakan oleh ${access.attemptCount} peserta.`,
        });
        return;
      }

      if (req.auth!.role === "guru" && access.lifecycle === "ongoing") {
        res.status(409).json({
          ok: false,
          error:
            "Ujian sedang berlangsung. Tutup ujian atau tarik ke Draft terlebih dahulu sebelum menghapus.",
        });
        return;
      }

      const pool = getPool();
      const [mediaRows] = await pool.query<RowDataPacket[]>(
        `SELECT image_url, option_images_json FROM questions WHERE exam_id = ?`,
        [req.params.id],
      );
      const [refRows] = await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT r.media_url
       FROM question_media_refs r
       JOIN questions q ON q.id = r.question_id
       WHERE q.exam_id = ?`,
        [req.params.id],
      );
      const candidateUrls: string[] = [];
      for (const r of refRows) {
        if (typeof r.media_url === "string") candidateUrls.push(r.media_url);
      }
      for (const row of mediaRows) {
        if (typeof row.image_url === "string")
          candidateUrls.push(row.image_url);
        const opts = parseOptionImagesJson(row.option_images_json);
        if (opts) {
          for (const u of opts) if (u) candidateUrls.push(u);
        }
      }

      await pool.execute(`DELETE FROM exams WHERE id = ?`, [req.params.id]);
      invalidateExamCache();
      await cleanupUnreferencedQuestionMedia(candidateUrls);

      const actorIdentity = await getAuthenticatedUserIdentity(
        req.auth!.userId,
      );
      if (actorIdentity) {
        await appendAuditLog(
          {
            id: actorIdentity.id,
            name: actorIdentity.name,
            role: actorIdentity.role,
          },
          "EXAM_DELETED",
          `Menghapus paket ujian "${String(access.examRow.title)}"`,
          "warning",
        );
      }

      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// Server-side Exam Duplication (preserves shared media via question_media_refs & enforces teacher assigned classes)
app.post(
  "/api/exams/:examId/duplicate",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { examId } = req.params;
      const {
        newExamId,
        token,
        targetClasses: requestedBodyClasses,
      } = req.body as {
        newExamId?: string;
        token?: string;
        targetClasses?: string[];
      };

      const actorIdentity = await getAuthenticatedUserIdentity(
        req.auth!.userId,
      );
      if (!actorIdentity) {
        res.status(403).json({
          ok: false,
          error: "Sesi pengguna tidak aktif atau tidak ditemukan.",
        });
        return;
      }

      const { allowedClasses } = await getUserClassAccess(
        req.auth!.userId,
        req.auth!.role,
      );
      if (req.auth!.role === "guru" && allowedClasses.length === 0) {
        res.status(403).json({
          ok: false,
          error:
            "Anda belum memiliki penugasan kelas dari Admin sehingga tidak dapat menyalin atau membuat paket ujian.",
        });
        return;
      }

      const pool = getPool();
      const [examRows] = await pool.query<RowDataPacket[]>(
        `SELECT * FROM exams WHERE id = ? LIMIT 1`,
        [examId],
      );
      const src = examRows[0];
      if (!src) {
        res
          .status(404)
          .json({ ok: false, error: "Paket ujian sumber tidak ditemukan." });
        return;
      }

      const srcTargetClasses = extractExamTargetClassesFromRow(src);
      let targetClasses: string[];
      if (requestedBodyClasses !== undefined) {
        const validation = validateTargetClassesAgainstAllowed(
          requestedBodyClasses,
          allowedClasses,
          req.auth!.role,
        );
        if ("error" in validation) {
          res
            .status(validation.status)
            .json({ ok: false, error: validation.error });
          return;
        }
        targetClasses = validation.classes;
      } else if (req.auth!.role === "guru") {
        const allowedLookup = new Map<string, string>(
          allowedClasses.map((c) => [c.toLowerCase(), c]),
        );
        const intersected = srcTargetClasses
          .map((c) => allowedLookup.get(c.toLowerCase()))
          .filter((c): c is string => Boolean(c));
        targetClasses =
          intersected.length > 0 ? intersected : [allowedClasses[0]];
      } else {
        targetClasses =
          srcTargetClasses.length > 0
            ? srcTargetClasses
            : allowedClasses.length > 0
              ? [allowedClasses[0]]
              : ["XII IPA 1"];
      }

      const [srcQuestions] = await pool.query<RowDataPacket[]>(
        `SELECT * FROM questions WHERE exam_id = ? ORDER BY sort_order ASC, id ASC`,
        [examId],
      );

      const dupId =
        typeof newExamId === "string" && newExamId.trim()
          ? newExamId.trim().slice(0, 64)
          : `exam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const dupToken =
        typeof token === "string" && token.trim()
          ? token.trim().toUpperCase().slice(0, 16)
          : Math.random().toString(36).slice(2, 8).toUpperCase();
      const ownerName = actorIdentity.name;

      const conn = await pool.getConnection();
      let totalPoints = 0;
      try {
        await conn.beginTransaction();
        await conn.execute(
          `INSERT INTO exams (
          id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time, token, duration_minutes, passing_score, status,
          created_by, teacher_name, require_fullscreen, block_shortcuts, max_violations,
          shuffle_questions, show_result_to_student
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
          [
            dupId,
            `${String(src.title)} (Salinan)`,
            String(src.subject),
            targetClasses.join(", "),
            JSON.stringify(targetClasses),
            src.scheduled_date ?? null,
            src.scheduled_start_time ?? null,
            dupToken,
            Number(src.duration_minutes),
            Number(src.passing_score),
            actorIdentity.id,
            ownerName,
            src.require_fullscreen ? 1 : 0,
            src.block_shortcuts ? 1 : 0,
            Number(src.max_violations),
            src.shuffle_questions ? 1 : 0,
            src.show_result_to_student ? 1 : 0,
          ],
        );

        for (let i = 0; i < srcQuestions.length; i++) {
          const q = srcQuestions[i];
          const newQId = `q-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
          totalPoints += Number(q.points ?? 0);
          const optJson =
            typeof q.options_json === "string"
              ? q.options_json
              : JSON.stringify(q.options_json ?? []);
          const optImgJson = q.option_images_json
            ? typeof q.option_images_json === "string"
              ? q.option_images_json
              : JSON.stringify(q.option_images_json)
            : null;
          await conn.execute(
            `INSERT INTO questions (id, exam_id, code, subject, class_level, topic, active, type, text, image_url, options_json, option_images_json, correct_answer, points, explanation, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newQId,
              dupId,
              q.code ?? null,
              q.subject ?? null,
              q.class_level ?? null,
              q.topic ?? null,
              q.active === undefined || q.active === null
                ? 1
                : q.active
                  ? 1
                  : 0,
              String(q.type),
              String(q.text),
              q.image_url ?? null,
              optJson,
              optImgJson,
              String(q.correct_answer ?? ""),
              Number(q.points ?? 20),
              q.explanation ?? null,
              i + 1,
            ],
          );
          await syncQuestionMediaRefs(
            conn,
            newQId,
            q.image_url ? String(q.image_url) : null,
            parseOptionImagesJson(q.option_images_json) ?? null,
          );
        }

        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }

      invalidateExamCache();
      await appendAuditLog(
        {
          id: actorIdentity.id,
          name: actorIdentity.name,
          role: actorIdentity.role,
        },
        "EXAM_DUPLICATED",
        `Menyalin paket ujian "${String(src.title)}" ke Draft (${srcQuestions.length} soal)`,
      );

      res.json({
        ok: true,
        exam: {
          id: dupId,
          title: `${String(src.title)} (Salinan)`,
          subject: String(src.subject),
          targetClasses,
          scheduledDate: src.scheduled_date
            ? String(src.scheduled_date)
            : undefined,
          scheduledStartTime: src.scheduled_start_time
            ? String(src.scheduled_start_time)
            : undefined,
          token: dupToken,
          durationMinutes: Number(src.duration_minutes),
          passingScore: Number(src.passing_score),
          status: "draft",
          createdBy: actorIdentity.id,
          teacherName: ownerName,
          questions: [],
          questionCount: srcQuestions.length,
          totalPoints,
          attemptCount: 0,
          security: {
            requireFullscreen: Boolean(src.require_fullscreen),
            blockShortcuts: Boolean(src.block_shortcuts),
            maxViolations: Number(src.max_violations),
            shuffleQuestions: Boolean(src.shuffle_questions),
            showResultToStudent: Boolean(src.show_result_to_student),
          },
          createdAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal menduplikasi paket ujian.",
      });
    }
  },
);

// Paginated, Filtered & Searched Bank Soal Listing (metadata-only projection, zero full text/options/images)
const VALID_QUESTION_TYPES = new Set<ServerQuestionType>([
  "multiple-choice",
  "complex-multiple-choice",
  "true-false",
  "essay",
]);

app.get(
  "/api/exams/:examId/questions",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId } = req.params;
      const pool = getPool();

      const [examCheck] = await pool.query<RowDataPacket[]>(
        `SELECT id FROM exams WHERE id = ? LIMIT 1`,
        [examId],
      );
      if (!examCheck[0]) {
        res
          .status(404)
          .json({ ok: false, error: "Paket ujian tidak ditemukan." });
        return;
      }

      const rawPage = Number.parseInt(String(req.query.page ?? "1"), 10);
      const rawPageSize = Number.parseInt(
        String(req.query.pageSize ?? "15"),
        10,
      );
      const requestedPage =
        Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
      const pageSize = Number.isFinite(rawPageSize)
        ? Math.max(1, Math.min(100, rawPageSize))
        : 15;

      const rawSearch = String(req.query.search ?? "")
        .trim()
        .slice(0, 120);
      const rawType = String(req.query.type ?? "all").trim();
      const rawStatus = String(req.query.status ?? "all").trim();

      const whereParts: string[] = ["q.exam_id = ?"];
      const whereParams: Array<string | number> = [examId];

      if (
        rawType !== "all" &&
        VALID_QUESTION_TYPES.has(rawType as ServerQuestionType)
      ) {
        whereParts.push("q.type = ?");
        whereParams.push(rawType);
      }

      if (rawStatus === "active") {
        whereParts.push("q.active = 1");
      } else if (rawStatus === "inactive") {
        whereParts.push("q.active = 0");
      }

      if (rawSearch) {
        const pattern = `%${escapeSqlLike(rawSearch)}%`;
        whereParts.push(
          `(q.code LIKE ? ESCAPE '\\\\'
          OR q.subject LIKE ? ESCAPE '\\\\'
          OR q.class_level LIKE ? ESCAPE '\\\\'
          OR q.topic LIKE ? ESCAPE '\\\\'
          OR q.text LIKE ? ESCAPE '\\\\')`,
        );
        whereParams.push(pattern, pattern, pattern, pattern, pattern);
      }

      const whereSql = whereParts.join(" AND ");

      const [[countRows], [statsRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS total FROM questions q WHERE ${whereSql}`,
          whereParams,
        ),
        pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS total_in_exam, COALESCE(SUM(points), 0) AS total_points_in_exam
         FROM questions WHERE exam_id = ?`,
          [examId],
        ),
      ]);

      const total = Number(countRows[0]?.total ?? 0);
      const totalInExam = Number(statsRows[0]?.total_in_exam ?? 0);
      const totalPointsInExam = Number(statsRows[0]?.total_points_in_exam ?? 0);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const offset = (page - 1) * pageSize;

      const [rows] =
        total > 0
          ? await pool.query<RowDataPacket[]>(
              `SELECT q.id, q.code, q.subject, q.class_level, q.topic, q.active, q.type, q.points,
                    LEFT(q.text, 140) AS text_preview,
                    CHAR_LENGTH(q.text) AS text_len,
                    (SELECT COUNT(*) FROM questions q2
                     WHERE q2.exam_id = q.exam_id
                       AND (q2.sort_order < q.sort_order OR (q2.sort_order = q.sort_order AND q2.id <= q.id))) AS row_num,
                    CASE
                      WHEN (q.image_url IS NOT NULL AND q.image_url <> '') THEN 1
                      WHEN EXISTS (SELECT 1 FROM question_media_refs r WHERE r.question_id = q.id) THEN 1
                      ELSE 0
                    END AS has_media
             FROM questions q
             WHERE ${whereSql}
             ORDER BY q.sort_order ASC, q.id ASC
             LIMIT ? OFFSET ?`,
              [...whereParams, pageSize, offset],
            )
          : [[] as RowDataPacket[]];

      const items = rows.map((r) => {
        const preview = String(r.text_preview ?? "");
        const textLen = Number(r.text_len ?? preview.length);
        return {
          id: String(r.id),
          rowNumber: Number(r.row_num ?? 0),
          code: r.code ? String(r.code) : undefined,
          subject: r.subject ? String(r.subject) : undefined,
          classLevel: r.class_level ? String(r.class_level) : undefined,
          topic: r.topic ? String(r.topic) : undefined,
          active:
            r.active === undefined || r.active === null
              ? true
              : Boolean(r.active),
          type: r.type as ServerQuestionType,
          textPreview: preview,
          isTextTruncated: textLen > 140,
          points: Number(r.points ?? 0),
          hasMedia: Boolean(r.has_media),
        };
      });

      res.json({
        ok: true,
        items,
        total,
        totalInExam,
        totalPointsInExam,
        page,
        pageSize,
        totalPages,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal memuat daftar soal.",
      });
    }
  },
);

// Lazy Full Exam Hydration Endpoint (only for Analytics, Copy Modal, or Text Export on-demand)
app.get(
  "/api/exams/:examId/questions/full",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId } = req.params;
      const pool = getPool();
      const [examRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, created_by FROM exams WHERE id = ? LIMIT 1`,
        [examId],
      );
      const examRow = examRows[0];
      if (!examRow) {
        res
          .status(404)
          .json({ ok: false, error: "Paket ujian tidak ditemukan." });
        return;
      }
      const canViewAnswerKey =
        req.auth!.role === "admin" ||
        String(examRow.created_by) === req.auth!.userId;
      const [questionRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, exam_id, code, subject, class_level, topic, active, type, text, image_url,
              options_json, option_images_json, correct_answer, points, explanation
       FROM questions WHERE exam_id = ? ORDER BY sort_order ASC, id ASC`,
        [examId],
      );
      const questions = questionRows.map((row) => {
        const mapped = mapQuestionRow(row);
        return canViewAnswerKey
          ? mapped
          : {
              ...mapped,
              correctAnswer: "",
              explanation: undefined,
            };
      });
      res.json({
        ok: true,
        canViewAnswerKey,
        questions,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal memuat soal ujian.",
      });
    }
  },
);

// Lazy Single Question Detail Endpoint (fetches 1 question + separated media metadata + enforces answer key visibility)
app.get(
  "/api/exams/:examId/questions/:questionId",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId, questionId } = req.params;
      const pool = getPool();

      const [[examRows], [questionRows], [mediaRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT id, created_by FROM exams WHERE id = ? LIMIT 1`,
          [examId],
        ),
        pool.query<RowDataPacket[]>(
          `SELECT id, exam_id, code, subject, class_level, topic, active, type, text, image_url,
                options_json, option_images_json, correct_answer, points, explanation
         FROM questions WHERE id = ? AND exam_id = ? LIMIT 1`,
          [questionId, examId],
        ),
        pool.query<RowDataPacket[]>(
          `SELECT r.slot, r.media_url, m.mime_type, m.size_bytes
         FROM question_media_refs r
         LEFT JOIN question_media m ON m.url = r.media_url
         WHERE r.question_id = ?`,
          [questionId],
        ),
      ]);

      const examRow = examRows[0];
      const qRow = questionRows[0];
      if (!examRow || !qRow) {
        res.status(404).json({ ok: false, error: "Soal tidak ditemukan." });
        return;
      }

      const mapped = mapQuestionRow(qRow);
      // Reconcile media from separated question_media_refs if present
      for (const m of mediaRows) {
        const slot = String(m.slot);
        const mediaUrl = String(m.media_url);
        if (slot === "question" && !mapped.imageUrl) {
          mapped.imageUrl = mediaUrl;
        } else if (slot.startsWith("opt_")) {
          const idx = Number.parseInt(slot.slice(4), 10);
          if (Number.isFinite(idx) && idx >= 0) {
            const arr = mapped.optionImages ? [...mapped.optionImages] : [];
            while (arr.length <= idx) arr.push(null);
            if (!arr[idx]) arr[idx] = mediaUrl;
            mapped.optionImages = arr;
          }
        }
      }

      const canViewAnswerKey =
        req.auth!.role === "admin" ||
        String(examRow.created_by) === req.auth!.userId;

      res.json({
        ok: true,
        canViewAnswerKey,
        question: canViewAnswerKey
          ? mapped
          : {
              ...mapped,
              correctAnswer: "",
              explanation: undefined,
            },
        media: mediaRows.map((m) => ({
          slot: String(m.slot),
          url: String(m.media_url),
          mimeType: m.mime_type ? String(m.mime_type) : undefined,
          sizeBytes:
            m.size_bytes !== null && m.size_bytes !== undefined
              ? Number(m.size_bytes)
              : undefined,
        })),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal memuat detail soal.",
      });
    }
  },
);

app.post(
  "/api/media/questions/upload",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { examId, slot, base64Data, previousUrl } = req.body as {
        examId?: string;
        slot?: string;
        base64Data?: string;
        previousUrl?: string;
      };
      if (!examId || !base64Data) {
        res.status(400).json({
          ok: false,
          error: "Parameter examId dan gambar wajib diisi.",
        });
        return;
      }
      const access = await verifyExamAccess(examId, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      const saved = saveStructuredQuestionImage({
        examId,
        slot: slot || "question",
        base64Data,
      });

      const pool = getPool();
      const mediaId = `qmed-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await pool.execute(
        `INSERT INTO question_media (id, exam_id, url, relative_path, mime_type, size_bytes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           relative_path = VALUES(relative_path),
           mime_type = VALUES(mime_type),
           size_bytes = VALUES(size_bytes)`,
        [
          mediaId,
          examId,
          saved.url,
          saved.relativePath,
          saved.mimeType,
          saved.sizeBytes,
          req.auth!.userId,
        ],
      );

      if (previousUrl && previousUrl !== saved.url) {
        await cleanupUnreferencedQuestionMedia([previousUrl]);
      }
      res.json({ ok: true, ...saved });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan gambar ke server.",
      });
    }
  },
);

app.delete(
  "/api/media/questions",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId, url } = req.body as { examId?: string; url?: string };
      if (req.auth!.role === "guru" && !examId) {
        res
          .status(403)
          .json({ ok: false, error: "Parameter examId wajib disertakan." });
        return;
      }
      if (examId) {
        const access = await verifyExamAccess(examId, req.auth!);
        if ("error" in access) {
          res.status(access.status).json({ ok: false, error: access.error });
          return;
        }
      }
      const deletedCount = await cleanupUnreferencedQuestionMedia([url]);
      res.json({
        ok: true,
        deleted: deletedCount > 0,
        stillInUse: deletedCount === 0,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal menghapus file.",
      });
    }
  },
);

app.post(
  "/api/exams/:examId/questions",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId } = req.params;
      const access = await verifyExamAccess(examId, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      if (
        req.auth!.role === "guru" &&
        (access.lifecycle === "completed" ||
          access.lifecycle === "ongoing" ||
          access.attemptCount > 0)
      ) {
        res.status(409).json({
          ok: false,
          error:
            "Soal tidak dapat ditambahkan karena ujian sedang berlangsung, sudah selesai, atau sudah memiliki peserta.",
        });
        return;
      }
      const { question } = req.body;
      const pool = getPool();
      const [maxRows] = await pool.query<RowDataPacket[]>(
        `SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM questions WHERE exam_id = ?`,
        [examId],
      );
      const nextSortOrder = Number(maxRows[0]?.max_order ?? 0) + 1;
      await pool.execute(
        `INSERT INTO questions (id, exam_id, code, subject, class_level, topic, active, type, text, image_url, options_json, option_images_json, correct_answer, points, explanation, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          question.id,
          examId,
          question.code ?? null,
          question.subject ?? null,
          question.classLevel ?? null,
          question.topic ?? null,
          question.active === false ? 0 : 1,
          question.type,
          question.text,
          question.imageUrl ?? null,
          JSON.stringify(question.options ?? []),
          Array.isArray(question.optionImages)
            ? JSON.stringify(question.optionImages)
            : null,
          question.correctAnswer ?? "",
          question.points,
          question.explanation ?? null,
          nextSortOrder,
        ],
      );
      await syncQuestionMediaRefs(
        pool,
        String(question.id),
        question.imageUrl,
        question.optionImages,
      );
      const [aggRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS total_in_exam, COALESCE(SUM(points), 0) AS total_points FROM questions WHERE exam_id = ?`,
        [examId],
      );
      invalidateExamCache();
      res.json({
        ok: true,
        totalInExam: Number(aggRows[0]?.total_in_exam ?? 0),
        totalPointsInExam: Number(aggRows[0]?.total_points ?? 0),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.post(
  "/api/exams/:examId/questions/batch",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId } = req.params;
      const access = await verifyExamAccess(examId, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      if (
        req.auth!.role === "guru" &&
        (access.lifecycle === "completed" ||
          access.lifecycle === "ongoing" ||
          access.attemptCount > 0)
      ) {
        res.status(409).json({
          ok: false,
          error:
            "Soal tidak dapat diimpor karena ujian sedang berlangsung, sudah selesai, atau sudah memiliki peserta.",
        });
        return;
      }
      const { questions, actor, sourceLabel } = req.body as {
        questions: ServerQuestion[];
        actor?: { id: string; name: string; role: UserRole };
        sourceLabel?: string;
      };

      const pool = getPool();
      const conn = await pool.getConnection();
      let totalInExam = 0;
      let totalPointsInExam = 0;
      try {
        await conn.beginTransaction();
        const [maxRows] = await conn.query<RowDataPacket[]>(
          `SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM questions WHERE exam_id = ?`,
          [examId],
        );
        const baseOrder = Number(maxRows[0]?.max_order ?? 0);
        for (let i = 0; i < questions.length; i++) {
          const q = questions[i];
          await conn.execute(
            `INSERT INTO questions (id, exam_id, code, subject, class_level, topic, active, type, text, image_url, options_json, option_images_json, correct_answer, points, explanation, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              q.id,
              examId,
              q.code ?? null,
              q.subject ?? null,
              q.classLevel ?? null,
              q.topic ?? null,
              q.active === false ? 0 : 1,
              q.type,
              q.text,
              q.imageUrl ?? null,
              JSON.stringify(q.options ?? []),
              Array.isArray(q.optionImages)
                ? JSON.stringify(q.optionImages)
                : null,
              q.correctAnswer ?? "",
              q.points,
              q.explanation ?? null,
              baseOrder + i + 1,
            ],
          );
          await syncQuestionMediaRefs(
            conn,
            String(q.id),
            q.imageUrl,
            q.optionImages,
          );
        }
        const [aggRows] = await conn.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS total_in_exam, COALESCE(SUM(points), 0) AS total_points FROM questions WHERE exam_id = ?`,
          [examId],
        );
        totalInExam = Number(aggRows[0]?.total_in_exam ?? 0);
        totalPointsInExam = Number(aggRows[0]?.total_points ?? 0);
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }

      invalidateExamCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "QUESTIONS_IMPORTED",
        `Mengimpor ${questions.length} soal ke ujian ${examId}${sourceLabel ? ` (${sourceLabel})` : ""}`,
      );

      res.json({ ok: true, totalInExam, totalPointsInExam });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// Server-side transactional copy of selected questions from another exam (preserves answer keys & media refs safely without exposing keys of unowned source exams to browser)
app.post(
  "/api/exams/:examId/questions/copy-from/:sourceExamId",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { examId, sourceExamId } = req.params;
      const access = await verifyExamAccess(examId, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      if (
        req.auth!.role === "guru" &&
        (access.lifecycle === "completed" ||
          access.lifecycle === "ongoing" ||
          access.attemptCount > 0)
      ) {
        res.status(409).json({
          ok: false,
          error:
            "Soal tidak dapat disalin ke paket ini karena ujian sedang berlangsung, sudah selesai, atau sudah memiliki peserta.",
        });
        return;
      }

      const { questionIds, sourceLabel, actor } = req.body as {
        questionIds?: string[];
        sourceLabel?: string;
        actor?: { id: string; name: string; role: UserRole };
      };
      const cleanIds = Array.from(
        new Set(
          (Array.isArray(questionIds) ? questionIds : [])
            .map((id) => String(id).trim())
            .filter(Boolean),
        ),
      );
      if (cleanIds.length === 0) {
        res.status(400).json({
          ok: false,
          error: "Pilih minimal 1 soal yang akan disalin.",
        });
        return;
      }

      const pool = getPool();
      const [[targetRows], [sourceRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT id, title FROM exams WHERE id = ? LIMIT 1`,
          [examId],
        ),
        pool.query<RowDataPacket[]>(
          `SELECT id, title, teacher_name FROM exams WHERE id = ? LIMIT 1`,
          [sourceExamId],
        ),
      ]);
      if (!targetRows[0]) {
        res
          .status(404)
          .json({ ok: false, error: "Paket ujian tujuan tidak ditemukan." });
        return;
      }
      if (!sourceRows[0]) {
        res
          .status(404)
          .json({ ok: false, error: "Paket ujian sumber tidak ditemukan." });
        return;
      }

      const placeholders = cleanIds.map(() => "?").join(", ");
      const conn = await pool.getConnection();
      let copiedCount = 0;
      let addedPoints = 0;
      let totalInExam = 0;
      let totalPointsInExam = 0;
      try {
        await conn.beginTransaction();
        const [srcQuestionRows] = await conn.query<RowDataPacket[]>(
          `SELECT id, code, subject, class_level, topic, active, type, text, image_url,
                  options_json, option_images_json, correct_answer, points, explanation
           FROM questions
           WHERE exam_id = ? AND id IN (${placeholders})
           ORDER BY sort_order ASC, id ASC`,
          [sourceExamId, ...cleanIds],
        );
        if (srcQuestionRows.length === 0) {
          await conn.rollback();
          res.status(404).json({
            ok: false,
            error: "Soal sumber yang dipilih tidak ditemukan.",
          });
          return;
        }

        const [maxRows] = await conn.query<RowDataPacket[]>(
          `SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM questions WHERE exam_id = ?`,
          [examId],
        );
        const baseOrder = Number(maxRows[0]?.max_order ?? 0);
        const stamp = Date.now();

        for (let i = 0; i < srcQuestionRows.length; i++) {
          const row = srcQuestionRows[i];
          const newId = `q-${stamp}-${i}-${Math.random().toString(36).slice(2, 6)}`;
          const pts = Number(row.points ?? 0);
          addedPoints += pts;
          copiedCount += 1;
          const optJson =
            typeof row.options_json === "string"
              ? row.options_json
              : JSON.stringify(row.options_json ?? []);
          const optImgArr = parseOptionImagesJson(row.option_images_json);
          const optImgJson = optImgArr ? JSON.stringify(optImgArr) : null;

          await conn.execute(
            `INSERT INTO questions (id, exam_id, code, subject, class_level, topic, active, type, text, image_url, options_json, option_images_json, correct_answer, points, explanation, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newId,
              examId,
              row.code ?? null,
              row.subject ?? null,
              row.class_level ?? null,
              row.topic ?? null,
              row.active === undefined || row.active === null
                ? 1
                : row.active
                  ? 1
                  : 0,
              String(row.type),
              String(row.text),
              row.image_url ?? null,
              optJson,
              optImgJson,
              String(row.correct_answer ?? ""),
              pts,
              row.explanation ?? null,
              baseOrder + i + 1,
            ],
          );
          await syncQuestionMediaRefs(
            conn,
            newId,
            row.image_url ? String(row.image_url) : null,
            optImgArr ?? null,
          );
        }

        const [aggRows] = await conn.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS total_in_exam, COALESCE(SUM(points), 0) AS total_points FROM questions WHERE exam_id = ?`,
          [examId],
        );
        totalInExam = Number(aggRows[0]?.total_in_exam ?? 0);
        totalPointsInExam = Number(aggRows[0]?.total_points ?? 0);
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }

      invalidateExamCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "QUESTIONS_IMPORTED",
        `Menyalin ${copiedCount} soal ke "${String(targetRows[0].title)}"${sourceLabel ? ` (${sourceLabel})` : ""}`,
      );

      res.json({
        ok: true,
        copiedCount,
        addedPoints,
        totalInExam,
        totalPointsInExam,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal menyalin soal dari ujian sumber.",
      });
    }
  },
);

app.put(
  "/api/exams/:examId/questions/:questionId",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId, questionId } = req.params;
      const access = await verifyExamAccess(examId, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      if (
        req.auth!.role === "guru" &&
        (access.lifecycle === "completed" ||
          access.lifecycle === "ongoing" ||
          access.attemptCount > 0)
      ) {
        res.status(409).json({
          ok: false,
          error:
            "Butir soal tidak dapat diubah karena ujian sedang berlangsung, sudah selesai, atau sudah memiliki peserta.",
        });
        return;
      }
      const { question } = req.body;
      const pool = getPool();

      const [prevRows] = await pool.query<RowDataPacket[]>(
        `SELECT image_url, option_images_json FROM questions WHERE id = ? AND exam_id = ? LIMIT 1`,
        [questionId, examId],
      );
      const prevRow = prevRows[0];
      const prevUrls = new Set<string>();
      if (prevRow?.image_url && typeof prevRow.image_url === "string") {
        prevUrls.add(prevRow.image_url);
      }
      const prevOptImgs = parseOptionImagesJson(prevRow?.option_images_json);
      if (prevOptImgs) {
        for (const u of prevOptImgs) if (u) prevUrls.add(u);
      }

      await pool.execute(
        `UPDATE questions
       SET code = ?, subject = ?, class_level = ?, topic = ?, active = ?, type = ?, text = ?, image_url = ?, options_json = ?, option_images_json = ?, correct_answer = ?, points = ?, explanation = ?
       WHERE id = ? AND exam_id = ?`,
        [
          question.code ?? null,
          question.subject ?? null,
          question.classLevel ?? null,
          question.topic ?? null,
          question.active === false ? 0 : 1,
          question.type,
          question.text,
          question.imageUrl ?? null,
          JSON.stringify(question.options ?? []),
          Array.isArray(question.optionImages)
            ? JSON.stringify(question.optionImages)
            : null,
          question.correctAnswer ?? "",
          question.points,
          question.explanation ?? null,
          questionId,
          examId,
        ],
      );

      await syncQuestionMediaRefs(
        pool,
        questionId,
        question.imageUrl,
        question.optionImages,
      );
      const nextUrls = new Set<string>(
        extractQuestionMediaRefs(question.imageUrl, question.optionImages).map(
          (r) => r.url,
        ),
      );
      const removedUrls = Array.from(prevUrls).filter((u) => !nextUrls.has(u));
      if (removedUrls.length > 0) {
        await cleanupUnreferencedQuestionMedia(removedUrls);
      }

      const [aggRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS total_in_exam, COALESCE(SUM(points), 0) AS total_points FROM questions WHERE exam_id = ?`,
        [examId],
      );
      invalidateExamCache();
      res.json({
        ok: true,
        totalInExam: Number(aggRows[0]?.total_in_exam ?? 0),
        totalPointsInExam: Number(aggRows[0]?.total_points ?? 0),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.patch(
  "/api/exams/:examId/questions/:questionId/status",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId, questionId } = req.params;
      const access = await verifyExamAccess(examId, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      if (
        req.auth!.role === "guru" &&
        (access.lifecycle === "completed" ||
          access.lifecycle === "ongoing" ||
          access.attemptCount > 0)
      ) {
        res.status(409).json({
          ok: false,
          error:
            "Status soal tidak dapat diubah karena ujian sedang berlangsung, sudah selesai, atau sudah memiliki peserta.",
        });
        return;
      }
      const { active } = req.body as { active?: boolean };
      const pool = getPool();
      await pool.execute(
        `UPDATE questions SET active = ? WHERE id = ? AND exam_id = ?`,
        [active ? 1 : 0, questionId, examId],
      );
      invalidateExamCache();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.delete(
  "/api/exams/:examId/questions/:questionId",
  requireAuth,
  requireRole("admin", "guru"),
  async (req: Request, res: Response) => {
    try {
      const { examId, questionId } = req.params;
      const access = await verifyExamAccess(examId, req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      if (
        req.auth!.role === "guru" &&
        (access.lifecycle === "completed" ||
          access.lifecycle === "ongoing" ||
          access.attemptCount > 0)
      ) {
        res.status(409).json({
          ok: false,
          error:
            "Butir soal tidak dapat dihapus karena ujian sedang berlangsung, sudah selesai, atau sudah memiliki peserta.",
        });
        return;
      }
      const pool = getPool();

      const [[qRows], [refRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT image_url, option_images_json FROM questions WHERE id = ? AND exam_id = ? LIMIT 1`,
          [questionId, examId],
        ),
        pool.query<RowDataPacket[]>(
          `SELECT media_url FROM question_media_refs WHERE question_id = ?`,
          [questionId],
        ),
      ]);
      const candidateUrls: string[] = [];
      for (const r of refRows) {
        if (typeof r.media_url === "string") candidateUrls.push(r.media_url);
      }
      if (qRows[0]) {
        if (typeof qRows[0].image_url === "string")
          candidateUrls.push(qRows[0].image_url);
        const opts = parseOptionImagesJson(qRows[0].option_images_json);
        if (opts) {
          for (const u of opts) if (u) candidateUrls.push(u);
        }
      }

      await pool.execute(`DELETE FROM questions WHERE id = ? AND exam_id = ?`, [
        questionId,
        examId,
      ]);
      const [aggRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS total_in_exam, COALESCE(SUM(points), 0) AS total_points FROM questions WHERE exam_id = ?`,
        [examId],
      );
      invalidateExamCache();
      await cleanupUnreferencedQuestionMedia(candidateUrls);
      res.json({
        ok: true,
        totalInExam: Number(aggRows[0]?.total_in_exam ?? 0),
        totalPointsInExam: Number(aggRows[0]?.total_points ?? 0),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// --- Student Attempt Lifecycle (Server-Validated Schedule, Ownership & Grading) ---

async function verifyAttemptOwnership(
  attemptId: string,
  userId: string,
): Promise<RowDataPacket | null> {
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, exam_id, student_id, status, started_at, submitted_at, elapsed_seconds, score, max_score, percentage, passed
     FROM exam_attempts WHERE id = ? LIMIT 1`,
    [attemptId],
  );
  const row = rows[0];
  if (!row || String(row.student_id) !== userId) {
    return null;
  }
  return row;
}

async function fetchAttemptHydratedState(attemptId: string) {
  const pool = getPool();
  const [[answerRows], [violationRows]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT question_id, selected_answer, is_flagged FROM attempt_answers WHERE attempt_id = ?`,
      [attemptId],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT id, type, detail, created_at FROM violations WHERE attempt_id = ? ORDER BY created_at ASC`,
      [attemptId],
    ),
  ]);
  const answers: Record<string, string> = {};
  const flaggedQuestions: string[] = [];
  for (const r of answerRows) {
    const qId = String(r.question_id);
    if (r.selected_answer !== null && r.selected_answer !== undefined) {
      answers[qId] = String(r.selected_answer);
    }
    if (r.is_flagged) flaggedQuestions.push(qId);
  }
  const violations = violationRows.map((v) => ({
    id: String(v.id),
    type: v.type,
    detail: String(v.detail),
    timestamp: toIso(v.created_at),
  }));
  return { answers, flaggedQuestions, violations };
}

app.post(
  "/api/attempts/start",
  requireAuth,
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const auth = req.auth!;
      const { attempt, examTitle, token: providedToken } = req.body;
      const examId = String(attempt?.examId ?? "").trim();

      const allExams = await getAllExamsCached();
      const targetExam = allExams.find((e) => e.id === examId);
      if (!targetExam || targetExam.status !== "published") {
        res.status(404).json({
          ok: false,
          error: "Ujian tidak ditemukan atau belum dipublikasikan.",
        });
        return;
      }

      if (typeof providedToken === "string" && providedToken.trim()) {
        if (
          providedToken.trim().toUpperCase() !== targetExam.token.toUpperCase()
        ) {
          res
            .status(403)
            .json({ ok: false, error: "Token ujian tidak sesuai." });
          return;
        }
      }

      const activeQuestions = targetExam.questions.filter(
        (q) => q.active !== false,
      );
      if (activeQuestions.length === 0) {
        res.status(400).json({
          ok: false,
          error: "Paket ujian ini belum memiliki butir soal aktif.",
        });
        return;
      }

      if (
        isServerExamBeforeStart(
          targetExam.scheduledDate,
          targetExam.scheduledStartTime,
        )
      ) {
        res.status(403).json({
          ok: false,
          error: "Ujian belum dimulai sesuai jadwal yang ditetapkan guru.",
        });
        return;
      }

      const pool = getPool();
      const [studentRows] = await pool.query<RowDataPacket[]>(
        `SELECT department_or_class FROM users WHERE id = ? LIMIT 1`,
        [auth.userId],
      );
      const studentClass = String(studentRows[0]?.department_or_class ?? "");
      if (
        targetExam.targetClasses.length > 0 &&
        !targetExam.targetClasses.includes(studentClass)
      ) {
        res
          .status(403)
          .json({ ok: false, error: "Ujian ini bukan untuk kelas Anda." });
        return;
      }

      const [existingRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, status, started_at, elapsed_seconds, camera_status
       FROM exam_attempts WHERE exam_id = ? AND student_id = ? ORDER BY started_at DESC LIMIT 1`,
        [examId, auth.userId],
      );
      const existing = existingRows[0];
      if (existing?.status === "locked") {
        res.status(403).json({
          ok: false,
          error: "Sesi ujian Anda sedang terkunci. Hubungi Administrator.",
        });
        return;
      }
      if (existing?.status === "submitted") {
        res
          .status(403)
          .json({ ok: false, error: "Anda sudah menyelesaikan ujian ini." });
        return;
      }
      if (existing?.status === "in_progress") {
        const existingId = String(existing.id);
        const hydrated = await fetchAttemptHydratedState(existingId);
        await touchUserSessionActivity(auth.userId);
        invalidateTrafficCache();
        res.json({
          ok: true,
          attemptId: existingId,
          resumed: true,
          state: {
            startedAt: toIso(existing.started_at),
            elapsedSeconds: Math.max(0, Number(existing.elapsed_seconds ?? 0)),
            answers: hydrated.answers,
            flaggedQuestions: hydrated.flaggedQuestions,
            violations: hydrated.violations,
            cameraStatus: existing.camera_status
              ? String(existing.camera_status)
              : undefined,
          },
        });
        return;
      }

      const globalConfig = await getGlobalConfigCached();
      const [activeRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM exam_attempts WHERE status = 'in_progress'`,
      );
      const activeCount = Number(activeRows[0]?.cnt ?? 0);
      if (activeCount >= globalConfig.maxConcurrentExamSessions) {
        recordConcurrencyRejected();
        res.status(503).json({
          ok: false,
          error: `Kapasitas ruang ujian serentak (${globalConfig.maxConcurrentExamSessions} peserta aktif) sedang penuh. Mohon tunggu 30 detik lalu coba masuk kembali.`,
        });
        return;
      }

      const attemptId =
        typeof attempt?.id === "string" && attempt.id.trim()
          ? attempt.id.trim().slice(0, 64)
          : `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const maxScore = activeQuestions.reduce((acc, q) => acc + q.points, 0);
      await pool.execute(
        `INSERT INTO exam_attempts (id, exam_id, student_id, status, elapsed_seconds, score, max_score, percentage, passed)
       VALUES (?, ?, ?, 'in_progress', 0, 0, ?, 0, 0)`,
        [attemptId, examId, auth.userId, maxScore],
      );
      invalidateExamCache();
      invalidateTrafficCache();
      await touchUserSessionActivity(auth.userId);

      const actorIdentity = await resolveAuditActor(auth);
      await appendAuditLog(
        actorIdentity,
        "EXAM_STARTED",
        String(examTitle || targetExam.title).slice(0, 400),
      );
      res.json({ ok: true, attemptId, resumed: false });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.get(
  "/api/attempts/:id/sync",
  requireAuth,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const owned = await verifyAttemptOwnership(id, req.auth!.userId);
      if (!owned) {
        res.status(403).json({ ok: false, error: "Akses sesi ujian ditolak." });
        return;
      }
      const hydrated = await fetchAttemptHydratedState(id);
      const allExams = await getAllExamsCached();
      const exam = allExams.find((e) => e.id === String(owned.exam_id));
      const durationSec = (exam?.durationMinutes ?? 60) * 60;
      const elapsedSeconds = Math.max(0, Number(owned.elapsed_seconds ?? 0));
      res.json({
        ok: true,
        attempt: {
          id: String(owned.id),
          examId: String(owned.exam_id),
          status: String(owned.status),
          startedAt: toIso(owned.started_at),
          submittedAt: owned.submitted_at
            ? toIso(owned.submitted_at)
            : undefined,
          elapsedSeconds,
          remainingSeconds: Math.max(0, durationSec - elapsedSeconds),
          answers: hydrated.answers,
          flaggedQuestions: hydrated.flaggedQuestions,
          violations: hydrated.violations,
          score: Number(owned.score ?? 0),
          maxScore: Number(owned.max_score ?? 0),
          percentage: Number(owned.percentage ?? 0),
          passed: Boolean(owned.passed),
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Gagal menyinkronkan sesi.",
      });
    }
  },
);

app.patch(
  "/api/attempts/:id/progress",
  requireAuth,
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const owned = await verifyAttemptOwnership(id, req.auth!.userId);
      if (!owned) {
        res.status(403).json({ ok: false, error: "Akses sesi ujian ditolak." });
        return;
      }
      if (owned.status !== "in_progress") {
        res
          .status(409)
          .json({ ok: false, error: "Sesi ujian sudah tidak aktif." });
        return;
      }

      const { answers, flaggedQuestions, elapsedSeconds } = req.body as {
        answers: Record<string, string>;
        flaggedQuestions: string[];
        elapsedSeconds: number;
      };

      const allExams = await getAllExamsCached();
      const exam = allExams.find((e) => e.id === String(owned.exam_id));
      const maxAllowedElapsed = exam ? exam.durationMinutes * 60 + 300 : 86400;
      const safeElapsed = Math.max(
        Number(owned.elapsed_seconds ?? 0),
        Math.min(maxAllowedElapsed, Math.floor(Number(elapsedSeconds) || 0)),
      );

      await bulkUpsertAttemptAnswers(
        id,
        sanitizeAttemptAnswersMap(answers),
        sanitizeFlaggedQuestionIds(flaggedQuestions),
        safeElapsed,
        undefined,
        undefined,
        `status = 'in_progress'`,
      );
      await touchUserSessionActivity(req.auth!.userId);
      res.json({ ok: true, elapsedSeconds: safeElapsed });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.patch(
  "/api/attempts/:id/camera",
  requireAuth,
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const owned = await verifyAttemptOwnership(id, req.auth!.userId);
      if (!owned) {
        res.status(403).json({ ok: false, error: "Akses sesi ujian ditolak." });
        return;
      }
      const { cameraStatus, cameraSnapshot } = req.body as {
        cameraStatus?: string;
        cameraSnapshot?: string;
      };
      const globalConfig = await getGlobalConfigCached();
      const safeSnapshot =
        !globalConfig.disableCameraSnapshotUpload &&
        typeof cameraSnapshot === "string" &&
        cameraSnapshot.startsWith("data:image/")
          ? cameraSnapshot.slice(0, 200_000)
          : null;

      const pool = getPool();
      await pool.execute(
        `UPDATE exam_attempts SET camera_status = ?, camera_snapshot = COALESCE(?, camera_snapshot) WHERE id = ?`,
        [
          cameraStatus ? String(cameraStatus).slice(0, 24) : null,
          safeSnapshot,
          id,
        ],
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.post(
  "/api/attempts/:id/violations",
  requireAuth,
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const owned = await verifyAttemptOwnership(id, req.auth!.userId);
      if (!owned) {
        res.status(403).json({ ok: false, error: "Akses sesi ujian ditolak." });
        return;
      }
      const { violation, shouldLock, examTitle } = req.body;
      const allowedTypes = new Set([
        "focus_loss",
        "fullscreen_exit",
        "shortcut_blocked",
        "context_menu",
        "camera_blocked",
      ]);
      const vType = allowedTypes.has(String(violation?.type))
        ? String(violation.type)
        : "focus_loss";
      const vId =
        typeof violation?.id === "string" && violation.id.trim()
          ? violation.id.trim().slice(0, 64)
          : `viol-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const vDetail = String(
        violation?.detail ?? "Pelanggaran integritas terdeteksi",
      ).slice(0, 500);

      const pool = getPool();
      await pool.execute(
        `INSERT IGNORE INTO violations (id, attempt_id, type, detail) VALUES (?, ?, ?, ?)`,
        [vId, id, vType, vDetail],
      );
      if (shouldLock && owned.status === "in_progress") {
        await pool.execute(
          `UPDATE exam_attempts SET status = 'locked' WHERE id = ? AND status = 'in_progress'`,
          [id],
        );
        invalidateTrafficCache();
        const actorIdentity = await resolveAuditActor(req.auth!);
        await appendAuditLog(
          actorIdentity,
          "SESSION_AUTO_LOCKED",
          String(examTitle || id).slice(0, 400),
          "critical",
        );
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// Server-Side Idempotent Grading on Submit (ignores any client-forged score/percentage/passed)
app.post(
  "/api/attempts/:id/submit",
  requireAuth,
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const owned = await verifyAttemptOwnership(id, req.auth!.userId);
      if (!owned) {
        res.status(403).json({ ok: false, error: "Akses sesi ujian ditolak." });
        return;
      }
      if (owned.status === "locked") {
        res.status(403).json({
          ok: false,
          error: "Sesi ujian dikunci dan tidak dapat dikumpulkan.",
        });
        return;
      }

      const allExams = await getAllExamsCached();
      const exam = allExams.find((e) => e.id === String(owned.exam_id));
      if (!exam) {
        res
          .status(404)
          .json({ ok: false, error: "Paket ujian tidak ditemukan." });
        return;
      }

      const buildReviewPayload = () =>
        exam.security.showResultToStudent
          ? exam.questions.map((q) => ({
              id: q.id,
              correctAnswer: q.correctAnswer,
              explanation: q.explanation,
            }))
          : undefined;

      // Idempotent return if already submitted (prevents double-submission on retries / double-clicks)
      if (owned.status === "submitted") {
        res.json({
          ok: true,
          alreadySubmitted: true,
          result: {
            score: Number(owned.score ?? 0),
            maxScore: Number(owned.max_score ?? 0),
            percentage: Number(owned.percentage ?? 0),
            passed: Boolean(owned.passed),
            submittedAt: owned.submitted_at
              ? toIso(owned.submitted_at)
              : new Date().toISOString(),
            reviewQuestions: buildReviewPayload(),
          },
        });
        return;
      }

      const {
        answers,
        flaggedQuestions,
        elapsedSeconds,
        examTitle,
        submissionReason,
      } = req.body as {
        answers: Record<string, string>;
        flaggedQuestions: string[];
        elapsedSeconds: number;
        examTitle?: string;
        submissionReason?: "manual" | "timeout";
      };

      const safeAnswers = sanitizeAttemptAnswersMap(answers);
      const safeFlagged = sanitizeFlaggedQuestionIds(flaggedQuestions);
      const totalExamSeconds = Math.max(1, exam.durationMinutes * 60);
      const maxAllowedElapsed = totalExamSeconds + 180;
      const safeElapsed = Math.max(
        Number(owned.elapsed_seconds ?? 0),
        Math.min(maxAllowedElapsed, Math.floor(Number(elapsedSeconds) || 0)),
      );

      const activeQuestions = exam.questions.filter((q) => q.active !== false);
      const orderedServerQuestions = exam.security.shuffleQuestions
        ? deterministicShuffleServer(activeQuestions, id)
        : activeQuestions;
      const unansweredQuestions = orderedServerQuestions
        .map((q, idx) => ({ id: q.id, number: idx + 1, question: q }))
        .filter(
          ({ question }) =>
            !isServerQuestionAnswered(question, safeAnswers[question.id]),
        );

      const wallElapsedSeconds = owned.started_at
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - new Date(String(owned.started_at)).getTime()) /
                1000,
            ),
          )
        : 0;
      const persistedElapsed = Number(owned.elapsed_seconds ?? 0);
      const isLegitimateTimeout =
        submissionReason === "timeout" &&
        (wallElapsedSeconds >= Math.max(0, totalExamSeconds - 15) ||
          persistedElapsed >= Math.max(0, totalExamSeconds - 15));

      if (unansweredQuestions.length > 0 && !isLegitimateTimeout) {
        // Persist current answers safely so no saved progress is lost when submission is blocked
        await bulkUpsertAttemptAnswers(
          id,
          safeAnswers,
          safeFlagged,
          safeElapsed,
        );
        const previewNumbers = unansweredQuestions
          .slice(0, 12)
          .map((item) => item.number);
        const suffix = unansweredQuestions.length > 12 ? ", ..." : "";
        res.status(400).json({
          ok: false,
          code: "UNANSWERED_QUESTIONS",
          unansweredCount: unansweredQuestions.length,
          unansweredNumbers: unansweredQuestions.map((item) => item.number),
          unansweredQuestionIds: unansweredQuestions.map((item) => item.id),
          error: `Masih ada ${unansweredQuestions.length} soal yang belum dijawab (Nomor: ${previewNumbers.join(", ")}${suffix}). Lengkapi seluruh soal sebelum mengumpulkan ujian.`,
        });
        return;
      }

      let score = 0;
      let maxScore = 0;
      for (const q of activeQuestions) {
        maxScore += q.points;
        if (isServerQuestionCorrect(q, safeAnswers[q.id])) {
          score += q.points;
        }
      }
      const percentage =
        maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
      const passed = percentage >= exam.passingScore;

      const updatedRows = await bulkUpsertAttemptAnswers(
        id,
        safeAnswers,
        safeFlagged,
        safeElapsed,
        `status = 'submitted', submitted_at = CURRENT_TIMESTAMP, elapsed_seconds = ?, score = ?, max_score = ?, percentage = ?, passed = ?`,
        [safeElapsed, score, maxScore, percentage, passed ? 1 : 0],
        `status = 'in_progress'`,
      );

      // Concurrent race protection: if another request won the atomic transition, return persisted row
      if (updatedRows === 0) {
        const refreshed = await verifyAttemptOwnership(id, req.auth!.userId);
        if (refreshed && refreshed.status === "submitted") {
          res.json({
            ok: true,
            alreadySubmitted: true,
            result: {
              score: Number(refreshed.score ?? score),
              maxScore: Number(refreshed.max_score ?? maxScore),
              percentage: Number(refreshed.percentage ?? percentage),
              passed: Boolean(refreshed.passed),
              submittedAt: refreshed.submitted_at
                ? toIso(refreshed.submitted_at)
                : new Date().toISOString(),
              reviewQuestions: buildReviewPayload(),
            },
          });
          return;
        }
      }

      invalidateExamCache();
      invalidateTrafficCache();
      await touchUserSessionActivity(req.auth!.userId);

      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "EXAM_SUBMITTED",
        `${String(examTitle || exam.title).slice(0, 360)} — Nilai: ${percentage}%`,
      );

      res.json({
        ok: true,
        alreadySubmitted: false,
        result: {
          score,
          maxScore,
          percentage,
          passed,
          submittedAt: new Date().toISOString(),
          reviewQuestions: buildReviewPayload(),
        },
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// Admin-only reset/unlock locked attempt (preserves saved answers & elapsed_seconds)
app.post(
  "/api/attempts/:id/unlock",
  requireAuth,
  requireRole("admin"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { targetLabel } = req.body;
      const pool = getPool();
      await pool.execute(`DELETE FROM violations WHERE attempt_id = ?`, [id]);
      await pool.execute(
        `UPDATE exam_attempts SET status = 'in_progress', camera_status = NULL WHERE id = ?`,
        [id],
      );
      invalidateTrafficCache();
      const actorIdentity = await resolveAuditActor(req.auth!);
      await appendAuditLog(
        actorIdentity,
        "ADMIN_EXAM_RESET",
        String(targetLabel || id).slice(0, 400),
        "warning",
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

app.delete(
  "/api/attempts/:id",
  requireAuth,
  requireRole("admin", "guru"),
  apiWriteLimiter,
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const [attRows] = await pool.query<RowDataPacket[]>(
        `SELECT exam_id FROM exam_attempts WHERE id = ? LIMIT 1`,
        [req.params.id],
      );
      const attRow = attRows[0];
      if (!attRow) {
        res
          .status(404)
          .json({ ok: false, error: "Sesi pengerjaan tidak ditemukan." });
        return;
      }
      const access = await verifyExamAccess(String(attRow.exam_id), req.auth!);
      if ("error" in access) {
        res.status(access.status).json({ ok: false, error: access.error });
        return;
      }
      await pool.execute(`DELETE FROM exam_attempts WHERE id = ?`, [
        req.params.id,
      ]);
      invalidateExamCache();
      invalidateTrafficCache();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed",
      });
    }
  },
);

// Admin-only schema SQL inspector
app.get(
  "/api/schema-sql",
  requireAuth,
  requireRole("admin"),
  (_req: Request, res: Response) => {
    const schemaPath = path.resolve(process.cwd(), "database", "schema.sql");
    if (!fs.existsSync(schemaPath)) {
      res.status(404).json({ ok: false, error: "schema.sql not found" });
      return;
    }
    res.type("text/plain").send(fs.readFileSync(schemaPath, "utf8"));
  },
);

function toMysqlDateTimeStr(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return value.toISOString().slice(0, 19).replace("T", " ");
  }
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace("T", " ");
}

// Admin-only full JSON backup (strips password hashes for safety)
app.get(
  "/api/admin/backup/json",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const globalConfig = await getGlobalConfigCached();
      const allExams = await getAllExamsCached();
      const attempts = await fetchAttemptsHydrated({ includeSnapshots: true });

      const [userRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, username, email, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, created_at
       FROM users ORDER BY created_at DESC`,
      );
      const [auditRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, actor_id, actor_name, actor_role, action, target, severity, created_at
       FROM audit_logs ORDER BY created_at DESC LIMIT 500`,
      );
      const [sessionRows] = await pool.query<RowDataPacket[]>(
        `SELECT s.user_id, s.status, s.login_at, s.last_active_at, s.device_info,
              u.name AS user_name, u.email AS user_email, u.role AS user_role,
              u.identifier, u.department_or_class
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       ORDER BY s.last_active_at DESC`,
      );

      const users = userRows.map((r) => {
        const role = r.role as UserRole;
        const dept = String(r.department_or_class);
        return {
          id: String(r.id),
          name: String(r.name),
          username: deriveUsername(r.username, r.email, r.identifier),
          email: String(r.email),
          password: "",
          role,
          identifier: String(r.identifier),
          departmentOrClass: dept,
          assignedClasses:
            role === "guru"
              ? (parseJsonStringArray(r.assigned_classes_json) ?? [])
              : undefined,
          additionalSubjects:
            role === "guru"
              ? normalizeServerAdditionalSubjects(
                  parseJsonStringArray(r.additional_subjects_json) ?? [],
                  dept,
                )
              : undefined,
          avatarUrl: r.avatar_url ? String(r.avatar_url) : undefined,
          active: Boolean(r.active),
          createdAt: toIso(r.created_at),
        };
      });

      const userSessions = sessionRows.map((s) => ({
        userId: String(s.user_id),
        userName: String(s.user_name),
        userEmail: String(s.user_email),
        userRole: s.user_role as UserRole,
        identifier: String(s.identifier),
        departmentOrClass: String(s.department_or_class),
        status: (s.status === "online" ? "online" : "offline") as
          | "online"
          | "offline",
        loginAt: toIso(s.login_at),
        lastActiveAt: toIso(s.last_active_at),
        deviceInfo: String(s.device_info || "Web Browser"),
      }));

      const auditLogs = auditRows.map((l) => ({
        id: String(l.id),
        actorId: String(l.actor_id),
        actorName: String(l.actor_name),
        actorRole: l.actor_role,
        action: String(l.action),
        target: String(l.target),
        severity: l.severity,
        timestamp: toIso(l.created_at),
      }));

      const adminRow = users.find((u) => u.id === req.auth!.userId);
      await appendAuditLog(
        {
          id: req.auth!.userId,
          name: adminRow?.name || "Administrator",
          role: "admin",
        },
        "BACKUP_JSON_CREATED",
        `Mengunduh backup JSON (${users.length} akun, ${allExams.length} ujian, ${attempts.length} sesi)`,
      );

      const totalQuestions = allExams.reduce(
        (sum, ex) => sum + ex.questions.length,
        0,
      );
      res.json({
        ok: true,
        archive: {
          version: 1,
          appName: "Aura Exam Browser",
          exportedAt: new Date().toISOString(),
          exportedBy: adminRow?.name || "Administrator",
          sourceMode: "mysql",
          summary: {
            users: users.length,
            exams: allExams.length,
            questions: totalQuestions,
            attempts: attempts.length,
            auditLogs: auditLogs.length,
            userSessions: userSessions.length,
          },
          data: {
            users,
            exams: allExams,
            attempts,
            auditLogs,
            userSessions,
            globalConfig,
          },
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Backup gagal",
      });
    }
  },
);

// Admin-only full MySQL SQL dump backup (safe escaped statements for phpMyAdmin / CLI)
app.get(
  "/api/admin/backup/sql",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response) => {
    try {
      const pool = getPool();
      const lines: string[] = [
        "-- ============================================================================",
        `-- Aura Exam Browser — Backup Database MySQL (${new Date().toISOString()})`,
        "-- ============================================================================",
        "",
        "SET NAMES utf8mb4;",
        "SET FOREIGN_KEY_CHECKS = 0;",
        "",
      ];

      const schemaPath = path.resolve(process.cwd(), "database", "schema.sql");
      if (fs.existsSync(schemaPath)) {
        const schemaRaw = fs.readFileSync(schemaPath, "utf8");
        const ddlPart = schemaRaw.split("INSERT IGNORE INTO")[0];
        if (ddlPart) {
          lines.push(ddlPart.trim(), "");
        }
      }

      const dumpTable = async (
        tableName: string,
        columns: string[],
        orderBy = "",
      ) => {
        const [rows] = await pool.query<RowDataPacket[]>(
          `SELECT ${columns.join(", ")} FROM ${tableName} ${orderBy}`,
        );
        if (rows.length === 0) return 0;
        lines.push(`-- Data tabel ${tableName} (${rows.length} baris)`);
        for (const row of rows) {
          const vals = columns.map((col) => {
            const v = row[col];
            if (v === null || v === undefined) return "NULL";
            if (v instanceof Date) return mysql.escape(toMysqlDateTimeStr(v));
            if (typeof v === "object") return mysql.escape(JSON.stringify(v));
            return mysql.escape(v);
          });
          lines.push(
            `REPLACE INTO ${tableName} (${columns.join(", ")}) VALUES (${vals.join(", ")});`,
          );
        }
        lines.push("");
        return rows.length;
      };

      await dumpTable("global_security_config", [
        "id",
        "enforce_fullscreen_default",
        "default_max_violations",
        "strict_context_menu_block",
        "maintenance_mode",
        "max_concurrent_exam_sessions",
        "api_write_rate_limit_per_10s",
        "login_rate_limit_per_min",
        "disable_camera_snapshot_upload",
        "progress_save_interval_seconds",
        "shed_non_essential_reads",
        "managed_classes_json",
        "updated_at",
      ]);
      const userCount = await dumpTable("users", [
        "id",
        "name",
        "username",
        "email",
        "password_hash",
        "role",
        "identifier",
        "department_or_class",
        "assigned_classes_json",
        "additional_subjects_json",
        "avatar_url",
        "active",
        "created_at",
      ]);
      const examCount = await dumpTable("exams", [
        "id",
        "title",
        "subject",
        "target_class",
        "target_classes_json",
        "scheduled_date",
        "scheduled_start_time",
        "token",
        "duration_minutes",
        "passing_score",
        "status",
        "created_by",
        "teacher_name",
        "require_fullscreen",
        "block_shortcuts",
        "max_violations",
        "shuffle_questions",
        "show_result_to_student",
        "created_at",
      ]);
      await dumpTable("questions", [
        "id",
        "exam_id",
        "code",
        "subject",
        "class_level",
        "topic",
        "active",
        "type",
        "text",
        "image_url",
        "options_json",
        "option_images_json",
        "correct_answer",
        "points",
        "explanation",
        "sort_order",
      ]);
      await dumpTable("question_media", [
        "id",
        "exam_id",
        "url",
        "relative_path",
        "mime_type",
        "size_bytes",
        "created_by",
        "created_at",
      ]);
      await dumpTable("question_media_refs", [
        "question_id",
        "slot",
        "media_url",
      ]);
      const attCount = await dumpTable("exam_attempts", [
        "id",
        "exam_id",
        "student_id",
        "status",
        "started_at",
        "submitted_at",
        "elapsed_seconds",
        "score",
        "max_score",
        "percentage",
        "passed",
        "camera_status",
        "camera_snapshot",
      ]);
      await dumpTable("attempt_answers", [
        "attempt_id",
        "question_id",
        "selected_answer",
        "is_flagged",
        "updated_at",
      ]);
      await dumpTable("violations", [
        "id",
        "attempt_id",
        "type",
        "detail",
        "created_at",
      ]);
      await dumpTable("audit_logs", [
        "id",
        "actor_id",
        "actor_name",
        "actor_role",
        "action",
        "target",
        "severity",
        "created_at",
      ]);
      await dumpTable("user_sessions", [
        "user_id",
        "status",
        "login_at",
        "last_active_at",
        "device_info",
      ]);

      lines.push("SET FOREIGN_KEY_CHECKS = 1;", "");

      await appendAuditLog(
        { id: req.auth!.userId, name: "Administrator", role: "admin" },
        "BACKUP_SQL_CREATED",
        `Mengunduh dump SQL (${userCount} akun, ${examCount} ujian, ${attCount} sesi)`,
      );

      res.setHeader("Content-Type", "application/sql; charset=utf-8");
      res.send(lines.join("\n"));
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Backup SQL gagal",
      });
    }
  },
);

// Admin-only JSON Restore (supports 'merge' or 'replace')
app.post(
  "/api/admin/restore",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response) => {
    try {
      const { data, mode } = req.body as {
        mode?: "merge" | "replace";
        data?: {
          users?: Array<{
            id: string;
            name: string;
            username?: string;
            email: string;
            password?: string;
            role: UserRole;
            identifier: string;
            departmentOrClass: string;
            assignedClasses?: string[];
            additionalSubjects?: string[];
            avatarUrl?: string;
            active?: boolean;
            createdAt?: string;
          }>;
          exams?: ServerExam[];
          attempts?: Array<{
            id: string;
            examId: string;
            studentId: string;
            status: "in_progress" | "submitted" | "locked";
            startedAt?: string;
            submittedAt?: string;
            elapsedSeconds: number;
            answers: Record<string, string>;
            flaggedQuestions: string[];
            violations: Array<{
              id: string;
              type: string;
              detail: string;
              timestamp?: string;
            }>;
            score: number;
            maxScore: number;
            percentage: number;
            passed: boolean;
            cameraStatus?: string;
            cameraSnapshot?: string;
          }>;
          auditLogs?: Array<{
            id: string;
            actorId: string;
            actorName: string;
            actorRole: UserRole;
            action: string;
            target: string;
            severity: "info" | "warning" | "critical";
            timestamp?: string;
          }>;
          globalConfig?: ServerGlobalConfig;
        };
      };

      if (!data || !Array.isArray(data.users) || !Array.isArray(data.exams)) {
        res
          .status(400)
          .json({ ok: false, error: "Payload data backup tidak valid." });
        return;
      }

      const restoreMode = mode === "replace" ? "replace" : "merge";
      const pool = getPool();
      const conn = await pool.getConnection();
      const restoredCredentials: Array<{
        id: string;
        name: string;
        email: string;
        temporaryPassword: string;
      }> = [];

      try {
        await conn.beginTransaction();
        await conn.query("SET FOREIGN_KEY_CHECKS = 0");

        // Snapshot existing user hashes & active admin so accounts keep working securely
        const [existingUserRows] = await conn.query<RowDataPacket[]>(
          `SELECT id, password_hash, must_change_password FROM users`,
        );
        const existingHashes = new Map<string, string>(
          existingUserRows.map((r) => [String(r.id), String(r.password_hash)]),
        );
        const existingMustChange = new Map<string, number>(
          existingUserRows.map((r) => [
            String(r.id),
            Number(r.must_change_password ?? 0) ? 1 : 0,
          ]),
        );

        const [currentAdminRows] = await conn.query<RowDataPacket[]>(
          `SELECT * FROM users WHERE id = ? LIMIT 1`,
          [req.auth!.userId],
        );
        const currentAdminRow = currentAdminRows[0];

        if (restoreMode === "replace") {
          await conn.query("TRUNCATE TABLE violations");
          await conn.query("TRUNCATE TABLE attempt_answers");
          await conn.query("TRUNCATE TABLE exam_attempts");
          await conn.query("TRUNCATE TABLE question_media_refs");
          await conn.query("TRUNCATE TABLE question_media");
          await conn.query("TRUNCATE TABLE questions");
          await conn.query("TRUNCATE TABLE exams");
          await conn.query("TRUNCATE TABLE audit_logs");
          await conn.query("TRUNCATE TABLE user_sessions");
          await conn.query("TRUNCATE TABLE users");
        }

        if (data.globalConfig) {
          const restoredClasses = normalizeServerClassList(
            data.globalConfig.managedClasses,
          );
          await conn.execute(
            `INSERT INTO global_security_config
            (id, enforce_fullscreen_default, default_max_violations, strict_context_menu_block, maintenance_mode,
             max_concurrent_exam_sessions, api_write_rate_limit_per_10s, login_rate_limit_per_min,
             disable_camera_snapshot_upload, progress_save_interval_seconds, shed_non_essential_reads, managed_classes_json)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            enforce_fullscreen_default = VALUES(enforce_fullscreen_default),
            default_max_violations = VALUES(default_max_violations),
            strict_context_menu_block = VALUES(strict_context_menu_block),
            maintenance_mode = VALUES(maintenance_mode),
            max_concurrent_exam_sessions = VALUES(max_concurrent_exam_sessions),
            api_write_rate_limit_per_10s = VALUES(api_write_rate_limit_per_10s),
            login_rate_limit_per_min = VALUES(login_rate_limit_per_min),
            disable_camera_snapshot_upload = VALUES(disable_camera_snapshot_upload),
            progress_save_interval_seconds = VALUES(progress_save_interval_seconds),
            shed_non_essential_reads = VALUES(shed_non_essential_reads),
            managed_classes_json = VALUES(managed_classes_json)`,
            [
              data.globalConfig.enforceFullscreenDefault ? 1 : 0,
              data.globalConfig.defaultMaxViolations ?? 3,
              data.globalConfig.strictContextMenuBlock ? 1 : 0,
              data.globalConfig.maintenanceMode ? 1 : 0,
              data.globalConfig.maxConcurrentExamSessions ?? 500,
              data.globalConfig.apiWriteRateLimitPer10s ?? 120,
              data.globalConfig.loginRateLimitPerMin ?? 30,
              data.globalConfig.disableCameraSnapshotUpload ? 1 : 0,
              data.globalConfig.progressSaveIntervalSeconds ?? 25,
              data.globalConfig.shedNonEssentialReads ? 1 : 0,
              JSON.stringify(
                restoredClasses.length > 0
                  ? restoredClasses
                  : DEFAULT_MANAGED_CLASSES,
              ),
            ],
          );
        }

        for (const u of data.users) {
          const payloadHash =
            u.password && (isBcryptHash(u.password) || isScryptHash(u.password))
              ? u.password
              : null;
          const rawExisting = existingHashes.get(u.id);
          const dbHash =
            rawExisting && (isBcryptHash(rawExisting) || isScryptHash(rawExisting))
              ? rawExisting
              : null;
          const preservedHash = payloadHash || dbHash;
          const temporaryPassword = preservedHash
            ? null
            : generateTemporaryPassword();
          const passwordHash =
            preservedHash ?? hashPassword(temporaryPassword as string);
          const mustChangePassword = preservedHash
            ? existingMustChange.get(u.id) ?? 0
            : 1;
          const cleanEmail = String(u.email).trim().toLowerCase();
          const cleanUsername = deriveUsername(
            u.username,
            cleanEmail,
            u.identifier,
          );
          const restoredAssigned =
            u.role === "guru"
              ? JSON.stringify(
                  normalizeServerClassList(u.assignedClasses ?? []),
                )
              : null;
          const restoredAdditional =
            u.role === "guru"
              ? JSON.stringify(
                  normalizeServerAdditionalSubjects(
                    u.additionalSubjects ?? [],
                    u.departmentOrClass,
                  ),
                )
              : null;
          await conn.execute(
            `INSERT INTO users (id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, must_change_password, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
           ON DUPLICATE KEY UPDATE
            name = VALUES(name),
            username = VALUES(username),
            email = VALUES(email),
            password_hash = VALUES(password_hash),
            role = VALUES(role),
            identifier = VALUES(identifier),
            department_or_class = VALUES(department_or_class),
            assigned_classes_json = VALUES(assigned_classes_json),
            additional_subjects_json = VALUES(additional_subjects_json),
            avatar_url = VALUES(avatar_url),
            active = VALUES(active),
            must_change_password = VALUES(must_change_password)`,
            [
              u.id,
              u.name,
              cleanUsername,
              cleanEmail,
              passwordHash,
              u.role,
              u.identifier,
              u.departmentOrClass,
              restoredAssigned,
              restoredAdditional,
              u.avatarUrl ?? null,
              u.active !== false ? 1 : 0,
              mustChangePassword,
              toMysqlDateTimeStr(u.createdAt),
            ],
          );
          if (temporaryPassword) {
            restoredCredentials.push({
              id: String(u.id),
              name: String(u.name),
              email: cleanEmail,
              temporaryPassword,
            });
          }
        }

        // Ensure currently logged-in Admin remains available if missing from backup file
        if (
          restoreMode === "replace" &&
          currentAdminRow &&
          !data.users.some((u) => u.id === req.auth!.userId)
        ) {
          await conn.execute(
            `INSERT IGNORE INTO users (id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              currentAdminRow.id,
              currentAdminRow.name,
              currentAdminRow.username ?? null,
              currentAdminRow.email,
              currentAdminRow.password_hash,
              currentAdminRow.role,
              currentAdminRow.identifier,
              currentAdminRow.department_or_class,
              currentAdminRow.assigned_classes_json ?? null,
              currentAdminRow.additional_subjects_json ?? null,
              currentAdminRow.avatar_url ?? null,
              currentAdminRow.active,
              currentAdminRow.created_at,
            ],
          );
        }

        for (const ex of data.exams) {
          const targetClasses =
            Array.isArray(ex.targetClasses) && ex.targetClasses.length > 0
              ? ex.targetClasses
              : ["XII IPA 1"];
          await conn.execute(
            `INSERT INTO exams (
            id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time,
            token, duration_minutes, passing_score, status, created_by, teacher_name,
            require_fullscreen, block_shortcuts, max_violations, shuffle_questions, show_result_to_student, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
          ON DUPLICATE KEY UPDATE
            title = VALUES(title),
            subject = VALUES(subject),
            target_class = VALUES(target_class),
            target_classes_json = VALUES(target_classes_json),
            scheduled_date = VALUES(scheduled_date),
            scheduled_start_time = VALUES(scheduled_start_time),
            token = VALUES(token),
            duration_minutes = VALUES(duration_minutes),
            passing_score = VALUES(passing_score),
            status = VALUES(status),
            require_fullscreen = VALUES(require_fullscreen),
            block_shortcuts = VALUES(block_shortcuts),
            max_violations = VALUES(max_violations),
            shuffle_questions = VALUES(shuffle_questions),
            show_result_to_student = VALUES(show_result_to_student)`,
            [
              ex.id,
              ex.title,
              ex.subject,
              targetClasses.join(", "),
              JSON.stringify(targetClasses),
              ex.scheduledDate ?? null,
              ex.scheduledStartTime ?? null,
              ex.token,
              ex.durationMinutes,
              ex.passingScore,
              ex.status,
              ex.createdBy || req.auth!.userId,
              ex.teacherName || "Guru",
              ex.security?.requireFullscreen ? 1 : 0,
              ex.security?.blockShortcuts ? 1 : 0,
              ex.security?.maxViolations ?? 3,
              ex.security?.shuffleQuestions ? 1 : 0,
              ex.security?.showResultToStudent ? 1 : 0,
              toMysqlDateTimeStr(ex.createdAt),
            ],
          );

          const qList = Array.isArray(ex.questions) ? ex.questions : [];
          for (let i = 0; i < qList.length; i++) {
            const q = qList[i];
            await conn.execute(
              `INSERT INTO questions (id, exam_id, code, subject, class_level, topic, active, type, text, image_url, options_json, option_images_json, correct_answer, points, explanation, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
              code = VALUES(code),
              subject = VALUES(subject),
              class_level = VALUES(class_level),
              topic = VALUES(topic),
              active = VALUES(active),
              type = VALUES(type),
              text = VALUES(text),
              image_url = VALUES(image_url),
              options_json = VALUES(options_json),
              option_images_json = VALUES(option_images_json),
              correct_answer = VALUES(correct_answer),
              points = VALUES(points),
              explanation = VALUES(explanation),
              sort_order = VALUES(sort_order)`,
              [
                q.id,
                ex.id,
                q.code ?? null,
                q.subject ?? null,
                q.classLevel ?? null,
                q.topic ?? null,
                q.active === false ? 0 : 1,
                q.type,
                q.text,
                q.imageUrl ?? null,
                JSON.stringify(q.options ?? []),
                Array.isArray(q.optionImages)
                  ? JSON.stringify(q.optionImages)
                  : null,
                q.correctAnswer ?? "",
                q.points ?? 20,
                q.explanation ?? null,
                i + 1,
              ],
            );
            await syncQuestionMediaRefs(
              conn,
              String(q.id),
              q.imageUrl,
              q.optionImages,
            );
          }
        }

        const attempts = Array.isArray(data.attempts) ? data.attempts : [];
        for (const att of attempts) {
          await conn.execute(
            `INSERT INTO exam_attempts (
            id, exam_id, student_id, status, started_at, submitted_at, elapsed_seconds,
            score, max_score, percentage, passed, camera_status, camera_snapshot
          ) VALUES (?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            status = VALUES(status),
            submitted_at = VALUES(submitted_at),
            elapsed_seconds = VALUES(elapsed_seconds),
            score = VALUES(score),
            max_score = VALUES(max_score),
            percentage = VALUES(percentage),
            passed = VALUES(passed),
            camera_status = VALUES(camera_status),
            camera_snapshot = COALESCE(VALUES(camera_snapshot), camera_snapshot)`,
            [
              att.id,
              att.examId,
              att.studentId,
              att.status,
              toMysqlDateTimeStr(att.startedAt),
              toMysqlDateTimeStr(att.submittedAt),
              att.elapsedSeconds ?? 0,
              att.score ?? 0,
              att.maxScore ?? 0,
              att.percentage ?? 0,
              att.passed ? 1 : 0,
              att.cameraStatus ?? null,
              att.cameraSnapshot ?? null,
            ],
          );

          const ansObj = att.answers ?? {};
          const flags = Array.isArray(att.flaggedQuestions)
            ? att.flaggedQuestions
            : [];
          const qIds = Array.from(new Set([...Object.keys(ansObj), ...flags]));
          for (const qId of qIds) {
            await conn.execute(
              `INSERT INTO attempt_answers (attempt_id, question_id, selected_answer, is_flagged)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE selected_answer = VALUES(selected_answer), is_flagged = VALUES(is_flagged)`,
              [att.id, qId, ansObj[qId] ?? null, flags.includes(qId) ? 1 : 0],
            );
          }

          const vList = Array.isArray(att.violations) ? att.violations : [];
          for (const v of vList) {
            await conn.execute(
              `INSERT IGNORE INTO violations (id, attempt_id, type, detail, created_at)
             VALUES (?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
              [v.id, att.id, v.type, v.detail, toMysqlDateTimeStr(v.timestamp)],
            );
          }
        }

        const logs = Array.isArray(data.auditLogs)
          ? data.auditLogs.slice(0, 200)
          : [];
        for (const l of logs) {
          await conn.execute(
            `INSERT IGNORE INTO audit_logs (id, actor_id, actor_name, actor_role, action, target, severity, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
            [
              l.id,
              l.actorId,
              l.actorName,
              l.actorRole,
              l.action,
              l.target,
              l.severity,
              toMysqlDateTimeStr(l.timestamp),
            ],
          );
        }

        await conn.query("SET FOREIGN_KEY_CHECKS = 1");
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }

      invalidateExamCache();
      invalidateConfigCache();
      invalidateUsersCache();
      cachedTrafficCounts = null;
      await appendAuditLog(
        { id: req.auth!.userId, name: "Administrator", role: "admin" },
        "BACKUP_RESTORED",
        `Pemulihan backup (${restoreMode}): ${data.users.length} akun, ${data.exams.length} ujian, ${(data.attempts ?? []).length} sesi`,
        "warning",
      );

      res.json({
        ok: true,
        message: `Data berhasil dipulihkan (${data.users.length} akun, ${data.exams.length} paket ujian, ${(data.attempts ?? []).length} sesi ujian).${restoredCredentials.length > 0 ? ` ${restoredCredentials.length} akun menerima kata sandi sementara baru.` : ""}`,
        restoredCredentials,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Restore gagal",
      });
    }
  },
);

async function start() {
  const dbStatus = await initializeDatabase();
  if (dbStatus.connected) {
    console.log(
      `[MySQL] Connected to ${dbStatus.host}:${dbStatus.port}/${dbStatus.database} & schema ready.`,
    );
  } else {
    console.warn(
      `[MySQL] Offline (${dbStatus.error}). This server requires a working MySQL connection (set MYSQL_* env variables).`,
    );
  }

  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Server] Aura Exam Browser running on http://0.0.0.0:${PORT}`);
  });
}

const isDirectRun = (() => {
  try {
    const entryArg = process.argv[1];
    if (!entryArg) return false;
    return path.resolve(entryArg) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  void start();
}

export { app };
export default app;
