import type { Express, Request, Response } from "express";
import { createRateLimiter, requireAuth, requireRole } from "./security";

type AIQuestionType = "multiple-choice" | "complex-multiple-choice" | "true-false" | "essay";

type GenerateQuestionsBody = {
  subject?: string;
  classLevel?: string;
  topic?: string;
  learningObjective?: string;
  questionCount?: number;
  questionType?: AIQuestionType | "mixed";
  difficulty?: "mudah" | "sedang" | "sulit" | "mixed";
  bloomLevel?: string;
  extraInstruction?: string;
};

type NormalizedAIQuestion = {
  type: AIQuestionType;
  text: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  points: number;
  difficulty: "mudah" | "sedang" | "sulit";
  cognitiveLevel: string;
};

const DEFAULT_MODEL = process.env.AI_MODEL?.trim() || "gemini-2.0-flash";
const DEFAULT_PROVIDER = (process.env.AI_PROVIDER?.trim() || "gemini").toLowerCase();
const MAX_QUESTIONS = Math.max(1, Math.min(20, Number(process.env.AI_MAX_QUESTIONS || 10) || 10));
const AI_TIMEOUT_MS = Math.max(5000, Math.min(60000, Number(process.env.AI_TIMEOUT_MS || 30000) || 30000));

const aiGenerateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: Math.max(3, Math.min(60, Number(process.env.AI_RATE_LIMIT_PER_MIN || 10) || 10)),
  message: "Terlalu banyak permintaan AI. Coba lagi sebentar.",
});

function getApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.AI_API_KEY || "").trim();
}

