import { Question } from '../types';
import { formatCorrectAnswerLabel } from './questionMeta';

export const SAMPLE_QUESTION_TEXT = `1. Berapakah hasil dari 2x + 6 = 14 untuk nilai x?
A. 2
B. 4
C. 6
D. 8
Kunci: B
Poin: 20
Pembahasan: 2x = 14 - 6 = 8, sehingga x = 4.

2. Jumlah sudut dalam segitiga pada bidang datar Euclidean adalah 180 derajat.
A. Benar
B. Salah
Kunci: Benar
Poin: 20
Pembahasan: Sifat dasar geometri datar menyatakan jumlah ketiga sudut segitiga selalu 180°.`;

export function serializeQuestionsToText(
  questions: Question[],
  options?: { includeAnswerKey?: boolean },
): string {
  const includeAnswerKey = options?.includeAnswerKey !== false;

  return questions
    .map((q, index) => {
      const lines: string[] = [`${index + 1}. ${q.text}`];
      if (q.type === 'true-false') {
        lines.push('A. Benar');
        lines.push('B. Salah');
        if (includeAnswerKey) {
          lines.push(`Kunci: ${q.correctAnswer}`);
        }
      } else if (q.type === 'essay') {
        if (includeAnswerKey) {
          lines.push(`Kunci: ${q.correctAnswer}`);
        }
      } else {
        q.options.forEach((opt, optIdx) => {
          const letter = String.fromCharCode(65 + optIdx);
          lines.push(`${letter}. ${opt}`);
        });
        if (includeAnswerKey) {
          lines.push(`Kunci: ${formatCorrectAnswerLabel(q)}`);
        }
      }
      lines.push(`Poin: ${q.points}`);
      if (includeAnswerKey && q.explanation) {
        lines.push(`Pembahasan: ${q.explanation}`);
      }
      return lines.join('\n');
    })
    .join('\n\n');
}

export function parseQuestionsFromText(rawText: string): Omit<Question, 'id'>[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split blocks either by blank lines or by leading question numbers (e.g. "1. ", "2) ", "Soal 3:")
  const rawLines = normalized.split('\n');
  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  const isQuestionStart = (line: string) =>
    /^(?:soal\s*)?\d+\s*[.):-]\s+\S/i.test(line.trim());

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
      continue;
    }
    if (isQuestionStart(trimmed) && currentBlock.length > 0) {
      blocks.push(currentBlock);
      currentBlock = [trimmed];
    } else {
      currentBlock.push(trimmed);
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  const parsedQuestions: Omit<Question, 'id'>[] = [];

  for (const blockLines of blocks) {
    const questionLines: string[] = [];
    const optionsMap: { letter: string; text: string }[] = [];
    let rawAnswer = '';
    let points = 20;
    let explanation = '';

    for (const line of blockLines) {
      const optMatch = line.match(/^([A-Fa-f])\s*[.)]\s+(.+)$/);
      const keyMatch = line.match(/^(?:kunci|jawaban|kunci\s*jawaban|answer)\s*[:=-]\s*(.+)$/i);
      const pointsMatch = line.match(/^(?:poin|bobot|skor|points)\s*[:=-]\s*(\d+)/i);
      const explMatch = line.match(/^(?:pembahasan|penjelasan|explanation)\s*[:=-]\s*(.+)$/i);

      if (keyMatch) {
        rawAnswer = keyMatch[1].trim();
      } else if (pointsMatch) {
        points = Math.max(1, Math.min(100, Number(pointsMatch[1]) || 20));
      } else if (explMatch) {
        explanation = explMatch[1].trim();
      } else if (optMatch) {
        optionsMap.push({
          letter: optMatch[1].toUpperCase(),
          text: optMatch[2].trim(),
        });
      } else if (optionsMap.length === 0 && !rawAnswer) {
        const cleanedLine =
          questionLines.length === 0
            ? line.replace(/^(?:soal\s*)?\d+\s*[.):-]\s+/i, '').trim()
            : line;
        if (cleanedLine) {
          questionLines.push(cleanedLine);
        }
      }
    }

    const questionText = questionLines.join('\n').trim();
    if (!questionText) continue;

    // Detect True/False
    const lowerOpts = optionsMap.map((o) => o.text.toLowerCase());
    const lowerAns = rawAnswer.toLowerCase();
    const isExplicitTrueFalseOptions =
      optionsMap.length === 2 &&
      ((lowerOpts.includes('benar') && lowerOpts.includes('salah')) ||
        (lowerOpts.includes('true') && lowerOpts.includes('false')));
    const isTrueFalseNoOptions =
      optionsMap.length === 0 &&
      ['benar', 'salah', 'true', 'false', 'b', 's'].includes(lowerAns);

    if (isExplicitTrueFalseOptions || isTrueFalseNoOptions) {
      let correctAnswer = 'Benar';
      if (lowerAns === 'salah' || lowerAns === 'false' || lowerAns === 's') {
        correctAnswer = 'Salah';
      } else if (/^[a-f]$/i.test(rawAnswer) && optionsMap.length === 2) {
        const matched = optionsMap.find((o) => o.letter === rawAnswer.toUpperCase());
        if (matched) {
          correctAnswer = matched.text.toLowerCase() === 'salah' ? 'Salah' : 'Benar';
        }
      }
      parsedQuestions.push({
        type: 'true-false',
        text: questionText,
        options: ['Benar', 'Salah'],
        correctAnswer,
        points,
        explanation: explanation || undefined,
      });
      continue;
    }

    if (optionsMap.length < 2) {
      // Skip incomplete block without at least 2 options
      continue;
    }

    const options = optionsMap.map((o) => o.text);
    let correctAnswer = options[0];

    if (rawAnswer) {
      const letterOnly = rawAnswer.match(/^([A-Fa-f])(?:\s*[.)].*)?$/);
      if (letterOnly) {
        const matchedOpt = optionsMap.find((o) => o.letter === letterOnly[1].toUpperCase());
        if (matchedOpt) {
          correctAnswer = matchedOpt.text;
        }
      } else {
        const exactTextMatch = options.find(
          (o) => o.toLowerCase() === rawAnswer.toLowerCase(),
        );
        if (exactTextMatch) {
          correctAnswer = exactTextMatch;
        }
      }
    }

    parsedQuestions.push({
      type: 'multiple-choice',
      text: questionText,
      options,
      correctAnswer,
      points,
      explanation: explanation || undefined,
    });
  }

  return parsedQuestions;
}
