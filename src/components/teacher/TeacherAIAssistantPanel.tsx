import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import { QuestionType } from '../../types';

type AIFeatureKey = 'generate' | 'mcq' | 'hots' | 'document' | 'review' | 'explanation';

type GeneratedQuestionDraft = {
  id: string;
  selected: boolean;
  type: QuestionType;
  text: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  cognitiveLevel: string;
  difficulty: 'mudah' | 'sedang' | 'sulit';
  points: number;
};

const FEATURE_CARDS: Array<{
  key: AIFeatureKey;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}> = [
  {
    key: 'generate',
    title: 'Generate Soal Otomatis',
    description: 'Buat soal dari materi/topik pembelajaran dengan parameter yang bisa diatur.',
    icon: Wand2,
    tone: 'bg-indigo-50 text-indigo-700 border-indigo-100',
  },
  {
    key: 'mcq',
    title: 'Generate Pilihan Ganda',
    description: 'Hasilkan soal PG dengan opsi A-E, kunci jawaban, dan pembahasan.',
    icon: ListChecksIcon,
    tone: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  },
  {
    key: 'hots',
    title: 'Generate Soal HOTS',
    description: 'Soal analisis/penalaran (C4-C6) dengan konteks dan studi kasus.',
    icon: Brain,
    tone: 'bg-amber-50 text-amber-700 border-amber-100',
  },
  {
    key: 'document',
    title: 'Generate dari Dokumen',
    description: 'Upload PDF/DOCX lalu buat soal berdasarkan isi materi (perlu konfigurasi API).',
    icon: FileText,
    tone: 'bg-sky-50 text-sky-700 border-sky-100',
  },
  {
    key: 'review',
    title: 'Analisis dan Review Soal',
    description: 'Periksa kejelasan, kunci, distraktor, dan potensi ambiguitas soal.',
    icon: FileSearch,
    tone: 'bg-rose-50 text-rose-700 border-rose-100',
  },
  {
    key: 'explanation',
    title: 'Generate Pembahasan',
    description: 'Buat pembahasan jawaban benar dengan bahasa yang mudah dipahami siswa.',
    icon: BookOpen,
    tone: 'bg-violet-50 text-violet-700 border-violet-100',
  },
];

function ListChecksIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M10 6h11" /><path d="M10 12h11" /><path d="M10 18h11" /><path d="M3 6l1 1 2-2" /><path d="M3 12l1 1 2-2" /><path d="M3 18l1 1 2-2" />
    </svg>
  );
}

const TYPE_OPTIONS: Array<{ value: QuestionType | 'mixed'; label: string }> = [
  { value: 'multiple-choice', label: 'Pilihan Ganda' },
  { value: 'complex-multiple-choice', label: 'Pilihan Ganda Kompleks' },
  { value: 'true-false', label: 'Benar / Salah' },
  { value: 'essay', label: 'Esai' },
  { value: 'mixed', label: 'Campuran' },
];

const DIFFICULTY_OPTIONS = [
  { value: 'mudah', label: 'Mudah' },
  { value: 'sedang', label: 'Sedang' },
  { value: 'sulit', label: 'Sulit' },
  { value: 'mixed', label: 'Campuran' },
];

const BLOOM_OPTIONS = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'Campuran'];

