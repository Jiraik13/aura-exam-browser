import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Bot,
  Brain,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileSearch,
  FileText,
  Loader2,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  Exam,
  GlobalSecurityConfig,
  Question,
  QuestionType,
  UserAccount,
} from "../../types";
import { isExamManageableByUser } from "../../utils/classAccess";
import { AnimatedDropdown } from "../ui/AnimatedDropdown";

type AIFeatureKey =
  | "generate"
  | "mcq"
  | "hots"
  | "document"
  | "review"
  | "explanation";

type GeneratedQuestionDraft = {
  id: string;
  selected: boolean;
  type: QuestionType;
  text: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  cognitiveLevel: string;
  difficulty: "mudah" | "sedang" | "sulit";
  points: number;
};

type AIStatusResponse = {
  configured: boolean;
  provider?: string;
  model?: string;
  maxQuestions?: number;
  message?: string;
};

interface TeacherAIAssistantPanelProps {
  exams: Exam[];
  currentUser: UserAccount;
  globalConfig: GlobalSecurityConfig;
  onAddQuestionsBatch: (
    examId: string,
    questions: Omit<Question, "id">[],
    sourceLabel?: string,
  ) => Promise<void>;
  onShowToast: (msg: string) => void;
}

const FEATURE_CARDS: Array<{
  key: AIFeatureKey;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}> = [
  {
    key: "generate",
    title: "Generate Soal Otomatis",
    description:
      "Buat soal dari materi/topik pembelajaran dengan parameter yang bisa diatur.",
    icon: Wand2,
    tone: "bg-indigo-50 text-indigo-700 border-indigo-100",
  },
  {
    key: "mcq",
    title: "Generate Pilihan Ganda",
    description:
      "Hasilkan soal PG dengan opsi A-E, kunci jawaban, dan pembahasan.",
    icon: ListChecksIcon,
    tone: "bg-emerald-50 text-emerald-700 border-emerald-100",
  },
  {
    key: "hots",
    title: "Generate Soal HOTS",
    description:
      "Soal analisis/penalaran (C4-C6) dengan konteks dan studi kasus.",
    icon: Brain,
    tone: "bg-amber-50 text-amber-700 border-amber-100",
  },
  {
    key: "document",
    title: "Generate dari Dokumen",
    description:
      "Upload PDF/DOCX lalu buat soal berdasarkan isi materi (perlu konfigurasi API).",
    icon: FileText,
    tone: "bg-sky-50 text-sky-700 border-sky-100",
  },
  {
    key: "review",
    title: "Analisis dan Review Soal",
    description:
      "Periksa kejelasan, kunci, distraktor, dan potensi ambiguitas soal.",
    icon: FileSearch,
    tone: "bg-rose-50 text-rose-700 border-rose-100",
  },
  {
    key: "explanation",
    title: "Generate Pembahasan",
    description:
      "Buat pembahasan jawaban benar dengan bahasa yang mudah dipahami siswa.",
    icon: BookOpen,
    tone: "bg-violet-50 text-violet-700 border-violet-100",
  },
];

function ListChecksIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M10 6h11" />
      <path d="M10 12h11" />
      <path d="M10 18h11" />
      <path d="M3 6l1 1 2-2" />
      <path d="M3 12l1 1 2-2" />
      <path d="M3 18l1 1 2-2" />
    </svg>
  );
}

const TYPE_OPTIONS: Array<{ value: QuestionType | "mixed"; label: string }> = [
  { value: "multiple-choice", label: "Pilihan Ganda" },
  { value: "complex-multiple-choice", label: "Pilihan Ganda Kompleks" },
  { value: "true-false", label: "Benar / Salah" },
  { value: "essay", label: "Esai" },
  { value: "mixed", label: "Campuran" },
];
const DIFFICULTY_OPTIONS = [
  { value: "mudah", label: "Mudah" },
  { value: "sedang", label: "Sedang" },
  { value: "sulit", label: "Sulit" },
  { value: "mixed", label: "Campuran" },
];
const BLOOM_OPTIONS = ["C1", "C2", "C3", "C4", "C5", "C6", "Campuran"];

