import katex from 'katex';

export type RichContentBlock =
  | { kind: 'text'; content: string }
  | { kind: 'passage'; lang: 'ar' | 'auto'; content: string };

export type RichMathSegment =
  | { kind: 'text'; value: string }
  | { kind: 'inline-math'; value: string }
  | { kind: 'block-math'; value: string };

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_CHAR_GLOBAL_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const LATIN_CHAR_GLOBAL_REGEX = /[A-Za-z]/g;

export function containsArabic(text: string): boolean {
  return ARABIC_CHAR_REGEX.test(text);
}

export function isDominantlyArabic(text: string): boolean {
  if (!text) return false;
  const withoutMath = text
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\\\[[\s\S]*?\\\]/g, ' ')
    .replace(/\\\([\s\S]*?\\\)/g, ' ')
    .replace(/\$[^$\n]+\$/g, ' ');
  const arabicMatches = withoutMath.match(ARABIC_CHAR_GLOBAL_REGEX);
  if (!arabicMatches || arabicMatches.length === 0) return false;
  const latinMatches = withoutMath.match(LATIN_CHAR_GLOBAL_REGEX);
  const latinCount = latinMatches ? latinMatches.length : 0;
  return arabicMatches.length >= latinCount;
}

export function hasRichContentMarkup(text: string): boolean {
  if (!text) return false;
  if (containsArabic(text)) return true;
  if (/\[(bacaan-arab|bacaan|arab)\]/i.test(text)) return true;
  if (/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\s][^$\n]*?\$)/.test(text)) {
    return true;
  }
  return false;
}

export function stripMarkupForPlainSnippet(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[\/?(?:bacaan-arab|bacaan|arab)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PASSAGE_BLOCK_REGEX =
  /\[(bacaan-arab|bacaan|arab)\]([\s\S]*?)\[\/\1\]/gi;

export function parsePassageBlocks(rawText: string): RichContentBlock[] {
  if (!rawText) return [];
  const blocks: RichContentBlock[] = [];
  let lastIndex = 0;
  PASSAGE_BLOCK_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = PASSAGE_BLOCK_REGEX.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      const before = rawText.slice(lastIndex, match.index);
      if (before.trim()) {
        blocks.push({ kind: 'text', content: before });
      }
    }
    const tag = match[1].toLowerCase();
    const inner = match[2].replace(/^\n+|\n+$/g, '');
    if (inner.trim()) {
      blocks.push({
        kind: 'passage',
        lang: tag === 'bacaan-arab' || tag === 'arab' ? 'ar' : 'auto',
        content: inner,
      });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < rawText.length) {
    const rest = rawText.slice(lastIndex);
    if (rest.trim() || blocks.length === 0) {
      blocks.push({ kind: 'text', content: rest });
    }
  }

  return blocks;
}

export function splitInlineMathSegments(text: string): RichMathSegment[] {
  if (!text) return [];
  const segments: RichMathSegment[] = [];
  let buffer = '';
  let i = 0;

  const flushText = () => {
    if (buffer) {
      segments.push({ kind: 'text', value: buffer });
      buffer = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Handle escaped \$
    if (ch === '\\' && text[i + 1] === '$') {
      buffer += '$';
      i += 2;
      continue;
    }

    // Block math: \[ ... \]
    if (ch === '\\' && text[i + 1] === '[') {
      const end = text.indexOf('\\]', i + 2);
      if (end !== -1) {
        const expr = text.slice(i + 2, end).trim();
        if (expr) {
          flushText();
          segments.push({ kind: 'block-math', value: expr });
          i = end + 2;
          continue;
        }
      }
    }

    // Inline math: \( ... \)
    if (ch === '\\' && text[i + 1] === '(') {
      const end = text.indexOf('\\)', i + 2);
      if (end !== -1) {
        const expr = text.slice(i + 2, end).trim();
        if (expr) {
          flushText();
          segments.push({ kind: 'inline-math', value: expr });
          i = end + 2;
          continue;
        }
      }
    }

    // Block math: $$ ... $$
    if (ch === '$' && text[i + 1] === '$') {
      const end = text.indexOf('$$', i + 2);
      if (end !== -1) {
        const expr = text.slice(i + 2, end).trim();
        if (expr) {
          flushText();
          segments.push({ kind: 'block-math', value: expr });
          i = end + 2;
          continue;
        }
      }
    }

    // Inline math: $ ... $ (single line; opening not followed by space, closing not preceded by space)
    if (ch === '$' && text[i + 1] !== '$' && text[i + 1] && !/\s/.test(text[i + 1])) {
      let end = i + 1;
      let foundEnd = -1;
      while (end < text.length) {
        const c = text[end];
        if (c === '\n') break;
        if (c === '\\' && text[end + 1] === '$') {
          end += 2;
          continue;
        }
        if (c === '$') {
          const prevChar = text[end - 1];
          const nextChar = text[end + 1];
          // Avoid currency like "$10 and $20" where closing $ could precede digit or be preceded by whitespace
          if (prevChar && !/\s/.test(prevChar) && (!nextChar || !/\d/.test(nextChar))) {
            foundEnd = end;
          }
          break;
        }
        end += 1;
      }

      if (foundEnd !== -1) {
        const expr = text.slice(i + 1, foundEnd).trim();
        if (expr) {
          flushText();
          segments.push({ kind: 'inline-math', value: expr });
          i = foundEnd + 1;
          continue;
        }
      }
    }

    buffer += ch;
    i += 1;
  }

  flushText();
  return segments;
}

export function renderKatexSafe(
  latex: string,
  displayMode: boolean,
): { html: string; ok: boolean } {
  try {
    const html = katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'htmlAndMathml',
      maxSize: 25,
      maxExpand: 1000,
    });
    return { html, ok: true };
  } catch {
    return { html: '', ok: false };
  }
}
