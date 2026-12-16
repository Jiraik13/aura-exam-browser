import React, { memo, useMemo, useState } from 'react';
import {
  AlignLeft,
  AlignRight,
  BookOpen,
  Eye,
  EyeOff,
  Languages,
  Sigma,
  Sparkles,
} from 'lucide-react';
import { renderKatexSafe } from '../../utils/richQuestionContent';

export type TextDirectionMode = 'auto' | 'ltr' | 'rtl';

interface MathPreset {
  label: string;
  latex: string;
  display?: boolean;
}

const MATH_CATEGORIES: Array<{
  id: string;
  label: string;
  presets: MathPreset[];
}> = [
  {
    id: 'fractions',
    label: 'Pecahan & Akar',
    presets: [
      { label: 'Pecahan a/b', latex: '\\frac{a}{b}' },
      { label: 'Pecahan Campuran', latex: '2\\frac{3}{4}' },
      { label: 'Pangkat x²', latex: 'x^{2}' },
      { label: 'Indeks aₙ', latex: 'a_{n}' },
      { label: 'Akar √x', latex: '\\sqrt{x}' },
      { label: 'Akar Pangkat n', latex: '\\sqrt[n]{x}' },
      { label: 'Nilai Mutlak', latex: '|x - a|' },
      { label: 'Persamaan Kuadrat', latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', display: true },
    ],
  },
  {
    id: 'calculus',
    label: 'Aljabar & Kalkulus',
    presets: [
      { label: 'Limit', latex: '\\lim_{x \\to 0} \\frac{\\sin x}{x}' },
      { label: 'Turunan d/dx', latex: '\\frac{d}{dx}\\left(f(x)\\right)' },
      { label: 'Integral Tak Tentu', latex: '\\int f(x)\\,dx' },
      { label: 'Integral Tentu', latex: '\\int_{a}^{b} f(x)\\,dx' },
      { label: 'Sigma (Deret)', latex: '\\sum_{i=1}^{n} x_{i}' },
      { label: 'Logaritma', latex: '\\log_{a}(b)' },
      { label: 'Fungsi Piecewise', latex: 'f(x) = \\begin{cases} x + 1, & x \\ge 0 \\\\ -x, & x < 0 \\end{cases}', display: true },
      { label: 'Kombinasi C(n,k)', latex: '\\binom{n}{k} = \\frac{n!}{k!(n-k)!}' },
    ],
  },
  {
    id: 'matrix_trig',
    label: 'Matriks & Trig',
    presets: [
      { label: 'Matriks 2×2', latex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', display: true },
      { label: 'Matriks 3×3', latex: '\\begin{pmatrix} 1 & 0 & 0 \\\\ 0 & 1 & 0 \\\\ 0 & 0 & 1 \\end{pmatrix}', display: true },
      { label: 'Determinan', latex: '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix} = ad - bc' },
      { label: 'Vektor', latex: '\\vec{v} = \\begin{pmatrix} x \\\\ y \\end{pmatrix}' },
      { label: 'Sinus / Cos / Tan', latex: '\\sin^2\\theta + \\cos^2\\theta = 1' },
      { label: 'Derajat 30°', latex: '30^{\\circ}' },
      { label: 'Pi (π)', latex: '\\pi' },
      { label: 'Theta / Alfa', latex: '\\theta, \\alpha, \\beta' },
    ],
  },
  {
    id: 'symbols',
    label: 'Simbol & Himpunan',
    presets: [
      { label: '×', latex: '\\times' },
      { label: '÷', latex: '\\div' },
      { label: '±', latex: '\\pm' },
      { label: '≠', latex: '\\neq' },
      { label: '≤', latex: '\\le' },
      { label: '≥', latex: '\\ge' },
      { label: '≈', latex: '\\approx' },
      { label: '∞', latex: '\\infty' },
      { label: '∈ (Elemen)', latex: '\\in' },
      { label: '∉', latex: '\\notin' },
      { label: '⊂ (Himp. Bagian)', latex: '\\subset' },
      { label: '∪ (Gabungan)', latex: '\\cup' },
      { label: '∩ (Irisan)', latex: '\\cap' },
      { label: '∅ (Kosong)', latex: '\\emptyset' },
      { label: '⇒ (Implikasi)', latex: '\\Rightarrow' },
      { label: '⇔ (Biimplikasi)', latex: '\\Leftrightarrow' },
    ],
  },
];

const ARABIC_HARAKAT: Array<{ char: string; name: string }> = [
  { char: 'َ', name: 'Fathah' },
  { char: 'ِ', name: 'Kasrah' },
  { char: 'ُ', name: 'Dhammah' },
  { char: 'ْ', name: 'Sukun' },
  { char: 'ّ', name: 'Tasydid' },
  { char: 'ً', name: 'Fathatain' },
  { char: 'ٍ', name: 'Kasratain' },
  { char: 'ٌ', name: 'Dhammatain' },
  { char: 'ٰ', name: 'Alif Khanjariyah' },
  { char: 'آ', name: 'Alif Maddah' },
];

const ARABIC_LETTERS_AND_PUNCT: Array<{ char: string; name: string }> = [
  { char: 'أ', name: 'Alif Hamzah Atas' },
  { char: 'إ', name: 'Alif Hamzah Bawah' },
  { char: 'ؤ', name: 'Waw Hamzah' },
  { char: 'ئ', name: 'Ya Hamzah' },
  { char: 'ء', name: 'Hamzah' },
  { char: 'ة', name: 'Ta Marbutah' },
  { char: 'ى', name: 'Alif Maksurah' },
  { char: '،', name: 'Koma Arab' },
  { char: '؛', name: 'Titik Koma Arab' },
  { char: '؟', name: 'Tanda Tanya Arab' },
  { char: '«', name: 'Kurung Buka Arab' },
  { char: '»', name: 'Kurung Tutup Arab' },
];

const ARABIC_PASSAGE_TEMPLATE = `[bacaan-arab]
اقْرَأِ النَّصَّ التَّالِيَ جَيِّدًا!

ذَهَبَ أَحْمَدُ إِلَى الْمَدْرَسَةِ صَبَاحًا بِالنَّشَاطِ وَالسُّرُورِ، ثُمَّ دَخَلَ الْفَصْلَ لِيَتَعَلَّمَ اللُّغَةَ الْعَرَبِيَّةَ مَعَ أَصْدِقَائِهِ.
[/bacaan-arab]

مَاذَا فَعَلَ أَحْمَدُ فِي الصَّبَاحِ؟`;

export interface MathArabicAuthoringBarProps {
  activeTargetLabel: string;
  directionMode: TextDirectionMode;
  showLivePreview: boolean;
  onChangeDirectionMode: (mode: TextDirectionMode) => void;
  onToggleLivePreview: () => void;
  onInsertSnippet: (snippet: string) => void;
}

export const MathArabicAuthoringBar = memo(function MathArabicAuthoringBar({
  activeTargetLabel,
  directionMode,
  showLivePreview,
  onChangeDirectionMode,
  onToggleLivePreview,
  onInsertSnippet,
}: MathArabicAuthoringBarProps) {
  const [activeTool, setActiveTool] = useState<'none' | 'math' | 'arabic'>('none');
  const [mathCategoryId, setMathCategoryId] = useState<string>(MATH_CATEGORIES[0].id);
  const [customLatex, setCustomLatex] = useState('\\frac{a + b}{c}');
  const [customDisplayMode, setCustomDisplayMode] = useState(false);

  const activeCategory = useMemo(
    () => MATH_CATEGORIES.find((c) => c.id === mathCategoryId) ?? MATH_CATEGORIES[0],
    [mathCategoryId],
  );

  const customPreview = useMemo(
    () => renderKatexSafe(customLatex.trim() || 'x', customDisplayMode),
    [customLatex, customDisplayMode],
  );

  const handleInsertFormula = (latex: string, display = false) => {
    const wrapped = display ? `\n$$${latex}$$\n` : `$${latex}$`;
    onInsertSnippet(wrapped);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
      {/* Main Compact Toolbar */}
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTool((prev) => (prev === 'math' ? 'none' : 'math'))}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
              activeTool === 'math'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <Sigma className="w-3.5 h-3.5" />
            <span>Rumus Matematika</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTool((prev) => (prev === 'arabic' ? 'none' : 'arabic'))}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
              activeTool === 'arabic'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <Languages className="w-3.5 h-3.5" />
            <span>Alat Bahasa Arab & Bacaan</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onInsertSnippet('\n[bacaan-arab]\n\n[/bacaan-arab]\n')
            }
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors whitespace-nowrap"
            title="Tambahkan wadah teks bacaan panjang Bahasa Arab di Pertanyaan"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600" />
            <span>Sisip Kotak Bacaan</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Text Direction Selector */}
          <div
            className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5"
            role="group"
            aria-label="Arah pengetikan teks"
          >
            <button
              type="button"
              onClick={() => onChangeDirectionMode('auto')}
              className={`min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
                directionMode === 'auto'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Deteksi otomatis arah teks Arab atau Latin"
            >
              Auto
            </button>
            <button
              type="button"
              onClick={() => onChangeDirectionMode('ltr')}
              className={`inline-flex items-center gap-1 min-h-[32px] px-2 py-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
                directionMode === 'ltr'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Paksa pengetikan Kiri ke Kanan (Latin / Matematika)"
            >
              <AlignLeft className="w-3 h-3" />
              <span>LTR</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeDirectionMode('rtl')}
              className={`inline-flex items-center gap-1 min-h-[32px] px-2 py-1 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
                directionMode === 'rtl'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Paksa pengetikan Kanan ke Kiri (Bahasa Arab)"
            >
              <AlignRight className="w-3 h-3" />
              <span>RTL Arab</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleLivePreview}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
              showLivePreview
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            {showLivePreview ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            <span>{showLivePreview ? 'Tutup Pratinjau' : 'Pratinjau Soal'}</span>
          </button>
        </div>
      </div>

      {/* Active Target Notice */}
      {activeTool !== 'none' && (
        <div className="px-3.5 py-1.5 bg-white border-t border-slate-200/80 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>
            Target sisip saat ini: <strong className="text-slate-800">{activeTargetLabel}</strong> (klik bidang teks mana pun terlebih dahulu untuk memindahkan target)
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            Format rumus: $...$ (sebaris) · $$...$$ (tengah)
          </span>
        </div>
      )}

      {/* Math Formula Builder Drawer */}
      {activeTool === 'math' && (
        <div className="p-3.5 bg-white border-t border-slate-200 space-y-3.5">
          {/* Category Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {MATH_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setMathCategoryId(cat.id)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  mathCategoryId === cat.id
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Preset Formula Buttons with Live KaTeX Preview */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {activeCategory.presets.map((preset) => {
              const preview = renderKatexSafe(preset.latex, false);
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleInsertFormula(preset.latex, preset.display)}
                  className="p-2.5 min-h-[56px] rounded-lg border border-slate-200 bg-slate-50/60 hover:bg-emerald-50/60 hover:border-emerald-300 text-left transition-colors flex flex-col justify-between gap-1.5 overflow-hidden"
                  title={`Sisipkan ${preset.latex}`}
                >
                  <span className="text-[10px] font-bold text-slate-500 truncate w-full">
                    {preset.label}
                  </span>
                  <span className="text-xs text-slate-900 overflow-x-auto max-w-full block">
                    {preview.ok && preview.html ? (
                      <span dangerouslySetInnerHTML={{ __html: preview.html }} />
                    ) : (
                      <code className="font-mono text-[11px]">{preset.latex}</code>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom Formula Editor + Live Render */}
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="custom-latex-input" className="text-xs font-bold text-slate-700">
                Editor Rumus Kustom (LaTeX)
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customDisplayMode}
                  onChange={(e) => setCustomDisplayMode(e.target.checked)}
                  className="w-3.5 h-3.5 accent-emerald-600"
                />
                <span>Mode Tampilan Tengah ($$...$$)</span>
              </label>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="custom-latex-input"
                type="text"
                dir="ltr"
                value={customLatex}
                onChange={(e) => setCustomLatex(e.target.value)}
                placeholder="Contoh: \int_{0}^{2} (3x^2 + 1)\,dx"
                className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono text-xs focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
              />
              <button
                type="button"
                disabled={!customLatex.trim()}
                onClick={() => handleInsertFormula(customLatex.trim(), customDisplayMode)}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold whitespace-nowrap transition-colors"
              >
                Sisipkan Rumus
              </button>
            </div>

            <div className="px-3.5 py-2.5 rounded-lg bg-white border border-slate-200 min-h-[48px] flex items-center justify-between gap-3 overflow-x-auto">
              <span className="text-[11px] font-semibold text-slate-400 shrink-0">Hasil:</span>
              <div className="flex-1 text-slate-900 overflow-x-auto" dir="ltr">
                {customPreview.ok && customPreview.html ? (
                  <span dangerouslySetInnerHTML={{ __html: customPreview.html }} />
                ) : (
                  <span className="text-xs font-mono text-slate-500">{customLatex}</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Arabic Harakat & Long Reading Tools Drawer */}
      {activeTool === 'arabic' && (
        <div className="p-3.5 bg-white border-t border-slate-200 space-y-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onChangeDirectionMode('rtl');
                onInsertSnippet(ARABIC_PASSAGE_TEMPLATE);
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold whitespace-nowrap transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Muat Contoh Soal Qira&apos;ah (Bacaan Panjang)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeDirectionMode('rtl');
                onInsertSnippet('اقْرَأِ النَّصَّ التَّالِيَ جَيِّدًا ثُمَّ أَجِبْ عَنِ الْأَسْئِلَةِ!\n');
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold whitespace-nowrap transition-colors"
            >
              <span>Sisip Kalimat Perintah Arab</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-slate-600">
              Sisip Harakat (Tashkeel) — klik tepat setelah huruf Arab:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ARABIC_HARAKAT.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => onInsertSnippet(item.char)}
                  title={item.name}
                  className="min-w-[44px] min-h-[42px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-slate-900 font-arabic text-base font-bold flex flex-col items-center justify-center transition-colors"
                >
                  <span className="leading-none">ب{item.char}</span>
                  <span className="text-[9px] font-sans font-medium text-slate-500 mt-0.5">
                    {item.name}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-slate-600">
              Huruf Khusus & Tanda Baca Bahasa Arab:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ARABIC_LETTERS_AND_PUNCT.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => onInsertSnippet(item.char)}
                  title={item.name}
                  className="min-w-[40px] min-h-[40px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 text-slate-900 font-arabic text-lg font-bold transition-colors"
                >
                  {item.char}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default MathArabicAuthoringBar;
