import {
  Exam,
  ExamAttempt,
  UserAccount,
  UserLoginSession,
} from '../../types';

export type AdminTab =
  | 'overview'
  | 'student_monitor'
  | 'session_reset'
  | 'score_recap'
  | 'question_analysis'
  | 'traffic'
  | 'users'
  | 'user_edit'
  | 'security'
  | 'audit'
  | 'database'
  | 'profile';

export type StudentMonitorFilter = 'all' | 'logged_in' | 'in_exam';

export interface StudentActivityItem {
  student: UserAccount;
  session: UserLoginSession | null;
  attempt: ExamAttempt | null;
  exam: Exam | null;
  isInExam: boolean;
  hasLoggedIn: boolean;
  isOnline: boolean;
}

export interface AdminStatsSummary {
  activeUsers: number;
  publishedExams: number;
  draftExamsCount: number;
  closedExamsCount: number;
  totalQuestionsCount: number;
  managedClassesCount: number;
  lockedAttempts: ExamAttempt[];
  inProgressAttemptsCount: number;
  submittedAttemptsCount: number;
  totalViolations: number;
  guruCount: number;
  siswaCount: number;
  onlineStudentsCount: number;
}

export interface StudentMonitorStats {
  totalStudents: number;
  loggedInStudents: number;
  onlineStudents: number;
  inExamStudents: number;
  cameraActiveCount: number;
}
