import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  FileText,
  Layers,
  Loader2,
  Lock,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { generateExamToken } from '../../store/useExamStore';
import {
  Exam,
  ExamLifecycleStatus,
  ExamStatus,
  GlobalSecurityConfig,
  UserAccount,
} from '../../types';
import { getUserAllowedExamClasses } from '../../utils/classAccess';
import {
  EXAM_LIFECYCLE_META,
  formatExamScheduleLabel,
  getDefaultTodayDate,
  getExamDeletePolicy,
  getExamEditPolicy,
  getExamLifecycleStatus,
  getTeacherSubjects,
  normalizeSubjectName,
} from '../../utils/examSchedule';
import { getExamQuestionCount, getExamTotalPoints } from '../../utils/questionMeta';
import { MultiClassSelector } from '../MultiClassSelector';
import { AnimatedDropdown, DropdownOption } from '../ui/AnimatedDropdown';
import { AnimatedModal } from '../ui/AnimatedModal';
import { PaginationBar } from '../ui/PaginationBar';
import {
  PastelStatusPill,
  TableStatusBadge,
} from '../ui/ResponsiveDataTable';
import { TextTooltip } from '../ui/TextTooltip';
import { TableSkeleton } from '../ui/ViewSkeleton';

export type ExamOwnershipFilter = 'all' | 'mine' | 'others';
export type ExamLifecycleFilter = 'all' | ExamLifecycleStatus;

function formatCreatedDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface SubjectSelectorBlockProps {
  currentUser: UserAccount;
  selectedSubject: string;
  extraSubject?: string;
  disabled?: boolean;
  onSelectSubject: (subject: string) => void;
  onUpdateTeacherSubjects: (
    additionalSubjects: string[],
  ) => Promise<{ ok: true; additionalSubjects: string[] } | { ok: false; error: string }>;
}

