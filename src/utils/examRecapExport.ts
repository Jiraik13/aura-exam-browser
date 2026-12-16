import { Exam, ExamAttempt } from '../types';
import { formatExamScheduleLabel } from './examSchedule';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDurationMinutesSeconds(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, '0')}d`;
}

function formatAttemptStatusLabel(status: ExamAttempt['status']): string {
  if (status === 'submitted') return 'Selesai';
  if (status === 'locked') return 'Terkunci';
  return 'Sedang Ujian';
}

export function slugifyClassFilename(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const ROMAN_GRADE_ORDER: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
  XI: 11,
  XII: 12,
};

/**
 * Extracts normalized class level (e.g. 'X', 'XI', 'XII', '7', '8', '9', '10')
 * from a class name such as "XII IPA 1", "XI-RPL-2", "Kelas 8A", or "10 TKJ".
 */
export function extractClassLevel(className: string): string {
  const cleaned = className
    .trim()
    .replace(/^kelas\s+/i, '')
    .trim();
  if (!cleaned) return 'Lainnya';

  const romanMatch = cleaned.match(/^(XII|XI|IX|VIII|VII|VI|IV|V|III|II|I|X)(?=$|[\s_./-]|[A-Z])/i);
  if (romanMatch) {
    return romanMatch[1].toUpperCase();
  }

  const numMatch = cleaned.match(/^(1[0-2]|[1-9])(?=$|[\s_./-]|[a-zA-Z])/);
  if (numMatch) {
    return numMatch[1];
  }

  return 'Lainnya';
}

export function compareClassLevels(a: string, b: string): number {
  if (a === 'Lainnya' && b !== 'Lainnya') return 1;
  if (b === 'Lainnya' && a !== 'Lainnya') return -1;
  const rankA = ROMAN_GRADE_ORDER[a] ?? (Number.isFinite(Number(a)) ? Number(a) : 999);
  const rankB = ROMAN_GRADE_ORDER[b] ?? (Number.isFinite(Number(b)) ? Number(b) : 999);
  if (rankA !== rankB) return rankA - rankB;
  return a.localeCompare(b, 'id');
}

export interface ExamRecapSummary {
  totalParticipants: number;
  submittedCount: number;
  averagePercentage: number;
  highestPercentage: number;
  lowestPercentage: number;
  passedCount: number;
  passRate: number;
}

export interface ClassRecapGroup {
  className: string;
  attempts: ExamAttempt[];
  summary: ExamRecapSummary;
}

export function getSortedExamAttempts(
  attempts: ExamAttempt[],
  examId: string,
  classFilter?: string,
): ExamAttempt[] {
  return attempts
    .filter((a) => {
      if (a.examId !== examId) return false;
      if (classFilter && classFilter !== 'all') {
        return a.studentClass === classFilter;
      }
      return true;
    })
    .sort((a, b) => {
      const clsCompare = a.studentClass.localeCompare(b.studentClass, 'id');
      if (clsCompare !== 0) return clsCompare;
      return a.studentName.localeCompare(b.studentName, 'id');
    });
}

export function computeExamRecapSummary(examAttempts: ExamAttempt[]): ExamRecapSummary {
  const submitted = examAttempts.filter((a) => a.status === 'submitted');
  const averagePercentage =
    submitted.length > 0
      ? Math.round(submitted.reduce((sum, a) => sum + a.percentage, 0) / submitted.length)
      : 0;
  const highestPercentage =
    submitted.length > 0 ? Math.max(...submitted.map((a) => a.percentage)) : 0;
  const lowestPercentage =
    submitted.length > 0 ? Math.min(...submitted.map((a) => a.percentage)) : 0;
  const passedCount = submitted.filter((a) => a.passed).length;
  const passRate =
    submitted.length > 0 ? Math.round((passedCount / submitted.length) * 100) : 0;

  return {
    totalParticipants: examAttempts.length,
    submittedCount: submitted.length,
    averagePercentage,
    highestPercentage,
    lowestPercentage,
    passedCount,
    passRate,
  };
}

export function getExamClassNames(exam: Exam, attempts: ExamAttempt[]): string[] {
  const set = new Set<string>();
  exam.targetClasses.forEach((cls) => {
    const trimmed = cls.trim();
    if (trimmed) set.add(trimmed);
  });
  attempts
    .filter((a) => a.examId === exam.id)
    .forEach((a) => {
      const trimmed = a.studentClass.trim();
      if (trimmed) set.add(trimmed);
    });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
}

export function groupExamAttemptsByClass(
  exam: Exam,
  attempts: ExamAttempt[],
  classFilter: string = 'all',
): ClassRecapGroup[] {
  const byClass = new Map<string, ExamAttempt[]>();
  const classNameSet = new Set<string>();

  for (const cls of exam.targetClasses) {
    const trimmed = cls.trim();
    if (trimmed) classNameSet.add(trimmed);
  }

  for (const att of attempts) {
    if (att.examId !== exam.id) continue;
    const trimmed = att.studentClass.trim();
    if (trimmed) classNameSet.add(trimmed);
    if (classFilter !== 'all' && att.studentClass !== classFilter) continue;
    const bucket = byClass.get(att.studentClass);
    if (bucket) bucket.push(att);
    else byClass.set(att.studentClass, [att]);
  }

  const allClassNames = Array.from(classNameSet).sort((a, b) => a.localeCompare(b, 'id'));
  const targetClasses =
    classFilter !== 'all'
      ? [classFilter]
      : allClassNames.length > 0
        ? allClassNames
        : ['Umum'];

  return targetClasses.map((className) => {
    const classAttempts = (byClass.get(className) ?? []).slice().sort((a, b) => {
      const clsCompare = a.studentClass.localeCompare(b.studentClass, 'id');
      if (clsCompare !== 0) return clsCompare;
      return a.studentName.localeCompare(b.studentName, 'id');
    });
    return {
      className,
      attempts: classAttempts,
      summary: computeExamRecapSummary(classAttempts),
    };
  });
}

function buildClassTableSectionHtml(group: ClassRecapGroup): string {
  const rowsHtml =
    group.attempts.length === 0
      ? `<tr><td colspan="9" style="padding:10px;border:1px solid #cbd5e1;text-align:center;color:#64748b;">Belum ada peserta dari kelas ${escapeHtml(group.className)} yang mengerjakan ujian ini.</td></tr>`
      : group.attempts
          .map((att, idx) => {
            const bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
            const statusText = formatAttemptStatusLabel(att.status);
            const kkmLabel =
              att.status === 'submitted'
                ? att.passed
                  ? 'LULUS KKM'
                  : 'BELUM LULUS'
                : 'BELUM SELESAI';
            const kkmColor =
              att.status === 'submitted'
                ? att.passed
                  ? '#047857'
                  : '#b45309'
                : '#64748b';
            const kkmBg =
              att.status === 'submitted'
                ? att.passed
                  ? '#ecfdf5'
                  : '#fffbeb'
                : '#f1f5f9';

            return `<tr style="background:${bg};">
  <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;">${idx + 1}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;font-weight:bold;color:#0f172a;">${escapeHtml(att.studentName)}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;mso-number-format:'\\@';">${escapeHtml(att.studentIdentifier)}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">${escapeHtml(statusText)}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">${escapeHtml(formatDurationMinutesSeconds(att.elapsedSeconds))}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">${att.violations.length}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;mso-number-format:'\\@';">${att.score} / ${att.maxScore}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;font-weight:bold;">${att.status === 'submitted' ? `${att.percentage}%` : '-'}</td>
  <td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;font-weight:bold;color:${kkmColor};background:${kkmBg};">${kkmLabel}</td>
