/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ForcePasswordResetGate } from './components/ForcePasswordResetGate';
import { LoginView } from './components/LoginView';

import { PageTransition } from './components/ui/PageTransition';
import { ViewSkeleton } from './components/ui/ViewSkeleton';
import { useExamStore } from './store/useExamStore';
import { Exam } from './types';
import { clearAllScrollPositions } from './utils/scrollRestoration';
import {
  clearUrlViewParams,
  getUrlSearchParam,
  syncUrlViewParams,
} from './utils/urlViewSync';

const loadAdminDashboard = () =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }));
const loadTeacherDashboard = () =>
  import('./components/TeacherDashboard').then((m) => ({ default: m.TeacherDashboard }));
const loadStudentDashboard = () =>
  import('./components/StudentDashboard').then((m) => ({ default: m.StudentDashboard }));
const loadExamRunner = () =>
  import('./components/ExamRunner').then((m) => ({ default: m.ExamRunner }));
const loadExamResultView = () =>
  import('./components/ExamResultView').then((m) => ({ default: m.ExamResultView }));

const AdminDashboard = lazy(loadAdminDashboard);
const TeacherDashboard = lazy(loadTeacherDashboard);
const StudentDashboard = lazy(loadStudentDashboard);
const ExamRunner = lazy(loadExamRunner);
const ExamResultView = lazy(loadExamResultView);