const SubjectSelectorBlock = memo(function SubjectSelectorBlock({
  currentUser,
  selectedSubject,
  extraSubject,
  disabled = false,
  onSelectSubject,
  onUpdateTeacherSubjects,
}: SubjectSelectorBlockProps) {
  const [showAddInput, setShowAddInput] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const { primarySubject, additionalSubjects, allSubjects } = useMemo(
    () => getTeacherSubjects(currentUser, extraSubject),
    [currentUser, extraSubject],
  );

  const handleAddSubject = async () => {
    if (saving || disabled) return;
    setErrorText(null);
    const clean = normalizeSubjectName(newSubject);
    if (clean.length < 2) {
      setErrorText('Nama mata pelajaran minimal 2 karakter.');
      return;
    }
    const existing = allSubjects.find((s) => s.toLowerCase() === clean.toLowerCase());
    if (existing) {
      onSelectSubject(existing);
      setNewSubject('');
      setShowAddInput(false);
      return;
    }
    if (additionalSubjects.length >= 10) {
      setErrorText('Maksimal 10 mata pelajaran tambahan.');
      return;
    }
    setSaving(true);
    try {
      const res = await onUpdateTeacherSubjects([...additionalSubjects, clean]);
      if (res.ok === false) {
        setErrorText('error' in res ? res.error : 'Gagal menambahkan mata pelajaran.');
        return;
      }
      onSelectSubject(clean);
      setNewSubject('');
      setShowAddInput(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-bold text-slate-700">Mata Pelajaran</label>
        {!disabled && (
          <button
            type="button"
            onClick={() => {
              setShowAddInput((v) => !v);
              setErrorText(null);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            <span>{showAddInput ? 'Tutup Input' : 'Tambah Mata Pelajaran'}</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {allSubjects.map((subj) => {
          const isSelected = subj.toLowerCase() === selectedSubject.trim().toLowerCase();
          const isPrimary = subj.toLowerCase() === primarySubject.toLowerCase();
          return (
            <button
              key={`subj-opt-${subj}`}
              type="button"
              disabled={disabled}
              onClick={() => onSelectSubject(subj)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                isSelected
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span>{subj}</span>
              {isPrimary && (
                <span
                  className={`ml-1.5 text-[10px] font-semibold ${
                    isSelected ? 'text-emerald-100' : 'text-slate-400'
                  }`}
                >
                  (Utama)
                </span>
              )}
            </button>
          );
        })}
      </div>

      {showAddInput && !disabled && (
        <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-2">
          <p className="text-[11px] text-emerald-900 font-medium">
            Tambahkan mata pelajaran baru jika Anda mengajar dua mata pelajaran atau lebih:
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              value={newSubject}
              maxLength={80}
              onChange={(e) => setNewSubject(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddSubject();
                }
              }}
              placeholder="Contoh: Pemrograman Web"
              className="flex-1 min-h-[38px] px-3 py-2 rounded-lg border border-emerald-200 bg-white text-xs text-slate-900 focus:border-emerald-600 outline-none"
            />
            <button
              type="button"
              disabled={saving || !newSubject.trim()}
              aria-busy={saving}
              onClick={() => void handleAddSubject()}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-bold whitespace-nowrap"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>Simpan</span>
            </button>
          </div>
          {errorText && <p className="text-[11px] font-semibold text-red-600">{errorText}</p>}
        </div>
      )}
    </div>
  );
});

function getExamStatusBadge(
  exam: Exam,
  now: Date,
): TableStatusBadge {
  const lifecycle = getExamLifecycleStatus(exam, now);
  const meta = EXAM_LIFECYCLE_META[lifecycle];
  const tone: TableStatusBadge['tone'] =
    lifecycle === 'completed'
      ? 'emerald'
      : lifecycle === 'ongoing'
        ? 'sky'
        : lifecycle === 'scheduled'
          ? 'amber'
          : 'slate';
  return { label: meta.label, tone };
}

interface ExamDetailModalProps {
  open: boolean;
  exam: Exam | null;
  currentUser: UserAccount;
  globalConfig: GlobalSecurityConfig;
  now: Date;
  submissionCount: number;
  onClose: () => void;
  onEditExam: (exam: Exam) => void;
  onManageQuestions: (examId: string) => void;
  onUpdateStatus: (examId: string, status: ExamStatus) => void;
  onRequestDeleteExam: (exam: Exam) => void;
}

const ExamDetailModal = memo(function ExamDetailModal({
  open,
  exam,
  currentUser,
  globalConfig,
  now,
  submissionCount,
  onClose,
  onEditExam,
  onManageQuestions,
  onUpdateStatus,
  onRequestDeleteExam,
}: ExamDetailModalProps) {
  const [copiedToken, setCopiedToken] = useState(false);

  if (!exam) return null;

  const effectiveAttemptCount = Math.max(submissionCount, exam.attemptCount ?? 0);
  const editPolicy = getExamEditPolicy(exam, currentUser, effectiveAttemptCount, globalConfig, now);
  const deletePolicy = getExamDeletePolicy(
    exam,
    currentUser,
    effectiveAttemptCount,
    globalConfig,
    now,
  );
  const lifecycleMeta = EXAM_LIFECYCLE_META[editPolicy.lifecycle];
  const questionCount = getExamQuestionCount(exam);
  const totalPoints = getExamTotalPoints(exam);

  const handleCopyToken = () => {
    navigator.clipboard?.writeText(exam.token).catch(() => {});
    setCopiedToken(true);
    window.setTimeout(() => setCopiedToken(false), 1800);
  };

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      ariaLabel={`Detail Paket Ujian ${exam.title}`}
    >
      <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${lifecycleMeta.badgeClass}`}
            >
              {lifecycleMeta.label}
            </span>
            <span className="text-xs font-semibold text-slate-500">{exam.subject}</span>
          </div>
          <h3 className="font-bold text-slate-900 text-base sm:text-lg leading-snug">
            {exam.title}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup detail paket ujian"
          className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-700 flex items-start gap-2.5">
          <FileText className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-slate-900">Status: {lifecycleMeta.label}</p>
            <p className="text-slate-600">{lifecycleMeta.description}</p>
            {editPolicy.lockReason && (
              <p className="text-amber-800 font-semibold pt-0.5">{editPolicy.lockReason}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-lg border border-slate-200 bg-white">
            <p className="text-[11px] font-semibold text-slate-500">Token Akses</p>
            <button
              type="button"
              onClick={handleCopyToken}
              className="mt-1 inline-flex items-center gap-1.5 font-mono text-sm font-bold text-slate-900 hover:text-emerald-700"
            >
              <span>{copiedToken ? 'Tersalin' : exam.token}</span>
              <Copy className="w-3.5 h-3.5 text-slate-400" />
            </button>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-white">
            <p className="text-[11px] font-semibold text-slate-500">Jumlah Soal</p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
              {questionCount} soal ({totalPoints} poin)
            </p>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-white">
            <p className="text-[11px] font-semibold text-slate-500">Durasi &amp; KKM</p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
              {exam.durationMinutes} mnt · KKM {exam.passingScore}%
            </p>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-white">
            <p className="text-[11px] font-semibold text-slate-500">Peserta Tercatat</p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
              {effectiveAttemptCount} peserta
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-lg border border-slate-200 space-y-2.5">
            <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-emerald-600" />
              <span>Jadwal &amp; Kepemilikan</span>
            </h4>
            <div className="space-y-1.5 text-xs text-slate-600">
              <p>
                Pembuat: <strong className="text-slate-900">{exam.teacherName}</strong>
              </p>
              <p>
                Jadwal Mulai: <strong className="text-slate-900">{formatExamScheduleLabel(exam)}</strong>
              </p>
              <p>
                Dibuat Pada: <strong className="text-slate-900">{formatCreatedDate(exam.createdAt)}</strong>
              </p>
            </div>
            <div className="pt-1">
              <p className="text-[11px] font-bold text-slate-500 mb-1.5">Kelas Peserta:</p>
              <div className="flex flex-wrap gap-1.5">
                {exam.targetClasses.map((cls) => (
                  <span
                    key={`detail-cls-${cls}`}
                    className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[11px] font-semibold"
                  >
                    {cls}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 space-y-2.5">
            <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>Pengaturan Keamanan</span>
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-600">
              <li className="flex items-center justify-between">
                <span>Wajib Mode Layar Penuh</span>
                <strong className={exam.security.requireFullscreen ? 'text-emerald-700' : 'text-slate-500'}>
                  {exam.security.requireFullscreen ? 'Aktif' : 'Nonaktif'}
                </strong>
              </li>
              <li className="flex items-center justify-between">
                <span>Blokir Pintasan & Klik Kanan</span>
                <strong className={exam.security.blockShortcuts ? 'text-emerald-700' : 'text-slate-500'}>
                  {exam.security.blockShortcuts ? 'Aktif' : 'Nonaktif'}
                </strong>
              </li>
              <li className="flex items-center justify-between">
                <span>Acak Urutan Soal</span>
                <strong className={exam.security.shuffleQuestions ? 'text-emerald-700' : 'text-slate-500'}>
                  {exam.security.shuffleQuestions ? 'Ya' : 'Tidak'}
                </strong>
              </li>
              <li className="flex items-center justify-between">
                <span>Tampilkan Nilai ke Siswa</span>
                <strong className={exam.security.showResultToStudent ? 'text-emerald-700' : 'text-slate-500'}>
                  {exam.security.showResultToStudent ? 'Ya' : 'Tidak'}
                </strong>
              </li>
              <li className="flex items-center justify-between">
                <span>Batas Pelanggaran Kunci Otomatis</span>
                <strong className="font-mono text-slate-900 tabular-nums">
                  {exam.security.maxViolations}x
                </strong>
              </li>
            </ul>
          </div>
        </div>

        <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs space-y-1">
          <p className="font-bold text-slate-800">Ketentuan Penghapusan Paket</p>
          <p className={deletePolicy.canDelete ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
            {deletePolicy.canDelete
              ? 'Paket ujian belum digunakan peserta dan memenuhi ketentuan sistem untuk dihapus.'
              : deletePolicy.lockReason}
          </p>
        </div>
      </div>

      <div className="px-5 sm:px-6 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 shrink-0 bg-slate-50/50">
        <div className="flex flex-wrap items-center gap-2">
          {deletePolicy.canDelete && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestDeleteExam(exam);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Paket</span>
            </button>
          )}
          {editPolicy.canRevertToDraft && (
            <button
              type="button"
              onClick={() => {
                onUpdateStatus(exam.id, 'draft');
                onClose();
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap"
            >
              <span>Kembalikan ke Draf</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {editPolicy.canEditMetadata && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditExam(exam);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Edit Paket</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onManageQuestions(exam.id);
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{editPolicy.canEditQuestions ? 'Kelola Soal' : 'Daftar Soal'}</span>
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
});

interface EditExamModalProps {
  open: boolean;
  exam: Exam | null;
  currentUser: UserAccount;
  allowedClasses: string[];
  globalConfig: GlobalSecurityConfig;
  now: Date;
  submissionCount: number;
  onClose: () => void;
  onUpdateExam: (
    examId: string,
    patch: Partial<Exam>,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onUpdateTeacherSubjects: (
    additionalSubjects: string[],
  ) => Promise<{ ok: true; additionalSubjects: string[] } | { ok: false; error: string }>;
  onSaved: (message: string) => void;
}

const EditExamModal = memo(function EditExamModal({
  open,
  exam,
  currentUser,
  allowedClasses,
  globalConfig,
  now,
  submissionCount,
  onClose,
  onUpdateExam,
  onUpdateTeacherSubjects,
  onSaved,
}: EditExamModalProps) {
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [targetClasses, setTargetClasses] = useState<string[]>([]);
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledStartTime, setScheduledStartTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [passingScore, setPassingScore] = useState(75);
  const [requireFullscreen, setRequireFullscreen] = useState(true);
  const [blockShortcuts, setBlockShortcuts] = useState(true);
  const [maxViolations, setMaxViolations] = useState(3);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [showResultToStudent, setShowResultToStudent] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !exam) return;
    setTitle(exam.title);
    setSubject(exam.subject);
    setTargetClasses(exam.targetClasses);
    setScheduledDate(exam.scheduledDate ?? '');
    setScheduledStartTime(exam.scheduledStartTime ?? '');
    setDurationMinutes(exam.durationMinutes);
    setPassingScore(exam.passingScore);
    setRequireFullscreen(exam.security.requireFullscreen);
    setBlockShortcuts(exam.security.blockShortcuts);
    setMaxViolations(exam.security.maxViolations);
    setShuffleQuestions(exam.security.shuffleQuestions);
    setShowResultToStudent(exam.security.showResultToStudent);
    setSubmitError(null);
  }, [open, exam]);

  if (!exam) return null;

  const effectiveAttemptCount = Math.max(submissionCount, exam.attemptCount ?? 0);
  const editPolicy = getExamEditPolicy(exam, currentUser, effectiveAttemptCount, globalConfig, now);
  const lifecycleMeta = EXAM_LIFECYCLE_META[editPolicy.lifecycle];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !editPolicy.canEditMetadata) return;
    setSubmitError(null);

    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      setSubmitError('Judul ujian minimal 3 karakter.');
      return;
    }

    const patch: Partial<Exam> = { title: cleanTitle };
    if (editPolicy.canEditStructure) {
      if (targetClasses.length === 0) {
        setSubmitError('Pilih minimal satu kelas peserta ujian.');
        return;
      }
      patch.subject = subject.trim() || exam.subject;
      patch.targetClasses = targetClasses;
      patch.scheduledDate = scheduledDate || undefined;
      patch.scheduledStartTime = scheduledStartTime || undefined;
      patch.durationMinutes = Math.min(240, Math.max(5, Number(durationMinutes) || 30));
      patch.passingScore = Math.min(100, Math.max(0, Number(passingScore) || 0));
      patch.security = {
        requireFullscreen,
        blockShortcuts,
        maxViolations: Math.min(10, Math.max(1, Number(maxViolations) || 3)),
        shuffleQuestions,
        showResultToStudent,
      };
    }

    setSaving(true);
    try {
      const res = await onUpdateExam(exam.id, patch);
      if (res.ok === false) {
        setSubmitError('error' in res ? res.error : 'Gagal menyimpan perubahan paket ujian.');
        return;
      }
      onSaved(`Perubahan pada paket "${cleanTitle}" berhasil disimpan.`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-xl"
      ariaLabel={`Edit Paket Ujian ${exam.title}`}
    >
      <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="font-bold text-slate-900 truncate">Edit Paket Ujian</h3>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${lifecycleMeta.badgeClass}`}
          >
            {lifecycleMeta.label}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup modal edit paket"
          className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
        {editPolicy.lockReason && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{editPolicy.lockReason}</span>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Judul Ujian</label>
          <input
            type="text"
            required
            disabled={!editPolicy.canEditMetadata}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none disabled:bg-slate-100 disabled:text-slate-500"
          />
        </div>

        <SubjectSelectorBlock
          currentUser={currentUser}
          selectedSubject={subject}
          extraSubject={exam.subject}
          disabled={!editPolicy.canEditStructure}
          onSelectSubject={setSubject}
          onUpdateTeacherSubjects={onUpdateTeacherSubjects}
        />

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Target Kelas Peserta (Sesuai Penugasan Admin)
          </label>
          {editPolicy.canEditStructure ? (
            <MultiClassSelector
              selectedClasses={targetClasses}
              availableClasses={allowedClasses}
              allowCustomInput={false}
              onChange={setTargetClasses}
              emptyMessage="Belum ada kelas yang ditugaskan oleh Admin untuk akun Anda."
            />
          ) : (
            <div className="flex flex-wrap gap-1.5 p-3 rounded-lg bg-slate-100 border border-slate-200">
              {targetClasses.map((cls) => (
                <span
                  key={`locked-cls-${cls}`}
                  className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs font-bold text-slate-700"
                >
                  {cls}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Tanggal Ujian</label>
            <input
              type="date"
              disabled={!editPolicy.canEditStructure}
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Jam Mulai Ujian</label>
            <input
              type="time"
              disabled={!editPolicy.canEditStructure}
              value={scheduledStartTime}
              onChange={(e) => setScheduledStartTime(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Durasi (Menit)</label>
            <input
              type="number"
              min={5}
              max={240}
              disabled={!editPolicy.canEditStructure}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">KKM (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              disabled={!editPolicy.canEditStructure}
              value={passingScore}
              onChange={(e) => setPassingScore(Number(e.target.value))}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-3">
          <p className="text-xs font-bold text-slate-800">Pengaturan Keamanan Sesi</p>
          <div className="grid sm:grid-cols-2 gap-3 text-xs text-slate-700">
            <label className="flex items-center justify-between gap-2">
              <span>Wajib Mode Layar Penuh</span>
              <input
                type="checkbox"
                disabled={!editPolicy.canEditStructure}
                checked={requireFullscreen}
                onChange={(e) => setRequireFullscreen(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Blokir Pintasan</span>
              <input
                type="checkbox"
                disabled={!editPolicy.canEditStructure}
                checked={blockShortcuts}
                onChange={(e) => setBlockShortcuts(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Acak Urutan Soal</span>
              <input
                type="checkbox"
                disabled={!editPolicy.canEditStructure}
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Tampilkan Nilai ke Siswa</span>
              <input
                type="checkbox"
                disabled={!editPolicy.canEditStructure}
                checked={showResultToStudent}
                onChange={(e) => setShowResultToStudent(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>
          </div>
          <div className="pt-1 flex items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-slate-700">Batas Pelanggaran Kunci Otomatis</span>
            <input
              type="number"
              min={1}
              max={10}
              disabled={!editPolicy.canEditStructure}
              value={maxViolations}
              onChange={(e) => setMaxViolations(Number(e.target.value))}
              className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-center tabular-nums focus:border-emerald-600 outline-none disabled:bg-slate-100"
            />
          </div>
        </div>

        {submitError && (
          <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {submitError}
          </p>
        )}

        <div className="pt-2 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !editPolicy.canEditMetadata}
            aria-busy={saving}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
});

interface CreateExamModalProps {
  open: boolean;
  currentUser: UserAccount;
  allowedClasses: string[];
  globalConfig: GlobalSecurityConfig;
  onClose: () => void;
  onCreateExam: (
    examData: Omit<Exam, 'id' | 'createdAt' | 'createdBy' | 'teacherName' | 'questions'>,
  ) => Promise<string>;
  onUpdateTeacherSubjects: (
    additionalSubjects: string[],
  ) => Promise<{ ok: true; additionalSubjects: string[] } | { ok: false; error: string }>;
  onExamCreated: (examId: string, classCount: number) => void;
}

const CreateExamModal = memo(function CreateExamModal({
  open,
  currentUser,
  allowedClasses,
  globalConfig,
  onClose,
  onCreateExam,
  onUpdateTeacherSubjects,
  onExamCreated,
}: CreateExamModalProps) {
  const teacherSubjects = useMemo(() => getTeacherSubjects(currentUser), [currentUser]);
  const [examTitle, setExamTitle] = useState('');
  const [examSubject, setExamSubject] = useState(teacherSubjects.primarySubject);
  const [examTargetClasses, setExamTargetClasses] = useState<string[]>(() =>
    allowedClasses.length > 0 ? [allowedClasses[0]] : [],
  );
  const [examDuration, setExamDuration] = useState(30);
  const [examPassingScore, setExamPassingScore] = useState(75);
  const [examScheduledDate, setExamScheduledDate] = useState(getDefaultTodayDate);
  const [examScheduledStartTime, setExamScheduledStartTime] = useState('07:30');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setIsCreating(false);
    setExamSubject((prev) =>
      teacherSubjects.allSubjects.some((s) => s.toLowerCase() === prev.trim().toLowerCase())
        ? prev
        : teacherSubjects.primarySubject,
    );
    const allowedSet = new Set(allowedClasses.map((c) => c.toLowerCase()));
    setExamTargetClasses((prev) => {
      const valid = prev.filter((c) => allowedSet.has(c.toLowerCase()));
      if (valid.length > 0) return valid;
      return allowedClasses.length > 0 ? [allowedClasses[0]] : [];
    });
  }, [open, allowedClasses, teacherSubjects]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating || !examTitle.trim()) return;
    if (allowedClasses.length === 0) {
      setSubmitError(
        'Belum ada kelas yang ditugaskan Admin untuk akun Anda. Hubungi Administrator.',
      );
      return;
    }
    const allowedSet = new Set(allowedClasses.map((c) => c.toLowerCase()));
    const validSelected = examTargetClasses.filter((c) => allowedSet.has(c.toLowerCase()));
    const classes = validSelected.length > 0 ? validSelected : [allowedClasses[0]];
    setIsCreating(true);
    setSubmitError(null);
    try {
      const createdId = await onCreateExam({
        title: examTitle.trim(),
        subject: examSubject.trim() || teacherSubjects.primarySubject,
        targetClasses: classes,
        token: generateExamToken(),
        durationMinutes: Math.max(5, examDuration),
        passingScore: Math.min(100, Math.max(0, examPassingScore)),
        scheduledDate: examScheduledDate || undefined,
        scheduledStartTime: examScheduledStartTime || undefined,
        status: 'draft',
        security: {
          requireFullscreen: globalConfig.enforceFullscreenDefault,
          blockShortcuts: globalConfig.strictContextMenuBlock,
          maxViolations: globalConfig.defaultMaxViolations,
          shuffleQuestions: false,
          showResultToStudent: true,
        },
      });
      if (!createdId) {
        setSubmitError(
          'Gagal membuat paket ujian di server. Periksa koneksi atau kesesuaian kelas target dengan penugasan Admin lalu coba lagi.',
        );
        return;
      }
      setExamTitle('');
      onClose();
      onExamCreated(createdId, classes.length);
    } catch {
      setSubmitError('Terjadi kesalahan jaringan saat membuat paket ujian. Silakan coba lagi.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onClose={() => {
        if (!isCreating) onClose();
      }}
      closeOnBackdrop={!isCreating}
      maxWidthClass="max-w-lg"
      ariaLabel="Buat Paket Ujian Baru"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
        <h3 className="font-bold text-slate-900">Buat Paket Ujian Baru</h3>
        <button
          type="button"
          onClick={onClose}
          disabled={isCreating}
          aria-label="Tutup modal"
          className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <form onSubmit={(e) => void handleSubmit(e)} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
        {allowedClasses.length === 0 && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Belum ada kelas yang ditugaskan oleh Admin untuk akun Anda. Hubungi Administrator agar Anda dapat membuat paket ujian.
            </span>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Judul Ujian</label>
          <input
            type="text"
            required
            value={examTitle}
            onChange={(e) => setExamTitle(e.target.value)}
            placeholder="Contoh: Penilaian Akhir Semester Matematika"
            className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
          />
        </div>

        <SubjectSelectorBlock
          currentUser={currentUser}
          selectedSubject={examSubject}
          onSelectSubject={setExamSubject}
          onUpdateTeacherSubjects={onUpdateTeacherSubjects}
        />

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Target Kelas Peserta (Sesuai Penugasan Admin)
          </label>
          <MultiClassSelector
            selectedClasses={examTargetClasses}
            availableClasses={allowedClasses}
            allowCustomInput={false}
            onChange={setExamTargetClasses}
            emptyMessage="Belum ada kelas yang ditugaskan oleh Admin untuk akun Anda."
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Tanggal Ujian
            </label>
            <input
              type="date"
              required
              value={examScheduledDate}
              onChange={(e) => setExamScheduledDate(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Jam Mulai Ujian
            </label>
            <input
              type="time"
              required
              value={examScheduledStartTime}
              onChange={(e) => setExamScheduledStartTime(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Durasi (Menit)</label>
            <input
              type="number"
              min={5}
              max={180}
              value={examDuration}
              onChange={(e) => setExamDuration(Number(e.target.value))}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">KKM (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              value={examPassingScore}
              onChange={(e) => setExamPassingScore(Number(e.target.value))}
              className="w-full min-h-[42px] px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono tabular-nums focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
            />
          </div>
        </div>

        {submitError && (
          <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {submitError}
          </p>
        )}

        <div className="pt-2 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isCreating}
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isCreating || allowedClasses.length === 0 || examTargetClasses.length === 0}
            aria-busy={isCreating}
            className="min-h-[40px] px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap inline-flex items-center gap-2"
          >
            {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>{isCreating ? 'Menyimpan...' : 'Buat & Isi Soal'}</span>
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
});

interface TeacherExamListPanelProps {
  currentUser: UserAccount;
  exams: Exam[];
  attemptCountByExamId: Map<string, number>;
  myExamsCount: number;
  otherExamsCount: number;
  examFilter: ExamOwnershipFilter;
  showCreateExamModal: boolean;
  globalConfig: GlobalSecurityConfig;
  isLoading?: boolean;
  onFetchMyExams: (force?: boolean) => Promise<Exam[]>;
  onUpdateTeacherSubjects: (
    additionalSubjects: string[],
  ) => Promise<{ ok: true; additionalSubjects: string[] } | { ok: false; error: string }>;
  onSetExamFilter: (filter: ExamOwnershipFilter) => void;
  onSetShowCreateExamModal: (open: boolean) => void;
  onManageQuestions: (examId: string) => void;
  onDuplicateOtherExam: (exam: Exam) => void;
  onCreateExam: (
    examData: Omit<Exam, 'id' | 'createdAt' | 'createdBy' | 'teacherName' | 'questions'>,
  ) => Promise<string>;
  onExamCreated: (examId: string, classCount: number) => void;
  onUpdateExam: (
    examId: string,
    patch: Partial<Exam>,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onUpdateExamStatus: (
    examId: string,
    status: ExamStatus,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onDeleteExam: (examId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onShowToast: (msg: string) => void;
}

export const TeacherExamListPanel = memo(function TeacherExamListPanel({
  currentUser,
  exams,
  attemptCountByExamId,
  myExamsCount,
  otherExamsCount,
  examFilter,
  showCreateExamModal,
  globalConfig,
  isLoading = false,
  onFetchMyExams,
  onUpdateTeacherSubjects,
  onSetExamFilter,
  onSetShowCreateExamModal,
  onManageQuestions,
  onDuplicateOtherExam,
  onCreateExam,
  onExamCreated,
  onUpdateExam,
  onUpdateExamStatus,
  onDeleteExam,
  onShowToast,
}: TeacherExamListPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [now, setNow] = useState<Date>(() => new Date());

  // Session-authenticated "Ujian Saya" fetch state
  const [myExamsList, setMyExamsList] = useState<Exam[] | null>(null);
  const [isLoadingMine, setIsLoadingMine] = useState(false);

  // Detail, Edit, Delete modals & Floating Action Menu state
  const [detailExamId, setDetailExamId] = useState<string | null>(null);
  const [editExamId, setEditExamId] = useState<string | null>(null);
  const [deleteTargetExam, setDeleteTargetExam] = useState<Exam | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [tabletScrolledX, setTabletScrolledX] = useState(false);
  const [actionMenuState, setActionMenuState] = useState<{
    examId: string;
    anchorRect: DOMRect;
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshMyExams = useCallback(
    async (force = false) => {
      setIsLoadingMine(true);
      try {
        const list = await onFetchMyExams(force);
        setMyExamsList(list.filter((e) => e.createdBy === currentUser.id));
      } finally {
        setIsLoadingMine(false);
      }
    },
    [onFetchMyExams, currentUser.id],
  );

  useEffect(() => {
    if (examFilter !== 'mine') return;
    void refreshMyExams(false);
  }, [examFilter, refreshMyExams]);

  const allowedClasses = useMemo(
    () => getUserAllowedExamClasses(currentUser, globalConfig),
    [currentUser, globalConfig],
  );

  // Base source list: when viewing "Ujian Saya", merge session-fetched list with live store exams owned by currentUser
  const sourceExams = useMemo(() => {
    if (examFilter !== 'mine') return exams;
    const ownedFromStore = exams.filter((e) => e.createdBy === currentUser.id);
    if (!myExamsList) return ownedFromStore;
    const storeMap = new Map(ownedFromStore.map((e) => [e.id, e]));
    const merged: Exam[] = myExamsList
      .filter((e) => e.createdBy === currentUser.id)
      .map((srv) => {
        const local = storeMap.get(srv.id);
        return local
          ? {
              ...srv,
              ...local,
              attemptCount: Math.max(srv.attemptCount ?? 0, local.attemptCount ?? 0),
            }
          : srv;
      });
    for (const local of ownedFromStore) {
      if (!merged.some((m) => m.id === local.id)) {
        merged.unshift(local);
      }
    }
    return merged;
  }, [examFilter, exams, myExamsList, currentUser.id]);

  const ownershipBaseExams = useMemo(() => {
    return sourceExams.filter((e) => {
      if (examFilter === 'mine') return e.createdBy === currentUser.id;
      if (examFilter === 'others') return e.createdBy !== currentUser.id;
      return true;
    });
  }, [sourceExams, examFilter, currentUser.id]);

  // Class filter dropdown options: teacher's assigned classes (fallback XII IPA 1-3) + classes found in active packages
  const classDropdownOptions = useMemo<DropdownOption<string>[]>(() => {
    const classSet = new Set<string>(
      allowedClasses.length > 0 ? allowedClasses : ['XII IPA 1', 'XII IPA 2', 'XII IPA 3'],
    );
    for (const ex of ownershipBaseExams) {
      for (const cls of ex.targetClasses) {
        if (cls.trim()) classSet.add(cls.trim());
      }
    }
    const sortedClasses = Array.from(classSet).sort((a, b) => a.localeCompare(b, 'id-ID'));
    return [
      {
        value: 'all',
        label: 'Semua Kelas',
      },
      ...sortedClasses.map((cls) => ({
        value: cls,
        label: cls,
      })),
    ];
  }, [allowedClasses, ownershipBaseExams]);

  useEffect(() => {
    if (
      classFilter !== 'all' &&
      !classDropdownOptions.some((opt) => opt.value === classFilter)
    ) {
      setClassFilter('all');
    }
  }, [classFilter, classDropdownOptions]);

  useEffect(() => {
    setCurrentPage(1);
  }, [examFilter, classFilter, searchQuery, pageSize]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ownershipBaseExams.filter((e) => {
      if (classFilter !== 'all' && !e.targetClasses.includes(classFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.subject.toLowerCase().includes(q) ||
        e.token.toLowerCase().includes(q) ||
        e.teacherName.toLowerCase().includes(q) ||
        e.targetClasses.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [ownershipBaseExams, classFilter, searchQuery]);

  const safePage = Math.min(currentPage, Math.max(1, Math.ceil(filteredExams.length / pageSize)));

  const paginatedExams = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredExams.slice(start, start + pageSize);
  }, [filteredExams, safePage, pageSize]);

  const detailExam = useMemo(
    () => (detailExamId ? sourceExams.find((e) => e.id === detailExamId) ?? null : null),
    [sourceExams, detailExamId],
  );
  const editExam = useMemo(
    () => (editExamId ? sourceExams.find((e) => e.id === editExamId) ?? null : null),
    [sourceExams, editExamId],
  );
  const activeMenuExam = useMemo(
    () => (actionMenuState ? sourceExams.find((e) => e.id === actionMenuState.examId) ?? null : null),
    [sourceExams, actionMenuState],
  );

  useEffect(() => {
    if (!actionMenuState) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (actionMenuRef.current && target && actionMenuRef.current.contains(target)) {
        return;
      }
      if (target?.closest(`[data-exam-action-trigger="${actionMenuState.examId}"]`)) {
        return;
      }
      setActionMenuState(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActionMenuState(null);
      }
    };

    const handleViewportChange = () => {
      setActionMenuState(null);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [actionMenuState]);

  const handleToggleActionMenu = useCallback(
    (examId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      setActionMenuState((prev) =>
        prev && prev.examId === examId ? null : { examId, anchorRect: rect },
      );
    },
    [],
  );

  const handleTabletScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const next = e.currentTarget.scrollLeft > 2;
    setTabletScrolledX((prev) => (prev === next ? prev : next));
  }, []);

  const handleCopyToken = useCallback(
    (token: string) => {
      navigator.clipboard?.writeText(token).catch(() => {});
      onShowToast(`Token ujian ${token} berhasil disalin.`);
    },
    [onShowToast],
  );

  const handleRegenerateToken = useCallback(
    async (examId: string) => {
      const nextToken = generateExamToken();
      const res = await onUpdateExam(examId, { token: nextToken });
      if (res.ok === false) {
        onShowToast('error' in res ? res.error : 'Gagal mengganti token ujian.');
        return;
      }
      onShowToast(`Token ujian diperbarui menjadi ${nextToken}.`);
      if (examFilter === 'mine') void refreshMyExams(true);
    },
    [onUpdateExam, onShowToast, examFilter, refreshMyExams],
  );

  const handleUpdateStatus = useCallback(
    async (examId: string, status: ExamStatus) => {
      const res = await onUpdateExamStatus(examId, status);
      if (res.ok === false) {
        onShowToast('error' in res ? res.error : 'Gagal memperbarui status ujian.');
        return;
      }
      const label =
        status === 'published'
          ? 'dipublikasikan'
          : status === 'draft'
            ? 'dikembalikan ke Draf'
            : 'ditutup (Selesai)';
      onShowToast(`Status paket ujian berhasil ${label}.`);
      if (examFilter === 'mine') void refreshMyExams(true);
    },
    [onUpdateExamStatus, onShowToast, examFilter, refreshMyExams],
  );

  const handleConfirmDeleteExam = async () => {
    if (!deleteTargetExam || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const targetTitle = deleteTargetExam.title;
      const res = await onDeleteExam(deleteTargetExam.id);
      if (res.ok === false) {
        onShowToast('error' in res ? res.error : 'Gagal menghapus paket ujian.');
        return;
      }
      setDeleteTargetExam(null);
      onShowToast(`Paket ujian "${targetTitle}" berhasil dihapus.`);
      if (examFilter === 'mine') void refreshMyExams(true);
    } finally {
      setDeleteBusy(false);
    }
  };

  const headerTitle =
    examFilter === 'mine'
      ? 'Ujian Saya'
      : examFilter === 'others'
        ? 'Ujian Guru Lain'
        : 'Semua Paket Ujian';

  const headerSubtitle =
    examFilter === 'mine'
      ? 'Kelola paket ujian yang Anda buat, atur jadwal, dan publikasikan soal.'
      : examFilter === 'others'
        ? 'Tinjau referensi paket ujian dari guru lain atau salin ke draf Anda.'
        : 'Kelola seluruh paket ujian aktif, draf, dan arsip soal di ruang kerja Anda.';

  const renderThreeDotTrigger = (exam: Exam) => {
    const isMenuOpen = actionMenuState?.examId === exam.id;
    return (
      <button
        type="button"
        data-exam-action-trigger={exam.id}
        onClick={(e) => handleToggleActionMenu(exam.id, e)}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        aria-label={`Menu aksi untuk ${exam.title}`}
        className={`w-10 h-10 sm:w-9 sm:h-9 inline-flex items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
          isMenuOpen
            ? 'bg-slate-900 text-white border-slate-900'
            : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-100'
        }`}
      >
        <MoreVertical className="w-4 h-4" />
      </button>
    );
  };

  const renderFloatingActionMenu = () => {
    if (!actionMenuState || !activeMenuExam || typeof document === 'undefined') return null;

    const exam = activeMenuExam;
    const isOwner = exam.createdBy === currentUser.id;
    const attCount = Math.max(
      attemptCountByExamId.get(exam.id) ?? 0,
      exam.attemptCount ?? 0,
    );
    const editPolicy = getExamEditPolicy(exam, currentUser, attCount, globalConfig, now);
    const deletePolicy = getExamDeletePolicy(exam, currentUser, attCount, globalConfig, now);
    const lifecycle = getExamLifecycleStatus(exam, now);
    const questionCount = getExamQuestionCount(exam);

    const menuWidth = 224;
    const estimatedHeight = 290;
    const { anchorRect } = actionMenuState;
    const openUpward =
      anchorRect.bottom + estimatedHeight > window.innerHeight - 16 &&
      anchorRect.top > estimatedHeight;
    const left = Math.max(
      12,
      Math.min(anchorRect.right - menuWidth, window.innerWidth - menuWidth - 12),
    );
    const top = openUpward
      ? Math.max(12, anchorRect.top - 6)
      : Math.min(window.innerHeight - 16, anchorRect.bottom + 6);

    const closeAndRun = (fn: () => void) => {
      setActionMenuState(null);
      fn();
    };

    return createPortal(
      <div
        ref={actionMenuRef}
        role="menu"
        aria-label={`Aksi paket ${exam.title}`}
        style={{
          position: 'fixed',
          top: `${top}px`,
          left: `${left}px`,
          width: `${menuWidth}px`,
          transform: openUpward ? 'translateY(-100%)' : undefined,
        }}
        className="z-[90] rounded-xl bg-white border border-slate-200 shadow-lg shadow-slate-900/10 py-1.5 text-xs select-none"
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => closeAndRun(() => onManageQuestions(exam.id))}
          className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-semibold text-emerald-700 hover:bg-emerald-50 transition-colors"
        >
          <Edit3 className="w-3.5 h-3.5 shrink-0" />
          <span>
            {!isOwner
              ? 'Lihat Bank Soal'
              : editPolicy.canEditQuestions
                ? 'Kelola Soal'
                : 'Daftar Soal'}
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => closeAndRun(() => setDetailExamId(exam.id))}
          className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <Eye className="w-3.5 h-3.5 shrink-0 text-slate-500" />
          <span>Detail Paket</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => closeAndRun(() => handleCopyToken(exam.token))}
          className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <Copy className="w-3.5 h-3.5 shrink-0 text-slate-500" />
          <span>Salin Token ({exam.token})</span>
        </button>

        {isOwner && editPolicy.canRegenerateToken && (
          <button
            type="button"
            role="menuitem"
            onClick={() => closeAndRun(() => void handleRegenerateToken(exam.id))}
            className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0 text-slate-500" />
            <span>Buat Token Baru</span>
          </button>
        )}

        {!isOwner && (
          <button
            type="button"
            role="menuitem"
            disabled={allowedClasses.length === 0}
            onClick={() => closeAndRun(() => onDuplicateOtherExam(exam))}
            className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Layers className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
            <span>Salin ke Draf Saya</span>
          </button>
        )}

        {isOwner && (
          <button
            type="button"
            role="menuitem"
            disabled={!editPolicy.canEditMetadata}
            onClick={() => closeAndRun(() => setEditExamId(exam.id))}
            className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-slate-500" />
            <span>Edit Paket</span>
          </button>
        )}

        {isOwner && lifecycle === 'draft' && (
          <button
            type="button"
            role="menuitem"
            disabled={!editPolicy.canPublish || questionCount === 0}
            onClick={() => closeAndRun(() => void handleUpdateStatus(exam.id, 'published'))}
            className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Publikasikan Ujian</span>
          </button>
        )}

        {isOwner && (lifecycle === 'scheduled' || lifecycle === 'ongoing') && (
          <button
            type="button"
            role="menuitem"
            disabled={!editPolicy.canClose}
            onClick={() => closeAndRun(() => void handleUpdateStatus(exam.id, 'closed'))}
            className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Tutup Ujian</span>
          </button>
        )}

        {isOwner && (
          <>
            <div className="my-1 border-t border-slate-100" />
            <button
              type="button"
              role="menuitem"
              disabled={!deletePolicy.canDelete}
              onClick={() => closeAndRun(() => setDeleteTargetExam(exam))}
              className="w-full px-3.5 py-2 min-h-[38px] flex items-center gap-2.5 text-left font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Hapus Paket</span>
            </button>
          </>
        )}
      </div>,
      document.body,
    );
  };

  return (
    <div className="space-y-5">
      {/* 2. Header Halaman Konten: Judul dinamis + deskripsi 1 baris & tombol utama "+ Buat Paket Baru" */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            {headerTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 truncate">
            {headerSubtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSetShowCreateExamModal(true)}
          className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Buat Paket Baru</span>
        </button>
      </header>

      {/* 3. Toolbar Minimalis Satu Baris (Pencarian Cepat & Filter Kelas) */}
      <div className="flex flex-col sm:flex-row justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="relative w-full sm:max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul paket ujian..."
            aria-label="Cari judul paket ujian"
            className="w-full min-h-[40px] pl-10 pr-9 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Bersihkan pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="w-full sm:w-52 shrink-0">
          <AnimatedDropdown<string>
            value={classFilter}
            options={classDropdownOptions}
            onChange={setClassFilter}
            align="right"
            fullWidth
            ariaLabel="Filter kelas target"
            buttonClassName="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700"
          />
        </div>
      </div>

      {/* 4. Daftar Paket Ujian (Responsif 3 Layar) */}
      {(isLoading || (examFilter === 'mine' && isLoadingMine)) && paginatedExams.length === 0 ? (
        <TableSkeleton rows={5} />
      ) : ownershipBaseExams.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-200 py-14 px-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <FileText className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-800">
              {examFilter === 'mine'
                ? 'Belum ada paket ujian milik Anda'
                : examFilter === 'others'
                  ? 'Belum ada paket ujian dari guru lain'
                  : 'Belum ada paket ujian yang tersedia'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              {examFilter === 'others'
                ? 'Paket ujian yang dibuat oleh guru lain akan muncul di sini.'
                : allowedClasses.length === 0
                  ? 'Hubungi Administrator untuk menugaskan kelas peserta pada akun Anda.'
                  : 'Klik tombol Buat Paket Baru untuk mulai menyusun paket ujian pertama Anda.'}
            </p>
          </div>
          {examFilter !== 'others' && allowedClasses.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onSetShowCreateExamModal(true)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Paket Baru</span>
              </button>
            </div>
          )}
        </div>
      ) : paginatedExams.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-200 py-12 px-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Search className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-800">
              Tidak ada paket ujian yang cocok
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Coba ubah kata kunci pencarian atau pilih "Semua Kelas" untuk melihat paket ujian lainnya.
            </p>
          </div>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                setClassFilter('all');
                setSearchQuery('');
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filter</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* 4A. HP (< 640px): Stacked Card-List bersih tanpa horizontal scroll */}
          <div className="sm:hidden space-y-2.5" aria-label="Daftar Paket Ujian Mobile">
            {paginatedExams.map((exam) => {
              const statusBadge = getExamStatusBadge(exam, now);
              const qCount = getExamQuestionCount(exam);
              const isOwner = exam.createdBy === currentUser.id;
              return (
                <article
                  key={`mob-exam-${exam.id}`}
                  onClick={() => setDetailExamId(exam.id)}
                  className="bg-white rounded-xl border border-slate-200 hover:border-slate-300 p-4 space-y-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2 break-words">
                        {exam.title}
                      </h2>
                      <p className="text-xs text-slate-500 truncate mt-1">
                        {exam.subject} · {isOwner ? 'Milik Anda' : exam.teacherName}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 -mr-1.5 -mt-1">
                      <PastelStatusPill badge={statusBadge} />
                      {renderThreeDotTrigger(exam)}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {exam.targetClasses.length > 0 ? (
                        exam.targetClasses.map((cls) => (
                          <span
                            key={`mob-${exam.id}-${cls}`}
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-medium whitespace-nowrap"
                          >
                            {cls}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">Belum ada kelas</span>
                      )}
                    </div>

                    <span className="text-xs font-semibold text-slate-700 font-mono tabular-nums whitespace-nowrap shrink-0">
                      {qCount} Soal
                    </span>
                  </div>
                </article>
              );
            })}
          </div>

          {/* 4B. Tablet (640px - 1024px): Tabel minimalis borderless-vertical + sticky kolom pertama */}
          <div
            onScroll={handleTabletScroll}
            className="hidden sm:block lg:hidden bg-white rounded-xl border border-slate-200 overflow-x-auto overscroll-x-contain"
          >
            <table className="w-full border-collapse text-left" aria-label="Tabel Paket Ujian Tablet">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th
                    scope="col"
                    className={`sticky left-0 z-20 bg-slate-50 py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap transition-shadow ${
                      tabletScrolledX ? 'shadow-[6px_0_12px_-6px_rgba(15,23,42,0.14)]' : ''
                    }`}
                  >
                    Nama Paket
                  </th>
                  <th
                    scope="col"
                    className="py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                  >
                    Kelas Target
                  </th>
                  <th
                    scope="col"
                    className="py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                  >
                    Jumlah Soal
                  </th>
                  <th
                    scope="col"
                    className="py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                  >
                    Status
                  </th>
                  <th
                    scope="col"
                    className="py-3 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                  >
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/75">
                {paginatedExams.map((exam) => {
                  const statusBadge = getExamStatusBadge(exam, now);
                  const qCount = getExamQuestionCount(exam);
                  const isOwner = exam.createdBy === currentUser.id;
                  return (
                    <tr
                      key={`tab-exam-${exam.id}`}
                      className="group hover:bg-slate-50/80 transition-colors"
                    >
                      <td
                        className={`sticky left-0 z-10 bg-white group-hover:bg-slate-50 py-3 px-4 align-middle transition-colors ${
                          tabletScrolledX ? 'shadow-[6px_0_12px_-6px_rgba(15,23,42,0.14)]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setDetailExamId(exam.id)}
                          className="text-left min-w-[200px] max-w-[250px] block group/ex"
                        >
                          <p className="text-xs font-semibold text-slate-900 group-hover/ex:text-emerald-700 truncate transition-colors">
                            {exam.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {exam.subject} · {isOwner ? 'Milik Anda' : exam.teacherName}
                          </p>
                        </button>
                      </td>
                      <td className="py-3 px-4 align-middle">
                        <div className="flex flex-wrap items-center gap-1 min-w-[140px]">
                          {exam.targetClasses.length > 0 ? (
                            exam.targetClasses.map((cls) => (
                              <span
                                key={`tab-${exam.id}-${cls}`}
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-medium whitespace-nowrap"
                              >
                                {cls}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right align-middle font-mono tabular-nums text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {qCount} Soal
                      </td>
                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <PastelStatusPill badge={statusBadge} />
                      </td>
                      <td className="py-3 px-4 text-right align-middle whitespace-nowrap">
                        {renderThreeDotTrigger(exam)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 4C. Laptop / Desktop (> 1024px): Tabel minimalis borderless-vertical + sticky header */}
          <div className="hidden lg:block bg-white rounded-xl border border-slate-200 overflow-y-auto overflow-x-auto max-h-[620px]">
            <table className="w-full border-collapse text-left" aria-label="Tabel Daftar Paket Ujian">
              <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200">
                <tr>
                  <th
                    scope="col"
                    className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                  >
                    Nama Paket
                  </th>
                  <th
                    scope="col"
                    className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                  >
                    Kelas Target
                  </th>
                  <th
                    scope="col"
                    className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                  >
                    Jumlah Soal
                  </th>
                  <th
                    scope="col"
                    className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                  >
                    Status
                  </th>
                  <th
                    scope="col"
                    className="py-3.5 px-5 text-[12px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap"
                  >
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/75">
                {paginatedExams.map((exam) => {
                  const statusBadge = getExamStatusBadge(exam, now);
                  const qCount = getExamQuestionCount(exam);
                  const isOwner = exam.createdBy === currentUser.id;
                  return (
                    <tr
                      key={`dsk-exam-${exam.id}`}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-5 align-middle max-w-[340px]">
                        <div className="min-w-0 space-y-0.5">
                          <TextTooltip
                            content={exam.title}
                            hint="Klik untuk membuka detail paket ujian"
                            minLength={36}
                          >
                            {({ ref, ...triggerProps }) => (
                              <button
                                ref={ref as React.RefObject<HTMLButtonElement | null>}
                                type="button"
                                {...triggerProps}
                                onClick={() => setDetailExamId(exam.id)}
                                className="text-left block w-full text-[13px] font-semibold text-slate-900 hover:text-emerald-700 truncate transition-colors focus:outline-none focus-visible:underline"
                              >
                                {exam.title}
                              </button>
                            )}
                          </TextTooltip>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 min-w-0">
                            <span className="truncate font-medium text-slate-600">
                              {exam.subject}
                            </span>
                            <span aria-hidden="true" className="text-slate-300 shrink-0">
                              ·
                            </span>
                            <span className="truncate">
                              {isOwner ? 'Milik Anda' : exam.teacherName}
                            </span>
                            <span aria-hidden="true" className="text-slate-300 shrink-0">
                              ·
                            </span>
                            <span className="font-mono tabular-nums text-slate-500 shrink-0">
                              {exam.token}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-5 align-middle">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {exam.targetClasses.length > 0 ? (
                            exam.targetClasses.map((cls) => (
                              <span
                                key={`dsk-${exam.id}-${cls}`}
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/80 text-[11px] font-medium whitespace-nowrap"
                              >
                                {cls}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-5 text-right align-middle font-mono tabular-nums text-[13px] font-semibold text-slate-800 whitespace-nowrap">
                        {qCount} Soal
                      </td>

                      <td className="py-3.5 px-5 align-middle whitespace-nowrap">
                        <PastelStatusPill badge={statusBadge} />
                      </td>

                      <td className="py-3.5 px-5 text-right align-middle whitespace-nowrap">
                        {renderThreeDotTrigger(exam)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredExams.length > pageSize && (
            <PaginationBar
              currentPage={safePage}
              totalItems={filteredExams.length}
              pageSize={pageSize}
              pageSizeOptions={[5, 10, 20, 50]}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="paket ujian"
            />
          )}
        </div>
      )}

      {renderFloatingActionMenu()}

      <CreateExamModal
        open={showCreateExamModal}
        currentUser={currentUser}
        allowedClasses={allowedClasses}
        globalConfig={globalConfig}
        onClose={() => onSetShowCreateExamModal(false)}
        onCreateExam={onCreateExam}
        onUpdateTeacherSubjects={onUpdateTeacherSubjects}
        onExamCreated={(examId, classCount) => {
          onExamCreated(examId, classCount);
          if (examFilter === 'mine') void refreshMyExams(true);
        }}
      />

      <ExamDetailModal
        open={Boolean(detailExam)}
        exam={detailExam}
        currentUser={currentUser}
        globalConfig={globalConfig}
        now={now}
        submissionCount={detailExam ? attemptCountByExamId.get(detailExam.id) ?? 0 : 0}
        onClose={() => setDetailExamId(null)}
        onEditExam={(ex) => setEditExamId(ex.id)}
        onManageQuestions={onManageQuestions}
        onUpdateStatus={(examId, status) => void handleUpdateStatus(examId, status)}
        onRequestDeleteExam={(ex) => setDeleteTargetExam(ex)}
      />

      <EditExamModal
        open={Boolean(editExam)}
        exam={editExam}
        currentUser={currentUser}
        allowedClasses={allowedClasses}
        globalConfig={globalConfig}
        now={now}
        submissionCount={editExam ? attemptCountByExamId.get(editExam.id) ?? 0 : 0}
        onClose={() => setEditExamId(null)}
        onUpdateExam={onUpdateExam}
        onUpdateTeacherSubjects={onUpdateTeacherSubjects}
        onSaved={(msg) => {
          onShowToast(msg);
          if (examFilter === 'mine') void refreshMyExams(true);
        }}
      />

      <AnimatedModal
        open={Boolean(deleteTargetExam)}
        onClose={() => !deleteBusy && setDeleteTargetExam(null)}
        maxWidthClass="max-w-md"
        ariaLabel="Konfirmasi Hapus Paket Ujian"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-slate-900">Hapus Paket Ujian?</h3>
          <button
            type="button"
            disabled={deleteBusy}
            onClick={() => setDeleteTargetExam(null)}
            aria-label="Tutup konfirmasi hapus"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 sm:p-6 space-y-3 text-xs text-slate-600">
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>
              Tindakan ini akan menghapus permanen paket ujian{' '}
              <strong className="text-red-900">"{deleteTargetExam?.title}"</strong> beserta seluruh butir soal di dalamnya.
            </span>
          </div>
          {deleteTargetExam && (
            <p className="text-slate-500">
              Status saat ini:{' '}
              <strong className="text-slate-800">
                {EXAM_LIFECYCLE_META[getExamLifecycleStatus(deleteTargetExam, now)].label}
              </strong>{' '}
              · Token <span className="font-mono font-bold">{deleteTargetExam.token}</span>
            </p>
          )}
        </div>
        <div className="px-5 sm:px-6 py-4 border-t border-slate-100 flex justify-end gap-2.5">
          <button
            type="button"
            disabled={deleteBusy}
            onClick={() => setDeleteTargetExam(null)}
            className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={deleteBusy}
            aria-busy={deleteBusy}
            onClick={() => void handleConfirmDeleteExam()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap"
          >
            {deleteBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{deleteBusy ? 'Menghapus...' : 'Ya, Hapus Paket'}</span>
          </button>
        </div>
      </AnimatedModal>
    </div>
  );
});

export default TeacherExamListPanel;
