export type UserRole = 'admin' | 'guru' | 'siswa';

export interface UserAccount {
  id: string;
  name: string;
  username?: string;
  email: string;
  password: string;
  role: UserRole;
  identifier: string; // NIP for Guru, NISN for Siswa, Staff ID for Admin
  departmentOrClass: string; // e.g. 'XII IPA 1', 'Informatika', 'IT Security'
  assignedClasses?: string[]; // Classes assigned by Admin for Guru
  additionalSubjects?: string[]; // Additional subjects taught by Guru besides primary subject
  avatarUrl?: string;
  active: boolean;
  mustChangePassword?: boolean;
  rateLimitLocked?: boolean;
  failedLoginAttempts?: number;
  rateLimitRemainingSeconds?: number;
  createdAt: string;
}

export interface AdminManagedUserDetail extends UserAccount {
  sessionStatus: 'online' | 'offline';
  lastLoginAt?: string;
  lastActiveAt?: string;
  deviceInfo?: string;
  rateLimitLocked: boolean;
  failedLoginAttempts: number;
  rateLimitRemainingSeconds: number;
}

export interface AdminUserUpdatePayload {
  name: string;
  email: string;
  username: string;
  identifier: string;
  role: UserRole;
  departmentOrClass: string;
  assignedClasses?: string[];
  active: boolean;
}

export type AdminUserFieldErrorKey =
  | 'name'
  | 'email'
  | 'username'
  | 'identifier'
  | 'role'
  | 'departmentOrClass'
  | 'active'
  | 'newPassword';

export type AdminUserUpdateResult =
  | { ok: true; user: AdminManagedUserDetail }
  | { ok: false; error: string; field?: AdminUserFieldErrorKey; status?: number };

export type AdminPasswordResetResult =
  | { ok: true; user: AdminManagedUserDetail; message: string }
  | { ok: false; error: string; field?: AdminUserFieldErrorKey };

export type QuestionType =
  | 'multiple-choice'
  | 'complex-multiple-choice'
  | 'true-false'
  | 'essay';

export interface Question {
  id: string;
  code?: string;
  subject?: string;
  classLevel?: string;
  topic?: string;
  active?: boolean;
  type: QuestionType;
  text: string;
  imageUrl?: string;
  options: string[];
  optionImages?: (string | null)[];
  correctAnswer: string;
  points: number;
  explanation?: string;
}

export interface QuestionSummaryItem {
  id: string;
  rowNumber: number;
  code?: string;
  subject?: string;
  classLevel?: string;
  topic?: string;
  type: QuestionType;
  textPreview: string;
  isTextTruncated: boolean;
  active: boolean;
  points: number;
  hasMedia: boolean;
}

export interface QuestionMediaMetadata {
  slot: string;
  url: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface QuestionDetailResult {
  question: Question;
  canViewAnswerKey: boolean;
  media?: QuestionMediaMetadata[];
}

export interface PaginatedQuestionsResult {
  items: QuestionSummaryItem[];
  total: number;
  totalInExam: number;
  totalPointsInExam: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type ExamStatus = 'draft' | 'published' | 'closed';

export type ExamLifecycleStatus = 'draft' | 'scheduled' | 'ongoing' | 'completed';

export interface SecurityPolicy {
  requireFullscreen: boolean;
  blockShortcuts: boolean;
  maxViolations: number;
  shuffleQuestions: boolean;
  showResultToStudent: boolean;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  targetClasses: string[];
  scheduledDate?: string; // YYYY-MM-DD
  scheduledStartTime?: string; // HH:mm
  token: string;
  durationMinutes: number;
  passingScore: number; // percentage 0-100
  status: ExamStatus;
  createdBy: string; // user id
  teacherName: string;
  questions: Question[];
  questionCount?: number;
  totalPoints?: number;
  attemptCount?: number;
  security: SecurityPolicy;
  createdAt: string;
}

export type ViolationType =
  | 'focus_loss'
  | 'fullscreen_exit'
  | 'shortcut_blocked'
  | 'context_menu'
  | 'camera_blocked';

export interface Violation {
  id: string;
  type: ViolationType;
  detail: string;
  timestamp: string;
}

export type AttemptStatus = 'in_progress' | 'submitted' | 'locked';

export interface ExamAttempt {
  id: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  studentIdentifier: string;
  studentClass: string;
  status: AttemptStatus;
  startedAt: string;
  submittedAt?: string;
  elapsedSeconds: number;
  answers: Record<string, string>;
  flaggedQuestions: string[];
  violations: Violation[];
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  cameraStatus?: 'active' | 'denied' | 'unavailable';
  cameraSnapshot?: string;
}

export interface UserLoginSession {
  userId: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  identifier: string;
  departmentOrClass: string;
  status: 'online' | 'offline';
  loginAt: string;
  lastActiveAt: string;
  deviceInfo: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  target: string;
  severity: 'info' | 'warning' | 'critical';
  timestamp: string;
}

export interface GlobalSecurityConfig {
  enforceFullscreenDefault: boolean;
  defaultMaxViolations: number;
  strictContextMenuBlock: boolean;
  maintenanceMode: boolean;
  maxConcurrentExamSessions?: number;
  apiWriteRateLimitPer10s?: number;
  loginRateLimitPerMin?: number;
  disableCameraSnapshotUpload?: boolean;
  progressSaveIntervalSeconds?: number;
  shedNonEssentialReads?: boolean;
  managedClasses?: string[];
}

export interface TrafficHistoryPoint {
  timestamp: string;
  rps: number;
  avgLatencyMs: number;
  inFlight: number;
}

export interface ServerTrafficTelemetry {
  capturedAt: string;
  uptimeSeconds: number;
  loadLevel: 'normal' | 'elevated' | 'high';
  activeInFlight: number;
  requestsLast10s: number;
  requestsLast60s: number;
  rpsCurrent: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  rateLimitedCount: number;
  rejectedConcurrencyCount: number;
  error5xxCount: number;
  onlineUsers: number;
  inProgressExams: number;
  lockedExams: number;
  memoryRssMb: number;
  memoryHeapUsedMb: number;
  mysqlPoolLimit: number;
  examCacheActive: boolean;
  recentHistory: TrafficHistoryPoint[];
}