</tr>`;
          })
          .join('\n');

  return `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-size:10.5pt;width:100%;margin-bottom:18px;">
    <thead>
      <tr>
        <td colspan="9" style="background:#ecfdf5;color:#065f46;font-weight:bold;font-size:11.5pt;padding:8px 10px;border:1px solid #a7f3d0;">
          KELAS: ${escapeHtml(group.className)} &nbsp;|&nbsp; Peserta: ${group.summary.totalParticipants} &nbsp;|&nbsp; Selesai: ${group.summary.submittedCount} &nbsp;|&nbsp; Rata-rata: ${group.summary.averagePercentage}% &nbsp;|&nbsp; Tertinggi: ${group.summary.submittedCount > 0 ? `${group.summary.highestPercentage}%` : '-'} &nbsp;|&nbsp; Terendah: ${group.summary.submittedCount > 0 ? `${group.summary.lowestPercentage}%` : '-'} &nbsp;|&nbsp; Lulus KKM: ${group.summary.passedCount} (${group.summary.passRate}%)
        </td>
      </tr>
      <tr>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:center;width:40px;">No</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:left;">Nama Siswa</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:left;">NISN / Identitas</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:center;">Status</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:center;">Durasi</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:center;">Pelanggaran</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:center;">Skor</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:center;">Nilai (%)</th>
        <th style="background:#065f46;color:#ffffff;font-weight:bold;padding:8px;border:1px solid #064e3b;text-align:center;">Keterangan KKM</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>`;
}

/**
 * Generates an Excel-compatible formatted HTML workbook (.xls) organized cleanly
 * per class (either a single chosen class or separate titled tables per class + class summary).
 */
export function buildExamRecapExcelHtml(
  exam: Exam,
  attempts: ExamAttempt[],
  classFilter: string = 'all',
): string {
  const groups = groupExamAttemptsByClass(exam, attempts, classFilter);
  const filteredAttempts = getSortedExamAttempts(attempts, exam.id, classFilter);
  const overallSummary = computeExamRecapSummary(filteredAttempts);
  const exportedAt = new Date().toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const scopeLabel = classFilter === 'all' ? `Semua Kelas (${groups.length} Kelas)` : `Kelas ${classFilter}`;

  const classSummaryRowsHtml =
    groups.length > 0
      ? `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-size:10pt;width:100%;margin-bottom:18px;">
          <thead>
            <tr>
              <td colspan="8" style="background:#0f172a;color:#ffffff;font-weight:bold;padding:7px 10px;border:1px solid #0f172a;">
                RINGKASAN PERBANDINGAN NILAI PER KELAS
              </td>
            </tr>
            <tr style="background:#f1f5f9;">
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;">Kelas</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">Jumlah Peserta</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">Selesai</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">Rata-Rata Nilai</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">Nilai Tertinggi</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">Nilai Terendah</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">Lulus KKM</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:center;">Tingkat Ketuntasan</th>
            </tr>
          </thead>
          <tbody>
            ${groups
              .map(
                (g) => `<tr>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">${escapeHtml(g.className)}</td>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${g.summary.totalParticipants}</td>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${g.summary.submittedCount}</td>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;font-weight:bold;">${g.summary.averagePercentage}%</td>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${g.summary.submittedCount > 0 ? `${g.summary.highestPercentage}%` : '-'}</td>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${g.summary.submittedCount > 0 ? `${g.summary.lowestPercentage}%` : '-'}</td>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;">${g.summary.passedCount}</td>
              <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:center;font-weight:bold;">${g.summary.passRate}%</td>
            </tr>`,
              )
              .join('\n')}
          </tbody>
        </table>`
      : '';

  const perClassSectionsHtml = groups.map((g) => buildClassTableSectionHtml(g)).join('\n<br />\n');

  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="UTF-8" />
<style>
  body { font-family: Calibri, Arial, sans-serif; color: #0f172a; }
  table { border-collapse: collapse; }
</style>
</head>
<body>
  <table cellspacing="0" cellpadding="4" style="margin-bottom:14px;width:100%;">
    <tr>
      <td colspan="9" style="font-size:14pt;font-weight:bold;color:#065f46;padding:6px 4px;border-bottom:2px solid #065f46;">
        REKAPITULASI NILAI UJIAN DIGITAL (TERSTRUKTUR PER KELAS)
      </td>
    </tr>
    <tr>
      <td colspan="2" style="font-weight:bold;padding:4px;">Judul Ujian</td>
      <td colspan="3" style="padding:4px;">: ${escapeHtml(exam.title)}</td>
      <td colspan="2" style="font-weight:bold;padding:4px;">Mata Pelajaran</td>
      <td colspan="2" style="padding:4px;">: ${escapeHtml(exam.subject)}</td>
    </tr>
    <tr>
      <td colspan="2" style="font-weight:bold;padding:4px;">Guru Pengampu</td>
      <td colspan="3" style="padding:4px;">: ${escapeHtml(exam.teacherName)}</td>
      <td colspan="2" style="font-weight:bold;padding:4px;">Cakupan Ekspor</td>
      <td colspan="2" style="padding:4px;">: ${escapeHtml(scopeLabel)}</td>
    </tr>
    <tr>
      <td colspan="2" style="font-weight:bold;padding:4px;">Jadwal Mulai</td>
      <td colspan="3" style="padding:4px;">: ${escapeHtml(formatExamScheduleLabel(exam))}</td>
      <td colspan="2" style="font-weight:bold;padding:4px;">Durasi &amp; KKM</td>
      <td colspan="2" style="padding:4px;">: ${exam.durationMinutes} Menit • KKM ${exam.passingScore}% (Token: ${escapeHtml(exam.token)})</td>
    </tr>
    <tr>
      <td colspan="2" style="font-weight:bold;padding:4px;">Ringkasan Total</td>
      <td colspan="7" style="padding:4px;">: Jumlah Peserta ${overallSummary.totalParticipants} • Selesai ${overallSummary.submittedCount} • Rata-rata ${overallSummary.averagePercentage}% • Tertinggi ${overallSummary.submittedCount > 0 ? `${overallSummary.highestPercentage}%` : '-'} • Terendah ${overallSummary.submittedCount > 0 ? `${overallSummary.lowestPercentage}%` : '-'} • Ketuntasan ${overallSummary.passRate}%</td>
    </tr>
    <tr>
      <td colspan="2" style="font-weight:bold;padding:4px;color:#475569;">Diekspor Pada</td>
      <td colspan="7" style="padding:4px;color:#475569;">: ${escapeHtml(exportedAt)}</td>
    </tr>
  </table>

  <br />
  ${classSummaryRowsHtml}
  ${perClassSectionsHtml}
</body>
</html>`;
}