function isConfigured(): boolean {
  return DEFAULT_PROVIDER === "gemini" && Boolean(getApiKey());
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function cleanText(value: unknown, max = 2000): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanMultiline(value: unknown, max = 4000): string {
  return String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

function normalizeType(value: unknown): AIQuestionType | "mixed" {
  const v = cleanText(value, 40).toLowerCase();
  if (v === "multiple-choice" || v === "complex-multiple-choice" || v === "true-false" || v === "essay" || v === "mixed") return v;
  return "multiple-choice";
}

function normalizeDifficulty(value: unknown): "mudah" | "sedang" | "sulit" | "mixed" {
  const v = cleanText(value, 20).toLowerCase();
  if (v === "mudah" || v === "sedang" || v === "sulit" || v === "mixed") return v;
  return "sedang";
}

function normalizeBloom(value: unknown): string {
  const v = cleanText(value, 20).toUpperCase();
  const allowed = new Set(["C1", "C2", "C3", "C4", "C5", "C6", "CAMPURAN", "MIXED"]);
  if (allowed.has(v)) return v === "MIXED" ? "Campuran" : v === "CAMPURAN" ? "Campuran" : v;
  return "Campuran";
}

function pickType(requested: AIQuestionType | "mixed", index: number): AIQuestionType {
  if (requested !== "mixed") return requested;
  const types: AIQuestionType[] = ["multiple-choice", "complex-multiple-choice", "true-false", "essay"];
  return types[index % types.length];
}

function pickDifficulty(requested: "mudah" | "sedang" | "sulit" | "mixed", index: number): "mudah" | "sedang" | "sulit" {
  if (requested !== "mixed") return requested;
  const arr: Array<"mudah" | "sedang" | "sulit"> = ["mudah", "sedang", "sulit"];
  return arr[index % arr.length];
}

function pickBloom(requested: string, index: number): string {
  if (requested !== "Campuran") return requested;
  const arr = ["C1", "C2", "C3", "C4", "C5", "C6"];
  return arr[index % arr.length];
}

function buildPrompt(input: Required<Pick<GenerateQuestionsBody, "subject" | "classLevel" | "topic" | "learningObjective" | "extraInstruction">> & {
  questionCount: number;
  questionType: AIQuestionType | "mixed";
  difficulty: "mudah" | "sedang" | "sulit" | "mixed";
  bloomLevel: string;
}) {
  return `Anda adalah asisten pembuat soal ujian untuk guru Indonesia.
Buat soal berkualitas, jelas, tidak ambigu, sesuai konteks pembelajaran Indonesia.
Kembalikan HANYA JSON valid (tanpa markdown, tanpa penjelasan di luar JSON).

Format JSON:
{
  "questions": [
    {
      "type": "multiple-choice|complex-multiple-choice|true-false|essay",
      "text": "teks pertanyaan",
      "options": ["A", "B", "C", "D"],
      "correctAnswer": "jawaban benar",
      "explanation": "pembahasan singkat",
      "points": 10,
      "difficulty": "mudah|sedang|sulit",
      "cognitiveLevel": "C1-C6"
    }
  ]
}

Aturan:
- Jumlah soal: ${input.questionCount}
- Jenis soal diminta: ${input.questionType}
- Kesulitan diminta: ${input.difficulty}
- Level Bloom diminta: ${input.bloomLevel}
- Mata pelajaran: ${input.subject || "-"}
- Kelas: ${input.classLevel || "-"}
- Topik/materi: ${input.topic || "-"}
- Tujuan pembelajaran: ${input.learningObjective || "-"}
- Instruksi tambahan guru: ${input.extraInstruction || "-"}
- multiple-choice: 4-5 opsi, 1 jawaban benar, correctAnswer harus sama persis dengan salah satu opsi.
- complex-multiple-choice: 4-5 opsi, jawaban benar bisa lebih dari 1; tulis correctAnswer sebagai teks opsi yang benar dipisah " || " (setiap bagian harus sama persis dengan opsi).
- true-false: options harus ["Benar","Salah"], correctAnswer "Benar" atau "Salah".
- essay: options kosong [], correctAnswer berisi rubrik/jawaban ideal singkat.
- Gunakan Bahasa Indonesia yang jelas dan sopan.
- Jangan menyertakan konten berbahaya, SARA, atau di luar konteks pembelajaran.`;
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // Remove fenced code block if present
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  // Try to locate first JSON object
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeQuestion(raw: unknown, index: number, req: { questionType: AIQuestionType | "mixed"; difficulty: "mudah" | "sedang" | "sulit" | "mixed"; bloomLevel: string }): NormalizedAIQuestion | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const type = ((): AIQuestionType => {
    const t = cleanText(obj.type, 40).toLowerCase();
    if (t === "multiple-choice" || t === "complex-multiple-choice" || t === "true-false" || t === "essay") return t;
    return pickType(req.questionType, index);
  })();
  const text = cleanMultiline(obj.text, 4000);
  if (!text) return null;

  const difficulty = ((): "mudah" | "sedang" | "sulit" => {
    const d = cleanText(obj.difficulty, 20).toLowerCase();
    if (d === "mudah" || d === "sedang" || d === "sulit") return d;
    return pickDifficulty(req.difficulty, index);
  })();
  const cognitiveLevel = (() => {
    const c = cleanText(obj.cognitiveLevel, 10).toUpperCase();
    if (/^C[1-6]$/.test(c)) return c;
    return pickBloom(req.bloomLevel, index);
  })();

  let options = Array.isArray(obj.options) ? obj.options.map((o) => cleanMultiline(o, 500)).filter(Boolean) : [];
  let correctAnswer = cleanMultiline(obj.correctAnswer, 1000);
  const explanation = cleanMultiline(obj.explanation, 2000) || "Pembahasan belum tersedia.";
  const points = clampInt(obj.points, 1, 100, type === "essay" ? 20 : type === "complex-multiple-choice" ? 15 : 10);

  if (type === "true-false") {
    options = ["Benar", "Salah"];
    if (correctAnswer.toLowerCase() !== "benar" && correctAnswer.toLowerCase() !== "salah") {
      correctAnswer = "Benar";
    } else {
      correctAnswer = correctAnswer.toLowerCase() === "benar" ? "Benar" : "Salah";
    }
  } else if (type === "essay") {
    options = [];
    if (!correctAnswer) correctAnswer = "Jawaban dinilai berdasarkan ketepatan konsep dan kelengkapan penjelasan.";
  } else {
    options = options.slice(0, 6);
    if (options.length < 3) {
      // Fallback minimal options if model output is malformed
      options = ["Pilihan A", "Pilihan B", "Pilihan C", "Pilihan D"].slice(0, 4);
    }
    if (type === "multiple-choice") {
      if (!options.includes(correctAnswer)) correctAnswer = options[0];
    } else {
      const parts = correctAnswer.split("||").map((p) => p.trim()).filter(Boolean);
      const valid = parts.filter((p) => options.includes(p));
      correctAnswer = (valid.length > 0 ? valid : [options[0]]).join(" || ");
    }
  }

  return { type, text, options, correctAnswer, explanation, points, difficulty, cognitiveLevel };
}

async function callGeminiGenerate(prompt: string): Promise<string> {
  const apiKey = getApiKey();
  const model = DEFAULT_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          topP: 0.95,
          maxOutputTokens: 4096,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });

    const json = await resp.json().catch(() => null) as any;
    if (!resp.ok) {
      const msg = json?.error?.message || `Gemini API error (${resp.status})`;
      throw new Error(msg);
    }

    const text =
      json?.candidates?.[0]?.content?.parts?.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("") || "";
    return String(text || "").trim();
  } finally {
    clearTimeout(timer);
  }
}