export default function App() {
  const store = useExamStore();
  const {
    currentUser,
    state,
    logout,
    startOrResumeAttempt,
    submitAttempt,
  } = store;

  const [activeExamId, setActiveExamId] = useState<string | null>(() => {
    const fromUrl = getUrlSearchParam('exam');
    if (fromUrl) return fromUrl;
    return null;
  });
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(() => {
    const fromUrl = getUrlSearchParam('attempt');
    if (fromUrl) return fromUrl;
    return null;
  });
  const [studentView, setStudentView] = useState<'dashboard' | 'running' | 'result'>(() => {
    const fromUrl = getUrlSearchParam('view');
    if (fromUrl === 'running' || fromUrl === 'result') return fromUrl;
    return 'dashboard';
  });
  const [launchError, setLaunchError] = useState<string | null>(null);

  const isBootstrappingShell = store.isBootstrapping;

  // Restore student view from sessionStorage when user session resolves and URL had no explicit student view
  useEffect(() => {
    if (isBootstrappingShell || currentUser?.role !== 'siswa') return;
    const urlView = getUrlSearchParam('view');
    if (urlView === 'running' || urlView === 'result') {
      const urlExam = getUrlSearchParam('exam');
      const urlAttempt = getUrlSearchParam('attempt');
      if (urlExam && urlAttempt) {
        setStudentView(urlView);
        setActiveExamId(urlExam);
        setActiveAttemptId(urlAttempt);
        return;
      }
    }
    try {
      const raw = window.sessionStorage.getItem(`aura_student_view_${currentUser.id}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        view?: 'dashboard' | 'running' | 'result';
        examId?: string | null;
        attemptId?: string | null;
      };
      if (
        (parsed.view === 'running' || parsed.view === 'result') &&
        parsed.examId &&
        parsed.attemptId
      ) {
        setStudentView(parsed.view);
        setActiveExamId(parsed.examId);
        setActiveAttemptId(parsed.attemptId);
      }
    } catch {
      // ignore storage errors
    }
  }, [currentUser?.id, currentUser?.role, isBootstrappingShell]);

  // Keep student URL & sessionStorage synced while student is logged in
  useEffect(() => {
    if (isBootstrappingShell || currentUser?.role !== 'siswa') return;
    if (studentView !== 'dashboard' && activeExamId && activeAttemptId) {
      syncUrlViewParams(
        { view: studentView, exam: activeExamId, attempt: activeAttemptId },
        ['view', 'exam', 'attempt', 'tab', 'filter', 'qb', 'user', 'monitor', 'role'],
      );
      try {
        window.sessionStorage.setItem(
          `aura_student_view_${currentUser.id}`,
          JSON.stringify({ view: studentView, examId: activeExamId, attemptId: activeAttemptId }),
        );
      } catch {
        // ignore
      }
    } else {
      syncUrlViewParams(
        { view: 'dashboard' },
        ['view', 'exam', 'attempt', 'tab', 'filter', 'qb', 'user', 'monitor', 'role'],
      );
      try {
        window.sessionStorage.removeItem(`aura_student_view_${currentUser.id}`);
      } catch {
        // ignore
      }
    }
  }, [activeAttemptId, activeExamId, currentUser?.id, currentUser?.role, isBootstrappingShell, studentView]);

  // Clear URL view params when returning to LoginView
  useEffect(() => {
    if (!isBootstrappingShell && !currentUser) {
      clearUrlViewParams();
    }
  }, [currentUser, isBootstrappingShell]);

  // Preload ExamRunner and ExamResultView during browser idle time for student accounts
  // so entering/finishing an exam transitions seamlessly without skeleton flicker.
  useEffect(() => {
    if (currentUser?.role !== 'siswa' || studentView !== 'dashboard') return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const prefetch = () => {
      void loadExamRunner();
      void loadExamResultView();
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(prefetch, { timeout: 1500 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(prefetch, 900);
    return () => window.clearTimeout(timer);
  }, [currentUser?.role, studentView]);

  const handleLogout = useCallback(() => {
    const leavingUserId = currentUser?.id;
    setActiveExamId(null);
    setActiveAttemptId(null);
    setLaunchError(null);
    setStudentView('dashboard');
    if (leavingUserId) {
      try {
        window.sessionStorage.removeItem(`aura_student_view_${leavingUserId}`);
        window.sessionStorage.removeItem(`aura_admin_tab_${leavingUserId}`);
        window.sessionStorage.removeItem(`aura_admin_sub_${leavingUserId}`);
        window.sessionStorage.removeItem(`aura_guru_tab_${leavingUserId}`);
        window.sessionStorage.removeItem(`aura_guru_sub_${leavingUserId}`);
      } catch {
        // ignore
      }
    }
    clearUrlViewParams();
    clearAllScrollPositions();
    logout();
  }, [currentUser?.id, logout]);

  const handleLaunchExam = useCallback(
    async (exam: Exam) => {
      if (!currentUser) return;
      setLaunchError(null);
      const res = await startOrResumeAttempt(exam, currentUser);
      if ('error' in res) {
        setLaunchError(res.error);
        return;
      }
      setActiveExamId(exam.id);
      setActiveAttemptId(res.attempt.id);
      setStudentView('running');
    },
    [currentUser, startOrResumeAttempt],
  );

  const handleSubmitExam = useCallback(
    async (
      attemptId: string,
      exam: Exam,
      answers: Record<string, string>,
      flaggedQuestions: string[],
      elapsedSeconds: number,
      options?: { submissionReason?: 'manual' | 'timeout' },
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const res = await submitAttempt(
        attemptId,
        exam,
        answers,
        flaggedQuestions,
        elapsedSeconds,
        options,
      );
      if (res.ok) {
        setStudentView('result');
      }
      return res;
    },
    [submitAttempt],
  );

  const handleReturnFromExam = useCallback(() => {
    setActiveExamId(null);
    setActiveAttemptId(null);
    setLaunchError(null);
    setStudentView('dashboard');
  }, []);

  const activeExam = useMemo(
    () => state.exams.find((e) => e.id === activeExamId) ?? null,
    [state.exams, activeExamId],
  );
  const activeAttempt = useMemo(
    () => state.attempts.find((a) => a.id === activeAttemptId) ?? null,
    [state.attempts, activeAttemptId],
  );
  const publishedExamsCount = useMemo(
    () => state.exams.filter((e) => e.status === 'published').length,
    [state.exams],
  );

  const bootstrapRoleHint = currentUser?.role ?? store.sessionRoleHint;

  const viewKey = isBootstrappingShell
    ? bootstrapRoleHint
      ? 'bootstrapping-dashboard'
      : 'bootstrapping-login'
    : !currentUser
      ? 'login'
      : currentUser.role === 'admin'
        ? 'admin'
        : currentUser.role === 'guru'
          ? 'guru'
          : studentView === 'running' && activeExam && activeAttempt
            ? `exam-running-${activeAttempt.id}`
            : studentView === 'result' && activeExam && activeAttempt
              ? `exam-result-${activeAttempt.id}`
              : 'siswa-dashboard';

  const rootScrollKey = isBootstrappingShell
    ? bootstrapRoleHint
      ? 'root:bootstrapping-dashboard'
      : 'root:bootstrapping-login'
    : !currentUser
      ? 'root:login'
      : currentUser.role === 'siswa' && viewKey === 'siswa-dashboard'
        ? `root:siswa:${currentUser.id}`
        : `root:${viewKey}`;

  const shouldRestoreRootScroll = viewKey === 'siswa-dashboard';

  return (
    <MotionConfig reducedMotion="user">
      <div className="w-full max-w-full min-w-0 overflow-x-clip antialiased text-slate-900">
        {currentUser && store.dbStatus.mode === 'error' && !isBootstrappingShell && (
          <div className="fixed bottom-20 sm:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg shadow-slate-900/20 border border-slate-700 flex items-center justify-between gap-3">
            <p className="text-xs font-medium leading-relaxed min-w-0">
              Koneksi ke server terputus. Perubahan belum tersimpan akan dicoba ulang setelah tersambung.
            </p>
            <button
              type="button"
              onClick={() => void store.syncFromMysql(true)}
              disabled={store.isRefreshing}
              className="shrink-0 min-h-[32px] px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 disabled:opacity-60 text-xs font-semibold"
            >
              {store.isRefreshing ? 'Menghubungkan...' : 'Sambungkan Ulang'}
            </button>
          </div>
        )}
        <AnimatePresence>
          {launchError && (
            <motion.div
              key="launch-error-toast"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="fixed top-4 right-4 z-50 max-w-md bg-rose-600 text-white px-4 py-3 rounded-xl border border-rose-700/30 shadow-lg shadow-slate-900/15 flex items-start gap-3"
            >
              <span className="text-xs font-semibold leading-relaxed flex-1">{launchError}</span>
              <button
                type="button"
                onClick={() => setLaunchError(null)}
                className="text-xs font-bold bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg min-h-[32px]"
              >
                Tutup
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <PageTransition
          transitionKey={viewKey}
          scrollKey={rootScrollKey}
          restoreScroll={shouldRestoreRootScroll}
          rootShell
        >
          {isBootstrappingShell ? (
            bootstrapRoleHint ? (
              <ViewSkeleton
                immediate
                withShell={bootstrapRoleHint === 'admin' || bootstrapRoleHint === 'guru'}
                role={bootstrapRoleHint}
                variant="dashboard"
                label="Memverifikasi sesi & koneksi..."
              />
            ) : (
              <LoginView
                activeExamsCount={publishedExamsCount}
                globalConfig={state.globalConfig}
                dbStatus={store.dbStatus}
                onLoginWithCredentials={store.loginWithCredentials}
                onRetryConnection={() => store.syncFromMysql(true)}
              />
            )
          ) : !currentUser ? (
            <LoginView
              activeExamsCount={publishedExamsCount}
              globalConfig={state.globalConfig}
              dbStatus={store.dbStatus}
              onLoginWithCredentials={store.loginWithCredentials}
              onRetryConnection={() => store.syncFromMysql(true)}
            />
          ) : store.isSessionLoading ? (
            <ViewSkeleton
              immediate
              withShell={currentUser.role === 'admin' || currentUser.role === 'guru'}
              role={currentUser.role}
              variant="dashboard"
              label="Menyiapkan data portal..."
            />
          ) : currentUser.mustChangePassword ? (
            <ForcePasswordResetGate
              user={currentUser}
              onCompletePasswordReset={store.completeFirstLoginPasswordChange}
              onLogout={handleLogout}
            />
          ) : (
            <Suspense
              fallback={
                <ViewSkeleton
                  immediate
                  withShell={currentUser.role === 'admin' || currentUser.role === 'guru'}
                  role={currentUser.role}
                  variant="dashboard"
                  label="Memuat halaman..."
                />
              }
            >
              {currentUser.role === 'admin' && (
                <AdminDashboard
                  currentUser={currentUser}
                  users={state.users}
                  exams={state.exams}
                  attempts={state.attempts}
                  auditLogs={state.auditLogs}
                  userSessions={state.userSessions}
                  globalConfig={state.globalConfig}
                  dbStatus={store.dbStatus}
                  isRefreshing={store.isRefreshing}
                  isLoadingData={store.isSessionLoading || store.isBootstrapping}
                  onSyncMysql={store.syncFromMysql}
                  onLogout={handleLogout}
                  onCreateUser={store.createUser}
                  onCreateUsersBatch={store.createUsersBatch}
                  onUpdateTeacherAssignedClasses={store.updateTeacherAssignedClasses}
                  onToggleUserActive={store.toggleUserActive}
                  onDeleteUser={store.deleteUser}
                  onUpdateExam={store.updateExam}
                  onUpdateExamStatus={store.updateExamStatus}
                  onAddQuestion={store.addQuestionToExam}
                  onUpdateQuestion={store.updateQuestionInExam}
                  onToggleQuestionStatus={store.toggleQuestionStatus}
                  onDeleteQuestion={store.deleteQuestionFromExam}
                  onAddQuestionsBatch={store.addQuestionsBatchToExam}
                  onCopyQuestionsFromExam={store.copyQuestionsFromExam}
                  onFetchQuestionsPage={store.fetchQuestionsPage}
                  onFetchQuestionDetail={store.fetchQuestionDetail}
                  onEnsureExamQuestions={store.ensureExamQuestionsLoaded}
                  onUploadQuestionMedia={store.uploadQuestionMedia}
                  onDeleteQuestionMedia={store.deleteQuestionMedia}
                  onUpdateGlobalConfig={store.updateGlobalConfig}
                  onUnlockAttempt={store.unlockAttempt}
                  onDownloadBackupJson={store.downloadBackupJson}
                  onDownloadBackupSql={store.downloadBackupSql}
                  onRestoreBackup={store.restoreFromBackup}
                  onFetchTrafficTelemetry={store.fetchTrafficTelemetry}
                  onUpdateProfile={store.updateOwnProfile}
                  onUploadAvatar={store.uploadProfileAvatar}
                  onDeleteAvatar={store.deleteProfileAvatar}
                  onChangePassword={store.changeOwnPassword}
                  onFetchAdminUsers={store.fetchAdminUsers}
                  onFetchAdminUserDetail={store.fetchAdminUserDetail}
                  onAdminUpdateUser={store.adminUpdateUser}
                  onAdminResetUserPassword={store.adminResetUserPassword}
                  onAdminUnlockUserRateLimit={store.adminUnlockUserRateLimit}
                  onAdminResetUserSessions={store.adminResetUserSessions}
                />
              )}

              {currentUser.role === 'guru' && (
                <TeacherDashboard
                  currentUser={currentUser}
                  exams={state.exams}
                  attempts={state.attempts}
                  students={state.users.filter((u) => u.role === 'siswa')}
                  globalConfig={state.globalConfig}
                  isLoadingData={store.isSessionLoading || store.isBootstrapping}
                  onLogout={handleLogout}
                  onFetchMyExams={store.fetchMyExams}
                  onCreateExam={store.createExam}
                  onUpdateExam={store.updateExam}
                  onUpdateExamStatus={store.updateExamStatus}
                  onDeleteExam={store.deleteExam}
                  onAddQuestion={store.addQuestionToExam}
                  onUpdateQuestion={store.updateQuestionInExam}
                  onToggleQuestionStatus={store.toggleQuestionStatus}
                  onDeleteQuestion={store.deleteQuestionFromExam}
                  onAddQuestionsBatch={store.addQuestionsBatchToExam}
                  onCopyQuestionsFromExam={store.copyQuestionsFromExam}
                  onFetchQuestionsPage={store.fetchQuestionsPage}
                  onFetchQuestionDetail={store.fetchQuestionDetail}
                  onEnsureExamQuestions={store.ensureExamQuestionsLoaded}
                  onDuplicateExam={store.duplicateExamForTeacher}
                  onDeleteAttempt={store.deleteAttempt}
                  onUploadQuestionMedia={store.uploadQuestionMedia}
                  onDeleteQuestionMedia={store.deleteQuestionMedia}
                  onUpdateProfile={store.updateOwnProfile}
                  onUpdateTeacherSubjects={store.updateTeacherSubjects}
                  onUploadAvatar={store.uploadProfileAvatar}
                  onDeleteAvatar={store.deleteProfileAvatar}
                  onChangePassword={store.changeOwnPassword}
                />
              )}

              {currentUser.role === 'siswa' &&
                studentView === 'running' &&
                activeExam &&
                activeAttempt && (
                  <ExamRunner
                    exam={activeExam}
                    attempt={activeAttempt}
                    globalConfig={state.globalConfig}
                    onSaveProgress={store.updateAttemptProgress}
                    onUpdateCamera={store.updateAttemptCamera}
                    onRecordViolation={store.recordViolationOnAttempt}
                    onSubmitExam={handleSubmitExam}
                    onExitToDashboard={handleReturnFromExam}
                  />
                )}

              {currentUser.role === 'siswa' &&
                studentView === 'result' &&
                activeExam &&
                activeAttempt && (
                  <ExamResultView
                    exam={activeExam}
                    attempt={activeAttempt}
                    onReturnToDashboard={handleReturnFromExam}
                  />
                )}

              {currentUser.role === 'siswa' &&
                (studentView === 'dashboard' || !activeExam || !activeAttempt) && (
                  <StudentDashboard
                    currentUser={currentUser}
                    exams={state.exams}
                    attempts={state.attempts}
                    isLoadingData={store.isSessionLoading || store.isBootstrapping}
                    onLogout={handleLogout}
                    onLaunchExam={handleLaunchExam}
                  />
                )}
            </Suspense>
          )}
        </PageTransition>
      </div>
    </MotionConfig>
  );
}