/**
 * Generates clean Tab-Separated Values (TSV) grouped cleanly per class
 * so pasting into Excel / Google Sheets separates each class clearly.
 */
export function buildExamRecapTsv(
  exam: Exam,
  attempts: ExamAttempt[],
  classFilter: string = 'all',
): string {
  const groups = groupExamAttemptsByClass(exam, attempts, classFilter);
  const headers = [
    'No',
    'Nama Siswa',
    'NISN / Identitas',
    'Kelas',
    'Status',
    'Durasi',
    'Pelanggaran',
    'Skor',
    'Nilai (%)',
    'Keterangan KKM',
  ];

  const blocks = groups.map((group) => {
    const titleLine = `KELAS: ${group.className}\tPeserta: ${group.summary.totalParticipants}\tSelesai: ${group.summary.submittedCount}\tRata-rata: ${group.summary.averagePercentage}%\tTertinggi: ${group.summary.submittedCount > 0 ? `${group.summary.highestPercentage}%` : '-'}\tTerendah: ${group.summary.submittedCount > 0 ? `${group.summary.lowestPercentage}%` : '-'}\tKetuntasan: ${group.summary.passRate}%`;
    const rows =
      group.attempts.length === 0
        ? [`-\tBelum ada peserta dari kelas ${group.className}\t-\t${group.className}\t-\t-\t-\t-\t-\t-`]
        : group.attempts.map((att, idx) =>
            [
              String(idx + 1),
              att.studentName,
              att.studentIdentifier,
              att.studentClass,
              formatAttemptStatusLabel(att.status),
              formatDurationMinutesSeconds(att.elapsedSeconds),
              String(att.violations.length),
              `${att.score}/${att.maxScore}`,
              att.status === 'submitted' ? `${att.percentage}%` : '-',
              att.status === 'submitted'
                ? att.passed
                  ? 'LULUS KKM'
                  : 'BELUM LULUS'
                : 'BELUM SELESAI',
            ].join('\t'),
          );
    return [titleLine, headers.join('\t'), ...rows].join('\n');
  });

  return blocks.join('\n\n');
}