function makeId() {
  return `ai_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildPreviewDrafts(params: {
  count: number;
  type: QuestionType | 'mixed';
  difficulty: 'mudah' | 'sedang' | 'sulit' | 'mixed';
  bloom: string;
  topic: string;
  subject: string;
}): GeneratedQuestionDraft[] {
  const safeCount = Math.min(10, Math.max(1, params.count));
  const topic = params.topic.trim() || 'materi pembelajaran';
  const subject = params.subject.trim() || 'Mata pelajaran';
  const types: QuestionType[] = ['multiple-choice', 'complex-multiple-choice', 'true-false', 'essay'];
  const difficulties: Array<'mudah' | 'sedang' | 'sulit'> = ['mudah', 'sedang', 'sulit'];
  const blooms = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'];

  return Array.from({ length: safeCount }).map((_, index) => {
    const type = params.type === 'mixed' ? types[index % types.length] : params.type;
    const difficulty = params.difficulty === 'mixed' ? difficulties[index % difficulties.length] : params.difficulty;
    const cognitiveLevel = params.bloom === 'Campuran' ? blooms[index % blooms.length] : params.bloom;
    const baseText = `[Pratinjau UI] ${subject}: buat soal ${type} tentang ${topic} (belum terhubung ke AI).`;

    if (type === 'true-false') {
      return {
        id: makeId(),
        selected: true,
        type,
        text: `${baseText} Pernyataan: Konsep utama ${topic} perlu dipahami sebelum mengerjakan soal.`,
        options: ['Benar', 'Salah'],
        correctAnswer: 'Benar',
        explanation: `Contoh pembahasan: pernyataan dinilai berdasarkan pemahaman konsep ${topic}.`,
        cognitiveLevel,
        difficulty,
        points: 10,
      };
    }

    if (type === 'essay') {
      return {
        id: makeId(),
        selected: true,
        type,
        text: `${baseText} Jelaskan pemahaman Anda tentang ${topic}.`,
        options: [],
        correctAnswer: `Jawaban memuat penjelasan konsep ${topic} secara tepat dan runtut.`,
        explanation: `Pembahasan: jawaban dinilai dari ketepatan konsep, kelengkapan, dan kejelasan penalaran.`,
        cognitiveLevel,
        difficulty,
        points: 20,
      };
    }

    const options = [
      `Pilihan A terkait ${topic}`,
      `Pilihan B terkait ${topic}`,
      `Pilihan C terkait ${topic}`,
      `Pilihan D terkait ${topic}`,
      ...(type === 'multiple-choice' ? [`Pilihan E terkait ${topic}`] : []),
    ];

    return {
      id: makeId(),
      selected: true,
      type,
      text: baseText,
      options,
      correctAnswer: type === 'complex-multiple-choice' ? 'Pilihan A terkait ' + topic + ' || Pilihan C terkait ' + topic : options[0],
      explanation: `Pembahasan contoh: jawaban benar karena sesuai dengan konsep ${topic}.`,
      cognitiveLevel,
      difficulty,
      points: type === 'complex-multiple-choice' ? 15 : 10,
    };
  });
}

export const TeacherAIAssistantPanel: React.FC = () => {
  const [activeFeature, setActiveFeature] = useState<AIFeatureKey>('generate');
  const [subject, setSubject] = useState('');
  const [classLevel, setClassLevel] = useState('');
  const [topic, setTopic] = useState('');
  const [learningObjective, setLearningObjective] = useState('');
  const [questionCount, setQuestionCount] = useState(5);
  const [questionType, setQuestionType] = useState<QuestionType | 'mixed'>('multiple-choice');
  const [difficulty, setDifficulty] = useState<'mudah' | 'sedang' | 'sulit' | 'mixed'>('sedang');
  const [bloomLevel, setBloomLevel] = useState('Campuran');
  const [extraInstruction, setExtraInstruction] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [drafts, setDrafts] = useState<GeneratedQuestionDraft[]>([]);
  const [selectedExamTarget, setSelectedExamTarget] = useState('');

  const aiConfigured = false; // Tahap UI: backend AI belum dihubungkan

  const selectedCount = useMemo(() => drafts.filter((d) => d.selected).length, [drafts]);

  const handleGenerate = async () => {
    setStatusMessage(null);
    if (!topic.trim() && !learningObjective.trim()) {
      setStatusMessage({ type: 'error', text: 'Isi materi/topik atau tujuan pembelajaran terlebih dahulu.' });
      return;
    }

    setIsGenerating(true);
    // Tahap UI: simulasi pratinjau lokal agar alur bisa diuji tanpa API AI.
    await new Promise((resolve) => window.setTimeout(resolve, 700));
    const preview = buildPreviewDrafts({
      count: questionCount,
      type: questionType,
      difficulty,
      bloom: bloomLevel,
      topic,
      subject,
    });
    setDrafts(preview);
    setIsGenerating(false);
    setStatusMessage({
      type: 'info',
      text: 'Pratinjau UI dibuat lokal (belum terhubung ke AI/backend). Integrasi API AI dilakukan pada tahap berikutnya.',
    });
  };

  const updateDraft = (id: string, patch: Partial<GeneratedQuestionDraft>) => {
    setDrafts((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSaveToBank = () => {
    if (drafts.length === 0) {
      setStatusMessage({ type: 'error', text: 'Belum ada hasil soal untuk disimpan.' });
      return;
    }
    if (selectedCount === 0) {
      setStatusMessage({ type: 'error', text: 'Pilih minimal satu soal yang akan disimpan.' });
      return;
    }
    if (!selectedExamTarget.trim()) {
      setStatusMessage({ type: 'error', text: 'Pilih paket ujian/bank soal tujuan terlebih dahulu (integrasi penyimpanan tahap berikutnya).' });
      return;
    }
    setStatusMessage({
      type: 'info',
      text: `Siap disimpan: ${selectedCount} soal ke paket tujuan. Integrasi simpan ke Bank Soal existing akan diaktifkan pada tahap terakhir.`,
    });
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
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">AI Assistant</h2>
            <p className="mt-1 text-sm text-slate-500 max-w-2xl">
              Asisten cerdas untuk membantu guru membuat, menganalisis, dan mengelola soal.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <div className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold ${aiConfigured ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-700'}`}>
              <span className={`w-2 h-2 rounded-full ${aiConfigured ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              Status AI: {aiConfigured ? 'Aktif' : 'Belum Dikonfigurasi'}
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <Bot className="w-3.5 h-3.5" />
              Provider: Gemini (server-side)
            </div>
          </div>
        </div>

        {!aiConfigured && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-3">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Mode pratinjau UI (aman).</p>
              <p className="text-amber-700/90 mt-0.5">
                Halaman ini sudah ditambahkan tanpa mengubah fitur existing. Integrasi API AI dan penyimpanan ke Bank Soal akan diaktifkan bertahap.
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
              className={`text-left rounded-2xl border p-4 transition-all ${active ? 'border-emerald-300 bg-emerald-50/40 shadow-sm' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'}`}
            >
              <div className="flex items-start gap-3">
                <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${feature.tone}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{feature.title}</p>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">{feature.description}</p>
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
              <h3 className="text-sm font-bold text-slate-900">Parameter Generate</h3>
              <p className="text-xs text-slate-500 mt-0.5">Atur kebutuhan soal sebelum generate.</p>
            </div>
            <span className="text-[11px] px-2 py-1 rounded-md bg-slate-100 text-slate-600 font-semibold border border-slate-200">
              {FEATURE_CARDS.find((f) => f.key === activeFeature)?.title}
            </span>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Mata Pelajaran</span>
                <input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" placeholder="Contoh: Matematika" />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Kelas</span>
                <input value={classLevel} onChange={(e) => setClassLevel(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" placeholder="Contoh: X IPA 1" />
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Materi / Topik</span>
              <input value={topic} onChange={(e) => setTopic(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" placeholder="Contoh: Persamaan kuadrat" />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Tujuan Pembelajaran</span>
              <textarea value={learningObjective} onChange={(e) => setLearningObjective(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 resize-y" placeholder="Contoh: Siswa dapat menyelesaikan persamaan kuadrat..." />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Jumlah Soal</span>
                <input type="number" min={1} max={20} value={questionCount} onChange={(e) => setQuestionCount(Number(e.target.value || 1))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Jenis Soal</span>
                <div className="relative mt-1">
                  <select value={questionType} onChange={(e) => setQuestionType(e.target.value as QuestionType | 'mixed')} className="w-full appearance-none rounded-xl border border-slate-200 px-3 py-2.5 pr-9 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 bg-white">
                    {TYPE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Tingkat Kesulitan</span>
                <div className="relative mt-1">
                  <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as 'mudah' | 'sedang' | 'sulit' | 'mixed')} className="w-full appearance-none rounded-xl border border-slate-200 px-3 py-2.5 pr-9 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 bg-white">
                    {DIFFICULTY_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Level Kognitif (Bloom)</span>
                <div className="relative mt-1">
                  <select value={bloomLevel} onChange={(e) => setBloomLevel(e.target.value)} className="w-full appearance-none rounded-xl border border-slate-200 px-3 py-2.5 pr-9 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 bg-white">
                    {BLOOM_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Instruksi Tambahan (opsional)</span>
              <textarea value={extraInstruction} onChange={(e) => setExtraInstruction(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300 resize-y" placeholder="Contoh: gunakan konteks kehidupan sehari-hari, hindari soal ambigu..." />
            </label>

            {activeFeature === 'document' && (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-700">Upload Dokumen (PDF/DOCX)</p>
                <p className="text-[11px] text-slate-500 mt-1">UI disiapkan. Proses baca dokumen + generate akan diaktifkan saat integrasi backend AI.</p>
                <input type="file" accept=".pdf,.doc,.docx" disabled className="mt-3 block w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-200 file:px-3 file:py-2 file:text-xs file:font-semibold" />
              </div>
            )}

            <div className="pt-2 flex flex-col sm:flex-row gap-2">
              <button type="button" onClick={handleGenerate} disabled={isGenerating} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors">
                {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {isGenerating ? 'Memproses...' : 'Generate (Pratinjau UI)'}
              </button>
              <button type="button" onClick={() => { setDrafts([]); setStatusMessage(null); }} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors">
                Bersihkan Hasil
              </button>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Hasil Generate (Preview / Review Guru)</h3>
              <p className="text-xs text-slate-500 mt-0.5">Hasil AI tidak disimpan otomatis. Guru harus review lalu simpan manual.</p>
            </div>
            <div className="text-xs text-slate-500">
              Dipilih: <span className="font-bold text-slate-800">{selectedCount}</span> / {drafts.length}
            </div>
          </div>

          {statusMessage && (
            <div className={`mb-4 rounded-xl border px-4 py-3 text-sm flex gap-2 ${statusMessage.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : statusMessage.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-blue-50 border-blue-200 text-blue-700'}`}>
              {statusMessage.type === 'success' ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}
              <p>{statusMessage.text}</p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 mb-4">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Target Paket Ujian / Bank Soal</span>
                <input value={selectedExamTarget} onChange={(e) => setSelectedExamTarget(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" placeholder="Tahap integrasi: pilih paket ujian tujuan" />
                <p className="mt-1 text-[11px] text-slate-500">Tahap berikutnya: dropdown paket ujian existing + simpan lewat endpoint batch existing.</p>
              </label>
              <button type="button" onClick={handleSaveToBank} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition-colors">
                <Save className="w-4 h-4" />
                Simpan ke Bank Soal
              </button>
            </div>
          </div>

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto mb-3">
                <Sparkles className="w-5 h-5 text-slate-500" />
              </div>
              <p className="text-sm font-semibold text-slate-800">Belum ada hasil generate</p>
              <p className="text-xs text-slate-500 mt-1">Isi parameter lalu klik Generate untuk melihat pratinjau alur UI.</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[70vh] overflow-auto pr-1">
              {drafts.map((draft, index) => (
                <article key={draft.id} className="rounded-xl border border-slate-200 p-4 bg-white">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                      <input type="checkbox" checked={draft.selected} onChange={(e) => updateDraft(draft.id, { selected: e.target.checked })} className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">Soal {index + 1}</p>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">{draft.type}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100 font-semibold">{draft.cognitiveLevel}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-100 font-semibold">{draft.difficulty}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => navigator.clipboard?.writeText(draft.text).catch(() => {})} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50">
                        <Copy className="w-3.5 h-3.5" /> Salin
                      </button>
                      <button type="button" onClick={() => removeDraft(draft.id)} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 text-xs text-rose-600 hover:bg-rose-50">
                        <Trash2 className="w-3.5 h-3.5" /> Hapus
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 space-y-3">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Pertanyaan</span>
                      <textarea value={draft.text} onChange={(e) => updateDraft(draft.id, { text: e.target.value })} rows={3} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" />
                    </label>

                    {draft.options.length > 0 && (
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-slate-600">Opsi Jawaban</span>
                        {draft.options.map((opt, optIndex) => (
                          <input key={`${draft.id}-${optIndex}`} value={opt} onChange={(e) => {
                            const next = [...draft.options];
                            next[optIndex] = e.target.value;
                            updateDraft(draft.id, { options: next });
                          }} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" />
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-[11px] font-semibold text-slate-600">Kunci Jawaban</span>
                        <textarea value={draft.correctAnswer} onChange={(e) => updateDraft(draft.id, { correctAnswer: e.target.value })} rows={2} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-semibold text-slate-600">Poin</span>
                        <input type="number" min={1} value={draft.points} onChange={(e) => updateDraft(draft.id, { points: Number(e.target.value || 1) })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" />
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Pembahasan</span>
                      <textarea value={draft.explanation} onChange={(e) => updateDraft(draft.id, { explanation: e.target.value })} rows={3} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-100 focus:border-emerald-300" />
                    </label>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[11px] text-slate-600 flex gap-2">
            <Settings2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-500" />
            <p>
              Tahap ini hanya UI/pratinjau. Tidak ada data dummy yang disimpan ke database, tidak ada API key di frontend, dan tidak ada perubahan pada endpoint Bank Soal existing.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
