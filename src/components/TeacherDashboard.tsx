import React, { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  FileSpreadsheet,
  LayoutDashboard,
  Plus,
  ShieldAlert,
  Sparkles,
  UserCog,
  X,
} from 'lucide-react';
import {
  Exam,
  ExamAttempt,
  ExamStatus,
  GlobalSecurityConfig,
  PaginatedQuestionsResult,
  Question,
  QuestionDetailResult,
  QuestionType,
  UserAccount,
} from '../types';
import { isExamManageableByUser } from '../utils/classAccess';
import { getExamQuestionCount } from '../utils/questionMeta';
import { getUrlSearchParam, syncUrlViewParams } from '../utils/urlViewSync';
import {
  HeaderNotificationItem,
  QuickSearchItem,
} from './AppHeader';
import { AppSidebarLayout, SidebarGroup } from './AppSidebarLayout';
import {
  ExamOwnershipFilter,
  TeacherExamListPanel,
} from './teacher/TeacherExamListPanel';
import { TeacherOverviewPanel } from './teacher/TeacherOverviewPanel';
import { ViewSkeleton, ViewSkeletonVariant } from './ui/ViewSkeleton';

import type { QuestionBankPage } from './teacher/TeacherQuestionBankEditor';

const loadTeacherQuestionBankEditor = () =>
  import('./teacher/TeacherQuestionBankEditor').then((m) => ({
    default: m.TeacherQuestionBankEditor,
  }));
const loadTeacherProctoringPanel = () =>
  import('./teacher/TeacherProctoringPanel').then((m) => ({
    default: m.TeacherProctoringPanel,
  }));
const loadTeacherAnalyticsPanel = () =>
  import('./teacher/TeacherAnalyticsPanel').then((m) => ({
    default: m.TeacherAnalyticsPanel,
  }));
const loadProfilePage = () =>
  import('./ProfilePage').then((m) => ({ default: m.ProfilePage }));
const loadTeacherAIAssistantPanel = () =>
  import('./teacher/TeacherAIAssistantPanel').then((m) => ({ default: m.TeacherAIAssistantPanel }));

const TeacherQuestionBankEditor = lazy(loadTeacherQuestionBankEditor);
const TeacherProctoringPanel = lazy(loadTeacherProctoringPanel);
const TeacherAnalyticsPanel = lazy(loadTeacherAnalyticsPanel);
const ProfilePage = lazy(loadProfilePage);
const TeacherAIAssistantPanel = lazy(loadTeacherAIAssistantPanel);

