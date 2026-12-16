import React, { memo, useMemo, useState } from 'react';
import { BookOpen, Maximize2, Minimize2 } from 'lucide-react';
import {
  containsArabic,
  isDominantlyArabic,
  parsePassageBlocks,
  renderKatexSafe,
  splitInlineMathSegments,
} from '../utils/richQuestionContent';

interface MathInlineSpanProps {
  latex: string;
  displayMode: boolean;
}

const KatexFormula = memo(function KatexFormula({ latex, displayMode }: MathInlineSpanProps) {
  const rendered = useMemo(() => renderKatexSafe(latex, displayMode), [latex, displayMode]);

  if (!rendered.ok || !rendered.html) {
    return (
      <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[0.9em]" dir="ltr">
        {displayMode ? `$$${latex}$$` : `$${latex}$`}
      </code>
    );
  }

  if (displayMode) {
    return (
      <span
        dir="ltr"
        className="block my-2.5 overflow-x-auto max-w-full text-center"
        dangerouslySetInnerHTML={{ __html: rendered.html }}
      />
    );
  }

  return (
    <span
      dir="ltr"
      className="inline-block align-middle max-w-full overflow-x-auto mx-0.5"
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
});

interface LineRendererProps {
  line: string;
  compact?: boolean;
}

const RichLine = memo(function RichLine({ line, compact = false }: LineRendererProps) {
  const segments = useMemo(() => splitInlineMathSegments(line), [line]);
  const rtl = useMemo(() => isDominantlyArabic(line), [line]);
  const hasArabic = useMemo(() => containsArabic(line), [line]);

  return (
    <span
      dir={rtl ? 'rtl' : hasArabic ? 'auto' : undefined}
      lang={rtl ? 'ar' : undefined}
      className={`block ${
        rtl
          ? compact
            ? 'font-arabic text-right leading-[1.95] text-[1.08em]'
            : 'font-arabic text-right leading-[2.1] text-[1.12em]'
          : hasArabic
            ? 'font-arabic leading-[1.95]'
            : ''
      }`}
    >
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }
        return (
          <KatexFormula
            key={idx}
            latex={seg.value}
            displayMode={seg.kind === 'block-math'}
          />
        );
      })}
    </span>
  );
});

export interface RichInlineTextProps {
  content: string;
  className?: string;
}

/**
 * Renders single-line or option text with inline LaTeX math and Arabic RTL + harakat support.
 */
export const RichInlineText = memo(function RichInlineText({
  content,
  className = '',
}: RichInlineTextProps) {
  const segments = useMemo(() => splitInlineMathSegments(content), [content]);
  const rtl = useMemo(() => isDominantlyArabic(content), [content]);
  const hasArabic = useMemo(() => containsArabic(content), [content]);

  return (
    <span
      dir={rtl ? 'rtl' : hasArabic ? 'auto' : undefined}
      lang={rtl ? 'ar' : undefined}
      className={`${
        rtl
          ? 'font-arabic text-right leading-[1.95] text-[1.08em] block w-full'
          : hasArabic
            ? 'font-arabic leading-[1.9]'
            : ''
      } ${className}`}
    >
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }
        return (
          <KatexFormula
            key={idx}
            latex={seg.value}
            displayMode={seg.kind === 'block-math'}
          />
        );
      })}
    </span>
  );
});

export interface RichQuestionContentProps {
  content: string;
  className?: string;
  /** Enables collapsible scroll box with expand button for long reading passages in exam runner */
  allowExpandPassage?: boolean;
  /** Compact spacing for modals or review lists */
  compact?: boolean;
}

/**
 * Renders full question text, multi-paragraph Arabic reading passages ([bacaan-arab]...[/bacaan-arab]
 * or auto-detected Arabic paragraphs), and inline/display KaTeX math formulas safely.
 */
export const RichQuestionContent = memo(function RichQuestionContent({
  content,
  className = '',
  allowExpandPassage = false,
  compact = false,
}: RichQuestionContentProps) {
  const [expandedPassageIdx, setExpandedPassageIdx] = useState<number | null>(null);
  const blocks = useMemo(() => parsePassageBlocks(content), [content]);

  if (!content) return null;

  return (
    <div className={`space-y-3 ${className}`}>
      {blocks.map((block, blockIdx) => {
        if (block.kind === 'passage') {
          const isExpanded = expandedPassageIdx === blockIdx;
          const isArabicPassage =
            block.lang === 'ar' || isDominantlyArabic(block.content);
          const paragraphs = block.content.split('\n');
          const isLong = block.content.length > 360 || paragraphs.length > 5;

          return (
            <div
              key={`passage-${blockIdx}`}
              className="rounded-xl border border-slate-200 bg-slate-50/80 overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b border-slate-200/80 bg-white/80 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                  <BookOpen className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    {isArabicPassage ? 'Teks Bacaan Bahasa Arab' : 'Teks Bacaan'}
                  </span>
                </span>
                {allowExpandPassage && isLong && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPassageIdx((prev) => (prev === blockIdx ? null : blockIdx))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition-colors"
                  >
                    {isExpanded ? (
                      <>
                        <Minimize2 className="w-3 h-3" />
                        <span>Ringkas</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3 h-3" />
                        <span>Baca Penuh</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div
                dir={isArabicPassage ? 'rtl' : 'auto'}
                lang={isArabicPassage ? 'ar' : undefined}
                className={`px-4 sm:px-5 py-4 space-y-2.5 ${
                  allowExpandPassage && !isExpanded && isLong
                    ? 'max-h-[300px] sm:max-h-[380px] overflow-y-auto overscroll-y-contain'
                    : ''
                } ${
                  isArabicPassage
                    ? 'font-arabic text-right text-[1.15em] leading-[2.15] text-slate-900 font-medium'
                    : 'text-sm sm:text-base leading-relaxed text-slate-800 font-medium'
                }`}
              >
                {paragraphs.map((line, lineIdx) =>
                  line.trim() === '' ? (
                    <div key={lineIdx} className="h-2" />
                  ) : (
                    <RichLine key={lineIdx} line={line} compact={compact} />
                  ),
                )}
              </div>
            </div>
          );
        }

        // Standard text block (may contain mixed Indonesian + Arabic lines + block/inline math)
        const lines = block.content.split('\n');
        return (
          <div key={`text-${blockIdx}`} className="space-y-1.5">
            {lines.map((line, lineIdx) =>
              line.trim() === '' ? (
                <div key={lineIdx} className="h-2" />
              ) : (
                <RichLine key={lineIdx} line={line} compact={compact} />
              ),
            )}
          </div>
        );
      })}
    </div>
  );
});

export default RichQuestionContent;