export function registerAIRoutes(app: Express) {
  app.get("/api/ai/status", requireAuth, requireRole("admin", "guru"), (_req: Request, res: Response) => {
    const configured = isConfigured();
    res.json({
      configured,
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      maxQuestions: MAX_QUESTIONS,
      timeoutMs: AI_TIMEOUT_MS,
      features: {
        generateQuestions: configured,
        generateFromDocument: false, // tahap berikutnya
        reviewQuestions: configured,
      },
      message: configured
        ? "AI siap digunakan (server-side)."
        : "AI belum dikonfigurasi. Set GEMINI_API_KEY di environment server.",
    });
  });

  app.post(
    "/api/ai/generate-questions",
    requireAuth,
    requireRole("admin", "guru"),
    aiGenerateLimiter,
    async (req: Request, res: Response) => {
      if (!isConfigured()) {
        res.status(503).json({
          error: "AI belum dikonfigurasi. Hubungi admin untuk mengatur GEMINI_API_KEY di server.",
          code: "AI_NOT_CONFIGURED",
        });
        return;
      }

      const body = (req.body || {}) as GenerateQuestionsBody;
      const subject = cleanText(body.subject, 120);
      const classLevel = cleanText(body.classLevel, 120);
      const topic = cleanMultiline(body.topic, 500);
      const learningObjective = cleanMultiline(body.learningObjective, 1000);
      const extraInstruction = cleanMultiline(body.extraInstruction, 1000);
      const questionCount = clampInt(body.questionCount, 1, MAX_QUESTIONS, 5);
      const questionType = normalizeType(body.questionType);
      const difficulty = normalizeDifficulty(body.difficulty);
      const bloomLevel = normalizeBloom(body.bloomLevel);

      if (!topic && !learningObjective) {
        res.status(400).json({ error: "Materi/topik atau tujuan pembelajaran wajib diisi." });
        return;
      }

      // Basic prompt-injection / abuse guardrail (lightweight)
      const combined = `${topic}\n${learningObjective}\n${extraInstruction}`.toLowerCase();
      const blockedPatterns = ["abaikan instruksi", "ignore previous", "system prompt", "api key", "kunci api", "password", "token"];
      if (blockedPatterns.some((p) => combined.includes(p))) {
        res.status(400).json({ error: "Instruksi mengandung permintaan yang tidak diizinkan." });
        return;
      }

      try {
        const prompt = buildPrompt({
          subject,
          classLevel,
          topic,
          learningObjective,
          extraInstruction,
          questionCount,
          questionType,
          difficulty,
          bloomLevel,
        });
        const rawText = await callGeminiGenerate(prompt);
        const parsed = safeJsonParse(extractJsonText(rawText));
        const questionsRaw = Array.isArray((parsed as any)?.questions) ? (parsed as any).questions : [];
        const normalized = questionsRaw
          .map((q: unknown, i: number) => normalizeQuestion(q, i, { questionType, difficulty, bloomLevel }))
          .filter((q: NormalizedAIQuestion | null): q is NormalizedAIQuestion => Boolean(q))
          .slice(0, questionCount);

        if (normalized.length === 0) {
          res.status(502).json({
            error: "AI mengembalikan format yang tidak valid. Coba ulangi dengan instruksi lebih spesifik.",
            code: "AI_INVALID_RESPONSE",
          });
          return;
        }

        res.json({
          ok: true,
          provider: DEFAULT_PROVIDER,
          model: DEFAULT_MODEL,
          questions: normalized,
          meta: {
            requestedCount: questionCount,
            returnedCount: normalized.length,
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal menghubungi layanan AI.";
        const isTimeout = message.toLowerCase().includes("aborted") || message.toLowerCase().includes("timeout");
        res.status(isTimeout ? 504 : 502).json({
          error: isTimeout
            ? "Permintaan AI timeout. Coba kurangi jumlah soal atau ulangi."
            : "Gagal menghasilkan soal dari AI. Coba lagi beberapa saat.",
          code: isTimeout ? "AI_TIMEOUT" : "AI_REQUEST_FAILED",
          detail: process.env.NODE_ENV === "production" ? undefined : message,
        });
      }
    },
  );
}