function makeId() {
  return `ai_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg =
      (data &&
        typeof (data as any).error === "string" &&
        (data as any).error) ||
      `Permintaan gagal (${resp.status})`;
    throw new Error(msg);
  }
  return data as T;
}

function normalizeDraftForSave(
  draft: GeneratedQuestionDraft,
): Omit<Question, "id"> {
  const type = draft.type;
  let options = Array.isArray(draft.options)
    ? draft.options.map((o) => String(o).trim()).filter(Boolean)
    : [];
  let correctAnswer = String(draft.correctAnswer || "").trim();
  if (type === "true-false") {
    options = ["Benar", "Salah"];
    correctAnswer = correctAnswer.toLowerCase() === "salah" ? "Salah" : "Benar";
  } else if (type === "essay") {
    options = [];
    if (!correctAnswer)
      correctAnswer = "Jawaban dinilai berdasarkan rubrik guru.";
  } else {
    options = options.slice(0, 6);
    if (options.length < 2)
      throw new Error("Setiap soal pilihan harus memiliki minimal 2 opsi.");
    if (type === "multiple-choice") {
      const answer = correctAnswer.trim();

      const optionIndex = answer.match(/^([A-F])(?:[.)]|\s|$)/i);

      if (optionIndex) {
        const index = optionIndex[1].toUpperCase().charCodeAt(0) - 65;

        if (index >= 0 && index < options.length) {
          correctAnswer = options[index];
        }
      } else if (!options.includes(answer)) {
        throw new Error("Kunci jawaban tidak cocok dengan opsi yang tersedia.");
      }
    }
  }
  return {
    type,
    text: String(draft.text || "").trim(),
    options,
    optionImages: options.length > 0 ? options.map(() => null) : [],
    correctAnswer,
    points: Math.max(1, Number(draft.points || 10)),
    explanation: String(draft.explanation || "").trim(),
  };
}

export const TeacherAIAssistantPanel: React.FC<
  TeacherAIAssistantPanelProps
> = ({
  exams,
  currentUser,
  globalConfig,
  onAddQuestionsBatch,
  onShowToast,
}) => {
  const [activeFeature, setActiveFeature] = useState<AIFeatureKey>("generate");
  const [subject, setSubject] = useState("");
  const [classLevel, setClassLevel] = useState("");
  const [topic, setTopic] = useState("");
  const [learningObjective, setLearningObjective] = useState("");
  const [questionCount, setQuestionCount] = useState(5);
  const [questionType, setQuestionType] = useState<QuestionType | "mixed">(
    "multiple-choice",
  );
  const [difficulty, setDifficulty] = useState<
    "mudah" | "sedang" | "sulit" | "mixed"
  >("sedang");
  const [bloomLevel, setBloomLevel] = useState("Campuran");
  const [extraInstruction, setExtraInstruction] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "info" | "success" | "error";
    text: string;
  } | null>(null);
  const [drafts, setDrafts] = useState<GeneratedQuestionDraft[]>([]);
  const [selectedExamTarget, setSelectedExamTarget] = useState("");
  const [aiStatus, setAiStatus] = useState<AIStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const manageableExams = useMemo(() => {
    return exams
      .filter((exam) => isExamManageableByUser(exam, currentUser, globalConfig))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }, [exams, currentUser, globalConfig]);

  useEffect(() => {
    if (!selectedExamTarget && manageableExams.length > 0) {
      setSelectedExamTarget(manageableExams[0].id);
    }
  }, [manageableExams, selectedExamTarget]);

  useEffect(() => {
    let mounted = true;
    setStatusLoading(true);
    apiJson<AIStatusResponse>("/api/ai/status")
      .then((data) => {
        if (mounted) setAiStatus(data);
      })
      .catch((err) => {
        if (mounted)
          setAiStatus({
            configured: false,
            message:
              err instanceof Error ? err.message : "Gagal memuat status AI.",
          });
      })
      .finally(() => {
        if (mounted) setStatusLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const aiConfigured = Boolean(aiStatus?.configured);
  const selectedCount = useMemo(
    () => drafts.filter((d) => d.selected).length,
    [drafts],
  );
  const maxQuestions = Math.max(
    1,
    Math.min(20, Number(aiStatus?.maxQuestions || 10)),
  );

  const handleGenerate = async () => {
    setStatusMessage(null);
    if (!topic.trim() && !learningObjective.trim()) {
      setStatusMessage({
        type: "error",
        text: "Isi materi/topik atau tujuan pembelajaran terlebih dahulu.",
      });
      return;
    }
    if (!aiConfigured) {
      setStatusMessage({
        type: "error",
        text: aiStatus?.message || "AI belum dikonfigurasi di server.",
      });
      return;
    }
    setIsGenerating(true);
    try {
      const data = await apiJson<{
        ok: boolean;
        questions: Array<Partial<GeneratedQuestionDraft>>;
      }>("/api/ai/generate-questions", {
        method: "POST",
        body: JSON.stringify({
          feature: activeFeature,

          subject,
          classLevel,
          topic,
          learningObjective,

          questionCount: Math.min(maxQuestions, Math.max(1, questionCount)),

          questionType,
          difficulty,
          bloomLevel,
          extraInstruction,
        }),
      });
      const next = (Array.isArray(data.questions) ? data.questions : [])
        .map((q) => ({
          id: makeId(),
          selected: true,
          type: (q.type as QuestionType) || "multiple-choice",
          text: String(q.text || ""),
          options: Array.isArray(q.options)
            ? q.options.map((o) => String(o))
            : [],
          correctAnswer: String(q.correctAnswer || ""),
          explanation: String(q.explanation || ""),
          cognitiveLevel: String(q.cognitiveLevel || "C1"),
          difficulty:
            (q.difficulty as "mudah" | "sedang" | "sulit") || "sedang",
          points: Number(q.points || 10),
        }))
        .filter((q) => q.text.trim());
      setDrafts(next);
      setStatusMessage({
        type: "success",
        text: `Berhasil generate ${next.length} soal. Review dulu sebelum disimpan ke Bank Soal.`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal generate soal AI.",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const updateDraft = (id: string, patch: Partial<GeneratedQuestionDraft>) => {
    setDrafts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };
  const removeDraft = (id: string) =>
    setDrafts((prev) => prev.filter((item) => item.id !== id));

  const handleSaveToBank = async () => {
    setStatusMessage(null);
    if (drafts.length === 0) {
      setStatusMessage({
        type: "error",
        text: "Belum ada hasil soal untuk disimpan.",
      });
      return;
    }
    const selected = drafts.filter((d) => d.selected);
    if (selected.length === 0) {
      setStatusMessage({
        type: "error",
        text: "Pilih minimal satu soal yang akan disimpan.",
      });
      return;
    }
    if (!selectedExamTarget) {
      setStatusMessage({
        type: "error",
        text: "Pilih paket ujian tujuan terlebih dahulu.",
      });
      return;
    }
    const target = manageableExams.find((e) => e.id === selectedExamTarget);
    if (!target) {
      setStatusMessage({
        type: "error",
        text: "Paket ujian tujuan tidak valid atau tidak dapat diakses.",
      });
      return;
    }

    try {
      setIsSaving(true);
      const payloads = selected.map(normalizeDraftForSave);
      const invalid = payloads.find((p) => !p.text.trim());
      if (invalid)
        throw new Error(
          "Ada soal kosong. Lengkapi teks soal sebelum menyimpan.",
        );
      await onAddQuestionsBatch(
        target.id,
        payloads,
        `AI Assistant (${selected.length} soal)`,
      );
      setStatusMessage({
        type: "success",
        text: `${selected.length} soal berhasil disimpan ke "${target.title}".`,
      });
      onShowToast(`${selected.length} soal AI disimpan ke ${target.title}`);
      setDrafts((prev) => prev.filter((d) => !d.selected));
    } catch (err) {
      setStatusMessage({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan soal ke Bank Soal.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-100 text-emerald-700 text-[11px] font-bold mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              Fitur Baru Guru
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
              AI Assistant
            </h2>
            <p className="mt-1 text-sm text-slate-500 max-w-2xl">
              Asisten cerdas untuk membantu guru membuat, menganalisis, dan
              mengelola soal.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <div
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold ${aiConfigured ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-amber-50 border-amber-200 text-amber-700"}`}
            >
              <span
                className={`w-2 h-2 rounded-full ${statusLoading ? "bg-slate-400" : aiConfigured ? "bg-emerald-500" : "bg-amber-500"}`}
              />
              Status AI:{" "}
              {statusLoading
                ? "Memeriksa..."
                : aiConfigured
                  ? "Aktif"
                  : "Belum Dikonfigurasi"}
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <Bot className="w-3.5 h-3.5" />
              Provider: {(aiStatus?.provider || "gemini").toUpperCase()}
              {aiStatus?.model ? ` / ${aiStatus.model}` : ""}
            </div>
          </div>
        </div>
        {!statusLoading && !aiConfigured && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-3">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">AI belum siap dipakai.</p>
              <p className="text-amber-700/90 mt-0.5">
                {aiStatus?.message ||
                  "Konfigurasikan GEMINI_API_KEY di server."}
              </p>
            </div>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {FEATURE_CARDS.map((feature) => {
          const Icon = feature.icon;
          const active = activeFeature === feature.key;
          return (
            <button
              key={feature.key}
              type="button"
              onClick={() => setActiveFeature(feature.key)}
              className={`text-left rounded-2xl border p-4 transition-all ${active ? "border-emerald-300 bg-emerald-50/40 shadow-sm" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"}`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${feature.tone}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">
                    {feature.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    {feature.description}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-[1.05fr_1.45fr] gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Parameter Generate
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Atur kebutuhan soal sebelum generate.
              </p>
            </div>
            <span className="text-[11px] px-2 py-1 rounded-md bg-slate-100 text-slate-600 font-semibold border border-slate-200">
              {FEATURE_CARDS.find((f) => f.key === activeFeature)?.title}
            </span>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Mata Pelajaran
                </span>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                  placeholder="Contoh: Matematika"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Kelas
                </span>
                <input
                  value={classLevel}
                  onChange={(e) => setClassLevel(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                  placeholder="Contoh: X IPA 1"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700">
                Materi / Topik
              </span>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                placeholder="Contoh: Persamaan kuadrat"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700">
                Tujuan Pembelajaran
              </span>
              <textarea
                value={learningObjective}
                onChange={(e) => setLearningObjective(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 resize-y"
                placeholder="Contoh: Siswa dapat menyelesaikan persamaan kuadrat..."
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Jumlah Soal
                </span>
                <input
                  type="number"
                  min={1}
                  max={maxQuestions}
                  value={questionCount}
                  onChange={(e) => {
                    const value = Number(e.target.value || 1);

                    setQuestionCount(
                      Math.min(maxQuestions, Math.max(1, value)),
                    );
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Jenis Soal
                </span>
                <div className="relative mt-1">
                  <select
                    value={questionType}
                    onChange={(e) =>
                      setQuestionType(e.target.value as QuestionType | "mixed")
                    }
                    className="w-full appearance-none rounded-xl border border-slate-200 px-3 py-2.5 pr-9 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 bg-white"
                  >
                    {TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Tingkat Kesulitan
                </span>
                <div className="relative mt-1">
                  <select
                    value={difficulty}
                    onChange={(e) =>
                      setDifficulty(
                        e.target.value as
                          | "mudah"
                          | "sedang"
                          | "sulit"
                          | "mixed",
                      )
                    }
                    className="w-full appearance-none rounded-xl border border-slate-200 px-3 py-2.5 pr-9 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 bg-white"
                  >
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Level Kognitif (Bloom)
                </span>
                <div className="relative mt-1">
                  <select
                    value={bloomLevel}
                    onChange={(e) => setBloomLevel(e.target.value)}
                    className="w-full appearance-none rounded-xl border border-slate-200 px-3 py-2.5 pr-9 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 bg-white"
                  >
                    {BLOOM_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
            </div>
            <label className="block">
              <span className="text-xs font-semibold text-slate-700">
                Instruksi Tambahan (opsional)
              </span>
              <textarea
                value={extraInstruction}
                onChange={(e) => setExtraInstruction(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 resize-y"
                placeholder="Contoh: gunakan konteks kehidupan sehari-hari, hindari soal ambigu..."
              />
            </label>
            {activeFeature === "document" && (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-700">
                  Upload Dokumen (PDF/DOCX)
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  UI disiapkan. Generate dari dokumen akan diaktifkan pada tahap
                  berikutnya.
                </p>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  disabled
                  className="mt-3 block w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-200 file:px-3 file:py-2 file:text-xs file:font-semibold"
                />
              </div>
            )}
            <div className="pt-2 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {isGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isGenerating
                  ? "Sedang memproses AI..."
                  : activeFeature === "review"
                    ? "Analisis dan Review Soal"
                    : activeFeature === "explanation"
                      ? "Generate Pembahasan"
                      : activeFeature === "document"
                        ? "Generate dari Dokumen"
                        : "Generate Soal"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrafts([]);
                  setStatusMessage(null);
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors"
              >
                Bersihkan Hasil
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Batas aman: maksimal {maxQuestions} soal per generate.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Hasil Generate (Review Guru)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Hasil AI tidak disimpan otomatis. Guru harus review lalu simpan
                manual.
              </p>
            </div>
            <div className="text-xs text-slate-500">
              Dipilih:{" "}
              <span className="font-bold text-slate-800">{selectedCount}</span>{" "}
              / {drafts.length}
            </div>
          </div>

          {statusMessage && (
            <div
              className={`mb-4 rounded-xl border px-4 py-3 text-sm flex gap-2 ${statusMessage.type === "error" ? "bg-rose-50 border-rose-200 text-rose-700" : statusMessage.type === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-blue-50 border-blue-200 text-blue-700"}`}
            >
              {statusMessage.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <p>{statusMessage.text}</p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 mb-4">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-4 lg:items-end">
              <div className="min-w-0">
                <label
                  htmlFor="ai-target-exam"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Target Paket Ujian / Bank Soal
                </label>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Pilih paket tujuan. Soal terpilih akan disimpan lewat
                  mekanisme batch Bank Soal existing.
                </p>
                <div id="ai-target-exam" className="mt-2">
                  <AnimatedDropdown
                    value={selectedExamTarget}
                    options={manageableExams.map((exam) => ({
                      value: exam.id,
                      label: exam.title,
                      description: exam.subject,
                    }))}
                    onChange={setSelectedExamTarget}
                    placeholder={
                      manageableExams.length === 0
                        ? "Belum ada paket ujian yang dapat dikelola"
                        : "Pilih paket ujian tujuan"
                    }
                    ariaLabel="Target Paket Ujian / Bank Soal"
                    disabled={manageableExams.length === 0}
                    fullWidth
                    buttonClassName="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800"
                    menuClassName="max-w-[calc(100vw-3rem)]"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveToBank}
                disabled={isSaving || manageableExams.length === 0}
                className="inline-flex min-h-[44px] w-full lg:w-auto items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {isSaving ? "Menyimpan..." : "Simpan ke Bank Soal"}
              </button>
            </div>
          </div>

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto mb-3">
                <Sparkles className="w-5 h-5 text-slate-500" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                Belum ada hasil generate
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Isi parameter lalu klik Generate Soal.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[70vh] overflow-auto pr-1">
              {drafts.map((draft, index) => (
                <article
                  key={draft.id}
                  className="rounded-xl border border-slate-200 p-4 bg-white"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        onChange={(e) =>
                          updateDraft(draft.id, { selected: e.target.checked })
                        }
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">
                            Soal {index + 1}
                          </p>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">
                            {draft.type}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100 font-semibold">
                            {draft.cognitiveLevel}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-100 font-semibold">
                            {draft.difficulty}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          navigator.clipboard
                            ?.writeText(draft.text)
                            .catch(() => {})
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                      >
                        <Copy className="w-3.5 h-3.5" /> Salin
                      </button>
                      <button
                        type="button"
                        onClick={() => removeDraft(draft.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 text-xs text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Hapus
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 space-y-3">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">
                        Pertanyaan
                      </span>
                      <textarea
                        value={draft.text}
                        onChange={(e) =>
                          updateDraft(draft.id, { text: e.target.value })
                        }
                        rows={3}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                      />
                    </label>
                    {draft.options.length > 0 && (
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-slate-600">
                          Opsi Jawaban
                        </span>
                        {draft.options.map((opt, optIndex) => (
                          <input
                            key={`${draft.id}-${optIndex}`}
                            value={opt}
                            onChange={(e) => {
                              const next = [...draft.options];
                              next[optIndex] = e.target.value;
                              updateDraft(draft.id, { options: next });
                            }}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                          />
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-[11px] font-semibold text-slate-600">
                          Kunci Jawaban
                        </span>
                        <textarea
                          value={draft.correctAnswer}
                          onChange={(e) =>
                            updateDraft(draft.id, {
                              correctAnswer: e.target.value,
                            })
                          }
                          rows={2}
                          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-semibold text-slate-600">
                          Poin
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={draft.points}
                          onChange={(e) =>
                            updateDraft(draft.id, {
                              points: Number(e.target.value || 1),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                        />
                      </label>
                    </div>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">
                        Pembahasan
                      </span>
                      <textarea
                        value={draft.explanation}
                        onChange={(e) =>
                          updateDraft(draft.id, { explanation: e.target.value })
                        }
                        rows={3}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300"
                      />
                    </label>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[11px] text-slate-600 flex gap-2">
            <Settings2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-500" />
            <p>
              API key disimpan di server (env). Frontend hanya memanggil
              endpoint `/api/ai/*`. Simpan ke Bank Soal menggunakan endpoint
              batch existing dan tetap memerlukan review guru.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