interface TeacherDashboardProps {
  currentUser: UserAccount;
  exams: Exam[];
  attempts: ExamAttempt[];
  students?: UserAccount[];
  globalConfig: GlobalSecurityConfig;
  isLoadingData?: boolean;
  onLogout: () => void;
  onFetchMyExams: (force?: boolean) => Promise<Exam[]>;
  onCreateExam: (
    examData: Omit<Exam, 'id' | 'createdAt' | 'createdBy' | 'teacherName' | 'questions'>,
  ) => string;
  onUpdateExam: (
    examId: string,
    patch: Partial<Exam>,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onUpdateExamStatus: (
    examId: string,
    status: ExamStatus,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onDeleteExam: (examId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onAddQuestion: (examId: string, question: Omit<Question, 'id'>) => Promise<void>;
  onUpdateQuestion: (examId: string, question: Question) => Promise<void>;
  onToggleQuestionStatus: (
    examId: string,
    questionId: string,
    active: boolean,
  ) => Promise<void>;
  onDeleteQuestion: (examId: string, questionId: string) => Promise<void>;
  onAddQuestionsBatch: (
    examId: string,
    questions: Omit<Question, 'id'>[],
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
      type?: 'all' | QuestionType;
      status?: 'all' | 'active' | 'inactive';
      force?: boolean;
    },
  ) => Promise<PaginatedQuestionsResult>;
  onFetchQuestionDetail: (
    examId: string,
    questionId: string,
    force?: boolean,
  ) => Promise<QuestionDetailResult | null>;
  onEnsureExamQuestions: (examId: string, force?: boolean) => Promise<Question[]>;
  onDuplicateExam: (sourceExamId: string) => Promise<string>;
  onDeleteAttempt: (attemptId: string) => void;
  onUploadQuestionMedia: (params: {
    examId: string;
    slot: string;
    compressedDataUrl: string;
    previousUrl?: string;
  }) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteQuestionMedia: (examId: string, url?: string | null) => Promise<void>;
  onUpdateProfile: (params: {
    name: string;
    email: string;
    avatarUrl?: string | null;
  }) => Promise<{ ok: true; user: UserAccount } | { ok: false; error: string }>;
  onUpdateTeacherSubjects: (
    additionalSubjects: string[],
  ) => Promise<{ ok: true; additionalSubjects: string[] } | { ok: false; error: string }>;
  onUploadAvatar: (
    compressedDataUrl: string,
  ) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  onDeleteAvatar: () => Promise<{ ok: true } | { ok: false; error: string }>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ ok: true; message: string } | { ok: false; error: string }>;
  canSwitchRole?: boolean;
  onSwitchRole?: (role: 'admin' | 'guru') => void;
}

type TeacherTab =
  | 'overview'
  | 'exams'
  | 'ai_assistant'
  | 'proctoring'
  | 'score_recap'
  | 'question_analysis'
  | 'profile';

export const TeacherDashboard = memo(function TeacherDashboard({
  currentUser,
  exams,
  attempts,
  students = [],
  globalConfig,
  isLoadingData = false,
  onLogout,
  onFetchMyExams,
  onCreateExam,
  onUpdateExam,
  onUpdateExamStatus,
  onDeleteExam,
  onAddQuestion,
  onUpdateQuestion,
  onToggleQuestionStatus,
  onDeleteQuestion,
  onAddQuestionsBatch,
  onCopyQuestionsFromExam,
  onFetchQuestionsPage,
  onFetchQuestionDetail,
  onEnsureExamQuestions,
  onDuplicateExam,
  onDeleteAttempt,
  onUploadQuestionMedia,
  onDeleteQuestionMedia,
  onUpdateProfile,
  onUpdateTeacherSubjects,
  onUploadAvatar,
  onDeleteAvatar,
  onChangePassword,
  canSwitchRole = false,
  onSwitchRole,
}: TeacherDashboardProps) {
  const guruNavKey = `aura_guru_tab_${currentUser.id}`;
  const guruSubKey = `aura_guru_sub_${currentUser.id}`;
  const VALID_TEACHER_TABS: TeacherTab[] = useMemo(
    () => ['overview', 'exams', 'ai_assistant', 'proctoring', 'score_recap', 'question_analysis', 'profile'],
    [],
  );

  const [activeTab, setActiveTabState] = useState<TeacherTab>(() => {
    const urlTab = getUrlSearchParam('tab');
    if (urlTab === 'analytics') return 'score_recap';
    if (
      urlTab === 'overview' ||
      urlTab === 'exams' ||
      urlTab === 'ai_assistant' ||
      urlTab === 'proctoring' ||
      urlTab === 'score_recap' ||
      urlTab === 'question_analysis' ||
      urlTab === 'profile'
    ) {
      return urlTab;
    }
    try {
      const saved = window.sessionStorage.getItem(guruNavKey);
      if (saved === 'analytics') return 'score_recap';
      return saved === 'overview' ||
        saved === 'exams' ||
        saved === 'ai_assistant' ||
        saved === 'proctoring' ||
        saved === 'score_recap' ||
        saved === 'question_analysis' ||
        saved === 'profile'
        ? saved
        : 'overview';
    } catch {
      return 'overview';
    }
  });

  const setActiveTab = useCallback(
    (next: TeacherTab) => {
      setActiveTabState(next);
      try {
        window.sessionStorage.setItem(guruNavKey, next);
      } catch {
        // ignore
      }
    },
    [guruNavKey],
  );

  // Quietly prefetch teacher subview chunks during idle time for instant, flicker-free switches
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const prefetch = () => {
      void loadTeacherQuestionBankEditor();
      void loadTeacherProctoringPanel();
      void loadTeacherAnalyticsPanel();
      void loadTeacherAIAssistantPanel();
      void import('./teacher/TeacherScoreRecapPage');
      void import('./teacher/TeacherQuestionAnalysisPage');
      void loadProfilePage();
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(prefetch, { timeout: 1800 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(prefetch, 1000);
    return () => window.clearTimeout(timer);
  }, []);

  const [examFilter, setExamFilter] = useState<ExamOwnershipFilter>(() => {
    const urlFilter = getUrlSearchParam('filter');
    if (urlFilter === 'all' || urlFilter === 'mine' || urlFilter === 'others') {
      return urlFilter;
    }
    try {
      const raw = window.sessionStorage.getItem(guruSubKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { examFilter?: ExamOwnershipFilter };
        if (
          parsed.examFilter === 'all' ||
          parsed.examFilter === 'mine' ||
          parsed.examFilter === 'others'
        ) {
          return parsed.examFilter;
        }
      }
    } catch {
      // ignore
    }
    return 'all';
  });

  const [editingExamId, setEditingExamId] = useState<string | null>(() => {
    const urlExam = getUrlSearchParam('exam');
    if (urlExam) return urlExam;
    try {
      const raw = window.sessionStorage.getItem(guruSubKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { editingExamId?: string | null };
        if (parsed.editingExamId) return parsed.editingExamId;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [questionBankPage, setQuestionBankPage] = useState<QuestionBankPage>(() => {
    const urlQb = getUrlSearchParam('qb');
    if (urlQb === 'input' || urlQb === 'list') return urlQb;
    try {
      const raw = window.sessionStorage.getItem(guruSubKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { questionBankPage?: QuestionBankPage };
        if (parsed.questionBankPage === 'input' || parsed.questionBankPage === 'list') {
          return parsed.questionBankPage;
        }
      }
    } catch {
      // ignore
    }
    return 'list';
  });

  const [showCreateExamModal, setShowCreateExamModal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const editingExam = useMemo(
    () => exams.find((e) => e.id === editingExamId) ?? null,
    [exams, editingExamId],
  );
  const editingExamTitle = editingExam?.title ?? '';
  const hasEditingExam = Boolean(editingExam);
  const canManageEditingExam = useMemo(
    () => isExamManageableByUser(editingExam, currentUser, globalConfig),
    [editingExam, currentUser, globalConfig],
  );

  // Clear stale editingExamId if the exam no longer exists once exam list finishes loading
  useEffect(() => {
    if (!isLoadingData && exams.length > 0 && editingExamId && !editingExam) {
      setEditingExamId(null);
      setQuestionBankPage('list');
    }
  }, [editingExam, editingExamId, exams.length, isLoadingData]);

  // Synchronize Guru active tab & sub-page into URL and sessionStorage for browser refresh preservation
  useEffect(() => {
    if (!VALID_TEACHER_TABS.includes(activeTab)) return;
    try {
      window.sessionStorage.setItem(guruNavKey, activeTab);
      window.sessionStorage.setItem(
        guruSubKey,
        JSON.stringify({ examFilter, editingExamId, questionBankPage }),
      );
    } catch {
      // ignore
    }
    syncUrlViewParams(
      {
        tab: activeTab,
        filter: activeTab === 'exams' && !editingExamId ? examFilter : null,
        exam: activeTab === 'exams' ? editingExamId : null,
        qb: activeTab === 'exams' && editingExamId ? questionBankPage : null,
      },
      ['tab', 'filter', 'exam', 'qb', 'user', 'monitor', 'role', 'view', 'attempt'],
    );
  }, [
    VALID_TEACHER_TABS,
    activeTab,
    editingExamId,
    examFilter,
    guruNavKey,
    guruSubKey,
    questionBankPage,
  ]);

  const attemptCountByExamId = useMemo(() => {
    const map = new Map<string, number>();
    for (const att of attempts) {
      map.set(att.examId, (map.get(att.examId) ?? 0) + 1);
    }
    for (const ex of exams) {
      if (typeof ex.attemptCount === 'number') {
        map.set(ex.id, Math.max(map.get(ex.id) ?? 0, ex.attemptCount));
      }
    }
    return map;
  }, [attempts, exams]);

  const { myExamsCount, otherExamsCount } = useMemo(() => {
    let mine = 0;
    let others = 0;
    for (const ex of exams) {
      if (ex.createdBy === currentUser.id) mine += 1;
      else others += 1;
    }
    return { myExamsCount: mine, otherExamsCount: others };
  }, [exams, currentUser.id]);

  const lockedAttemptsCount = useMemo(
    () => attempts.filter((a) => a.status === 'locked').length,
    [attempts],
  );

  const editingQuestionCount = getExamQuestionCount(editingExam);

  const handleDuplicateOtherExam = useCallback(
    async (sourceExam: Exam) => {
      const newId = await onDuplicateExam(sourceExam.id);
      if (newId) {
        setExamFilter('mine');
        setEditingExamId(newId);
        setQuestionBankPage('list');
        showToast(`Paket "${sourceExam.title}" berhasil disalin ke Draf Anda.`);
      } else {
        showToast('Gagal menyalin paket: belum ada kelas yang ditugaskan Admin untuk akun Anda.');
      }
    },
    [onDuplicateExam, showToast],
  );

  const handleManageQuestions = useCallback((examId: string) => {
    setEditingExamId(examId);
    setQuestionBankPage('list');
  }, []);

  const handleExamCreated = useCallback(
    (examId: string, classCount: number) => {
      setEditingExamId(examId);
      setQuestionBankPage('input');
      showToast(`Paket ujian baru dibuat untuk ${classCount} kelas.`);
    },
    [showToast],
  );

  const handleBackFromEditor = useCallback(() => {
    setEditingExamId(null);
    setQuestionBankPage('list');
  }, []);

  const handleOpenProfile = useCallback(() => {
    setActiveTab('profile');
    setEditingExamId(null);
  }, [setActiveTab]);

  const handleChangeAnalyticsSection = useCallback(
    (section: 'recap' | 'analysis') => {
      setActiveTab(section === 'analysis' ? 'question_analysis' : 'score_recap');
    },
    [setActiveTab],
  );

  const activeTabLabelMap: Record<TeacherTab, string> = useMemo(
    () => ({
      overview: 'Dashboard Utama',
      exams: hasEditingExam
        ? `${questionBankPage === 'input' ? 'Input Soal' : 'Daftar Soal'}: ${editingExamTitle}`
        : examFilter === 'mine'
          ? 'Ujian Saya'
          : examFilter === 'others'
            ? 'Guru Lain'
            : 'Semua Paket Ujian',
      ai_assistant: 'AI Assistant',
      proctoring: 'Monitoring Peserta',
      score_recap: 'Rekap Nilai',
      question_analysis: 'Analisis Soal',
      profile: 'Profil Saya',
    }),
    [hasEditingExam, editingExamTitle, questionBankPage, examFilter],
  );

  const activeTabCategoryMap: Record<TeacherTab, string> = useMemo(
    () => ({
      overview: 'Utama',
      exams: 'Akademik / Bank Soal',
      ai_assistant: 'Akademik / Bank Soal',
      proctoring: 'Monitoring & Nilai',
      score_recap: 'Monitoring & Nilai',
      question_analysis: 'Monitoring & Nilai',
      profile: 'Pengaturan',
    }),
    [],
  );

  const sidebarGroups: SidebarGroup[] = useMemo(
    () => [
      {
        id: 'guru-utama',
        label: 'Utama',
        items: [
          {
            id: 'overview',
            label: 'Dashboard Utama',
            icon: LayoutDashboard,
            active: activeTab === 'overview',
            onSelect: () => {
              setActiveTab('overview');
              setEditingExamId(null);
            },
          },
        ],
      },
      {
        id: 'guru-akademik',
        label: 'Akademik / Bank Soal',
        items: [
          {
            id: 'exams',
            label: 'Paket Ujian',
            icon: BookOpen,
            active: activeTab === 'exams',
            badge: exams.length,
            badgeTone: 'emerald',
            onSelect: () => {
              setActiveTab('exams');
              setEditingExamId(null);
            },
            subItems: [
              {
                id: 'exams-all',
                label: 'Semua Paket',
                badge: exams.length,
                active: activeTab === 'exams' && !hasEditingExam && examFilter === 'all',
                onSelect: () => {
                  setActiveTab('exams');
                  setEditingExamId(null);
                  setExamFilter('all');
                },
              },
              {
                id: 'exams-mine',
                label: 'Ujian Saya',
                badge: myExamsCount,
                active: activeTab === 'exams' && !hasEditingExam && examFilter === 'mine',
                onSelect: () => {
                  setActiveTab('exams');
                  setEditingExamId(null);
                  setExamFilter('mine');
                },
              },
              {
                id: 'exams-others',
                label: 'Guru Lain',
                badge: otherExamsCount,
                active: activeTab === 'exams' && !hasEditingExam && examFilter === 'others',
                onSelect: () => {
                  setActiveTab('exams');
                  setEditingExamId(null);
                  setExamFilter('others');
                },
              },
              ...(hasEditingExam
                ? [
                    {
                      id: 'qb-list-page',
                      label: 'Daftar Soal',
                      badge: editingQuestionCount,
                      active:
                        activeTab === 'exams' &&
                        (!canManageEditingExam || questionBankPage === 'list'),
                      onSelect: () => {
                        setActiveTab('exams');
                        setQuestionBankPage('list');
                      },
                    },
                    ...(canManageEditingExam
                      ? [
                          {
                            id: 'qb-input-page',
                            label: 'Input Soal Baru',
                            icon: Plus,
                            active: activeTab === 'exams' && questionBankPage === 'input',
                            onSelect: () => {
                              setActiveTab('exams');
                              setQuestionBankPage('input');
                            },
                          },
                        ]
                      : []),
                  ]
                : []),
            ],
          },
          {
            id: 'ai_assistant',
            label: 'AI Assistant',
            icon: Sparkles,
            active: activeTab === 'ai_assistant',
            badge: 'Baru',
            badgeTone: 'blue',
            onSelect: () => {
              setActiveTab('ai_assistant');
              setEditingExamId(null);
            },
          },
        ],
      },
      {
        id: 'guru-monitoring',
        label: 'Monitoring & Nilai',
        items: [
          {
            id: 'proctoring',
            label: 'Monitoring Peserta',
            icon: ShieldAlert,
            active: activeTab === 'proctoring',
            badge: lockedAttemptsCount > 0 ? lockedAttemptsCount : undefined,
            badgeTone: 'red',
            onSelect: () => {
              setActiveTab('proctoring');
              setEditingExamId(null);
            },
          },
          {
            id: 'score_recap',
            label: 'Rekap Nilai',
            icon: FileSpreadsheet,
            active: activeTab === 'score_recap',
            onSelect: () => {
              setActiveTab('score_recap');
              setEditingExamId(null);
            },
          },
          {
            id: 'question_analysis',
            label: 'Analisis Soal',
            icon: BarChart3,
            active: activeTab === 'question_analysis',
            onSelect: () => {
              setActiveTab('question_analysis');
              setEditingExamId(null);
            },
          },
        ],
      },
      {
        id: 'guru-pengaturan',
        label: 'Pengaturan',
        items: [
          {
            id: 'profile',
            label: 'Profil Saya',
            icon: UserCog,
            active: activeTab === 'profile',
            onSelect: () => {
              setActiveTab('profile');
              setEditingExamId(null);
            },
          },
        ],
      },
    ],
    [
      activeTab,
      hasEditingExam,
      canManageEditingExam,
      editingQuestionCount,
      questionBankPage,
      examFilter,
      exams.length,
      lockedAttemptsCount,
      myExamsCount,
      otherExamsCount,
      setActiveTab,
    ],
  );

  const quickSearchItems: QuickSearchItem[] = useMemo(
    () => [
      {
        id: 't-nav-overview',
        label: 'Dashboard Utama',
        description: 'Ringkasan paket ujian & aktivitas peserta terkini',
        category: 'Utama',
        keywords: 'dashboard beranda ringkasan guru',
        icon: LayoutDashboard,
        onSelect: () => {
          setActiveTab('overview');
          setEditingExamId(null);
        },
      },
      {
        id: 't-nav-exams',
        label: 'Daftar Paket Ujian',
        description: `${myExamsCount} ujian milik Anda · ${exams.length} total paket`,
        category: 'Utama',
        keywords: 'ujian paket soal buat baru',
        icon: BookOpen,
        onSelect: () => {
          setActiveTab('exams');
          setEditingExamId(null);
        },
      },
      {
        id: 't-nav-ai-assistant',
        label: 'AI Assistant',
        description: 'Generate, analisis, dan pembahasan soal dengan AI',
        category: 'Akademik',
        keywords: 'ai assistant generate soal hots analisis pembahasan otomatis',
        icon: Sparkles,
        onSelect: () => {
          setActiveTab('ai_assistant');
          setEditingExamId(null);
        },
      },
      {
        id: 't-nav-proctoring',
        label: 'Monitoring Peserta',
        description: `${attempts.length} sesi peserta tercatat`,
        category: 'Akademik',
        keywords: 'monitoring pengawasan proctoring peserta',
        icon: ShieldAlert,
        onSelect: () => {
          setActiveTab('proctoring');
          setEditingExamId(null);
        },
      },
      {
        id: 't-nav-recap',
        label: 'Rekap Nilai',
        description: 'Ringkasan nilai kelas & ekspor laporan',
        category: 'Data',
        keywords: 'rekap nilai kkm rapor excel',
        icon: FileSpreadsheet,
        onSelect: () => {
          setActiveTab('score_recap');
          setEditingExamId(null);
        },
      },
      {
        id: 't-nav-analysis',
        label: 'Analisis Soal',
        description: 'Tingkat kesukaran & sebaran jawaban',
        category: 'Data',
        keywords: 'analisis soal butir statistik',
        icon: BarChart3,
        onSelect: () => {
          setActiveTab('question_analysis');
          setEditingExamId(null);
        },
      },
      {
        id: 't-nav-profile',
        label: 'Profil Saya',
        description: 'Informasi akun & mata pelajaran pengampu',
        category: 'Pengaturan',
        keywords: 'profil akun mapel sandi',
        icon: UserCog,
        onSelect: () => {
          setActiveTab('profile');
          setEditingExamId(null);
        },
      },
      ...exams.slice(0, 8).map((exam) => ({
        id: `t-exam-${exam.id}`,
        label: exam.title,
        description: `${exam.subject} · ${getExamQuestionCount(exam)} soal`,
        category: 'Paket Ujian',
        keywords: `${exam.subject} ${exam.token}`,
        icon: BookOpen,
        onSelect: () => {
          setActiveTab('exams');
          setEditingExamId(exam.id);
          setQuestionBankPage('list');
        },
      })),
    ],
    [attempts.length, exams, myExamsCount, setActiveTab],
  );

  const notifications: HeaderNotificationItem[] = useMemo(() => {
    const items: HeaderNotificationItem[] = [];
    for (const att of attempts.filter((a) => a.status === 'locked').slice(0, 4)) {
      items.push({
        id: `t-locked-${att.id}`,
        title: `Peserta Terkunci: ${att.studentName}`,
        detail: `${att.examTitle} · ${att.violations.length}x pelanggaran`,
        tone: 'critical',
        onClick: () => {
          setActiveTab('proctoring');
          setEditingExamId(null);
        },
      });
    }
    for (const ex of exams
      .filter((e) => e.createdBy === currentUser.id && getExamQuestionCount(e) === 0)
      .slice(0, 2)) {
      items.push({
        id: `t-empty-q-${ex.id}`,
        title: `Belum Ada Soal: ${ex.title}`,
        detail: `Tambahkan butir soal agar paket ${ex.subject} siap diterbitkan.`,
        tone: 'warning',
        onClick: () => {
          setActiveTab('exams');
          setEditingExamId(ex.id);
          setQuestionBankPage('input');
        },
      });
    }
    return items;
  }, [attempts, currentUser.id, exams, setActiveTab]);

  const teacherPageKey =
    activeTab === 'exams' && editingExam
      ? `exam-editor-${editingExam.id}`
      : activeTab === 'exams'
        ? `exams-${examFilter}`
        : activeTab === 'score_recap' || activeTab === 'question_analysis'
          ? 'analytics'
          : activeTab;

  const teacherSkeletonVariant: ViewSkeletonVariant =
    activeTab === 'overview'
      ? 'dashboard'
      : activeTab === 'profile'
        ? 'form'
        : activeTab === 'ai_assistant'
          ? 'cards'
        : activeTab === 'exams' && !editingExam
          ? 'cards'
          : activeTab === 'exams' && editingExam
            ? 'questions'
            : 'table';

  const handleNavigateOverviewExams = useCallback(
    (filter: ExamOwnershipFilter = 'all') => {
      setActiveTab('exams');
      setEditingExamId(null);
      setExamFilter(filter);
    },
    [setActiveTab],
  );

  const handleNavigateOverviewProctoring = useCallback(() => {
    setActiveTab('proctoring');
    setEditingExamId(null);
  }, [setActiveTab]);

  const handleNavigateOverviewScoreRecap = useCallback(() => {
    setActiveTab('score_recap');
    setEditingExamId(null);
  }, [setActiveTab]);

  const handleManageFromOverview = useCallback(
    (examId: string) => {
      setActiveTab('exams');
      setEditingExamId(examId);
      setQuestionBankPage('list');
    },
    [setActiveTab],
  );

  const mobileNavItems = useMemo(() => [
    {
      id: 'overview',
      label: 'Ringkasan',
      icon: BarChart3,
      active: activeTab === 'overview',
      onClick: () => setActiveTab('overview'),
    },
    {
      id: 'exams',
      label: 'Paket Ujian',
      icon: BookOpen,
      active: activeTab === 'exams',
      onClick: () => {
        setEditingExamId(null);
        setQuestionBankPage('list');
        setActiveTab('exams');
      },
    },
    {
      id: 'score_recap',
      label: 'Nilai',
      icon: FileSpreadsheet,
      active: activeTab === 'score_recap' || activeTab === 'question_analysis',
      onClick: () => setActiveTab('score_recap'),
    },
    {
      id: 'profile',
      label: 'Profil',
      icon: UserCog,
      active: activeTab === 'profile',
      onClick: () => setActiveTab('profile'),
    },
  ], [activeTab, setActiveTab]);

  return (
    <AppSidebarLayout
      user={currentUser}
      subtitle="Ruang Kerja Guru — Manajemen Ujian, Bank Soal & Pengawasan"
      activeMenuLabel={activeTabLabelMap[activeTab]}
      breadcrumbCategory={activeTabCategoryMap[activeTab]}
      groups={sidebarGroups}
      onLogout={onLogout}
      onOpenProfile={handleOpenProfile}
      quickSearchItems={quickSearchItems}
      notifications={notifications}
      canSwitchRole={canSwitchRole}
      onSwitchRole={onSwitchRole}
      pageKey={teacherPageKey}
      isPageLoading={isLoadingData}
      isContentLoading={isLoadingData}
      skeletonVariant={teacherSkeletonVariant}
      mobileNavItems={mobileNavItems}
      mobileNavAccent="emerald"
      topSlot={
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              key="teacher-toast"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="p-3.5 rounded-xl bg-emerald-900 border border-emerald-700/30 text-white text-xs font-bold flex items-center justify-between shadow-lg shadow-slate-900/15 print:hidden"
            >
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                {toastMessage}
              </span>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                aria-label="Tutup notifikasi"
                className="text-emerald-200 hover:text-white p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      }
    >
      {activeTab === 'overview' && (
        <TeacherOverviewPanel
          currentUser={currentUser}
          exams={exams}
          attempts={attempts}
          students={students}
          onNavigateExams={handleNavigateOverviewExams}
          onNavigateProctoring={handleNavigateOverviewProctoring}
          onNavigateScoreRecap={handleNavigateOverviewScoreRecap}
          onManageQuestions={handleManageFromOverview}
        />
      )}

      {activeTab === 'exams' && !editingExam && !(editingExamId && isLoadingData) && (
        <TeacherExamListPanel
          currentUser={currentUser}
          exams={exams}
          attemptCountByExamId={attemptCountByExamId}
          myExamsCount={myExamsCount}
          otherExamsCount={otherExamsCount}
          examFilter={examFilter}
          showCreateExamModal={showCreateExamModal}
          globalConfig={globalConfig}
          isLoading={isLoadingData}
          onFetchMyExams={onFetchMyExams}
          onUpdateTeacherSubjects={onUpdateTeacherSubjects}
          onSetExamFilter={setExamFilter}
          onSetShowCreateExamModal={setShowCreateExamModal}
          onManageQuestions={handleManageQuestions}
          onDuplicateOtherExam={handleDuplicateOtherExam}
          onCreateExam={onCreateExam}
          onExamCreated={handleExamCreated}
          onUpdateExam={onUpdateExam}
          onUpdateExamStatus={onUpdateExamStatus}
          onDeleteExam={onDeleteExam}
          onShowToast={showToast}
        />
      )}

      <Suspense
        fallback={
          <ViewSkeleton fullScreen={false} immediate variant={teacherSkeletonVariant} />
        }
      >
        {activeTab === 'ai_assistant' && (
          <TeacherAIAssistantPanel
            exams={exams}
            currentUser={currentUser}
            globalConfig={globalConfig}
            onAddQuestionsBatch={onAddQuestionsBatch}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'exams' && editingExam && (
          <TeacherQuestionBankEditor
            currentUserId={currentUser.id}
            currentUserRole={currentUser.role}
            currentUserAssignedClasses={currentUser.assignedClasses}
            globalConfig={globalConfig}
            editingExam={editingExam}
            attemptCount={attemptCountByExamId.get(editingExam.id) ?? editingExam.attemptCount ?? 0}
            allExams={exams}
            activePage={questionBankPage}
            isLoading={isLoadingData}
            onChangePage={setQuestionBankPage}
            onBack={handleBackFromEditor}
            onDuplicateOtherExam={handleDuplicateOtherExam}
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

        {activeTab === 'exams' && !editingExam && editingExamId && isLoadingData && (
          <ViewSkeleton fullScreen={false} variant="questions" immediate />
        )}

        {activeTab === 'proctoring' && (
          <TeacherProctoringPanel
            currentUserId={currentUser.id}
            currentUserRole={currentUser.role}
            exams={exams}
            attempts={attempts}
            isLoading={isLoadingData}
            onDeleteAttempt={onDeleteAttempt}
          />
        )}

        {(activeTab === 'score_recap' || activeTab === 'question_analysis') && (
          <TeacherAnalyticsPanel
            currentUserId={currentUser.id}
            currentUserRole={currentUser.role}
            exams={exams}
            attempts={attempts}
            isLoading={isLoadingData}
            activeSection={activeTab === 'question_analysis' ? 'analysis' : 'recap'}
            onChangeSection={handleChangeAnalyticsSection}
            onEnsureExamQuestions={onEnsureExamQuestions}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'profile' && (
          <ProfilePage
            user={currentUser}
            onUpdateProfile={onUpdateProfile}
            onUpdateTeacherSubjects={onUpdateTeacherSubjects}
            onUploadAvatar={onUploadAvatar}
            onDeleteAvatar={onDeleteAvatar}
            onChangePassword={onChangePassword}
          />
        )}
      </Suspense>
    </AppSidebarLayout>
  );
});
