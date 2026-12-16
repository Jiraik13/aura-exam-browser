import React, { memo } from 'react';
import { Award, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Exam, ExamAttempt } from '../types';
import { getExamQuestionCount, isQuestionActive } from '../utils/questionMeta';

interface ExamResultViewProps {
  exam: Exam;
  attempt: ExamAttempt;
  onReturnToDashboard: () => void;
}

function formatDuration(seconds: number): string {
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return `${min}m ${sec.toString().padStart(2, '0')}s`;
}

export const ExamResultView = memo(function ExamResultView({
  exam,
  attempt,
  onReturnToDashboard,
}: ExamResultViewProps) {
  const showScore = exam.security.showResultToStudent;
  const integrityPercent = Math.max(0, 100 - attempt.violations.length * 25);
  const totalActiveQuestions =
    exam.questions.length > 0
      ? exam.questions.filter((q) => isQuestionActive(q)).length
      : getExamQuestionCount(exam);

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-2xl w-full bg-white rounded-2xl shadow-sm p-6 sm:p-9 border border-slate-200">
        <div className="grid md:grid-cols-2 gap-7 sm:gap-9 items-center">
          <div>
            <div className="w-11 h-11 bg-emerald-50 border border-emerald-200/80 text-emerald-700 rounded-xl flex items-center justify-center mb-4">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mb-2.5 tracking-tight">
              Ujian Selesai Dikumpulkan
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              Jawaban Anda untuk <span className="font-semibold text-slate-900">{exam.title}</span> telah tersimpan dengan aman beserta rekaman integritas sesi.
            </p>

            <div className="space-y-2.5">
              <div className="flex justify-between text-xs">
                <span className="text-slate-500 font-semibold uppercase tracking-wider">
                  Status Integritas
                </span>
                <span
                  className={`font-semibold ${
                    attempt.violations.length >= 2 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {attempt.violations.length === 0
                    ? 'Sangat Baik (Bersih)'
                    : attempt.violations.length < 2
                      ? 'Baik (Terkendali)'
                      : 'Perlu Tinjauan Pengawas'}
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-700 ${
                    attempt.violations.length >= 2 ? 'bg-amber-500' : 'bg-emerald-600'
                  }`}
                  style={{ width: `${integrityPercent}%` }}
                />
              </div>
              <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                Tercatat {attempt.violations.length} insiden pelanggaran selama ujian.
              </p>
            </div>
          </div>

          <div className="relative">
            <div className="bg-slate-900 rounded-xl p-6 sm:p-7 text-center text-white border border-slate-800">
              <p className="text-emerald-300 text-xs font-semibold uppercase tracking-wider mb-3">
                {showScore ? 'Nilai Akhir' : 'Status Pengumpulan'}
              </p>

              {showScore ? (
                <>
                  <div className="text-5xl font-bold font-mono tabular-nums mb-2">{attempt.percentage}%</div>
                  <p className="text-slate-300 text-sm mb-3 tabular-nums">
                    Skor: {attempt.score}/{attempt.maxScore}
                  </p>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold mb-5 ${
                      attempt.passed
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    {attempt.passed
                      ? `Lulus KKM (${exam.passingScore}%)`
                      : `Di bawah KKM (${exam.passingScore}%)`}
                  </span>
                </>
              ) : (
                <div className="py-6">
                  <ShieldCheck className="w-11 h-11 text-emerald-400 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-white mb-1">Terekam &amp; Terverifikasi</p>
                  <p className="text-xs text-slate-400">
                    Nilai akan diumumkan oleh guru pengampu.
                  </p>
                </div>
              )}

              <div className="h-[1px] bg-slate-800 w-full my-5" />
              <button
                type="button"
                onClick={onReturnToDashboard}
                className="w-full min-h-[42px] py-2.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 transition-colors text-xs font-semibold touch-manipulation"
              >
                Kembali ke Dashboard Siswa
              </button>
            </div>
          </div>
        </div>

        <div className="mt-7 p-4 sm:p-5 bg-slate-50 rounded-xl border border-slate-200/80">
          <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-3">
            Analitik Sesi
          </h4>
          <div className="grid sm:grid-cols-3 gap-4 text-xs">
            <div>
              <p className="text-slate-500">Durasi Pengerjaan</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {formatDuration(attempt.elapsedSeconds)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Soal Terjawab</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {Object.keys(attempt.answers).length}/{totalActiveQuestions} Soal
              </p>
            </div>
            <div>
              <p className="text-slate-500">Perangkat</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5 truncate">
                {navigator.platform || 'Web Client'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
