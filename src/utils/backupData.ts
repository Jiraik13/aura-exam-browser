import { PlatformState } from '../store/useExamStore';
import {
  AuditLogEntry,
  Exam,
  ExamAttempt,
  GlobalSecurityConfig,
  UserAccount,
  UserLoginSession,
} from '../types';

export interface BackupArchive {
  version: number;
  appName: string;
  exportedAt: string;
  exportedBy: string;
  sourceMode: 'mysql' | 'local';
  summary: {
    users: number;
    exams: number;
    questions: number;
    attempts: number;
    auditLogs: number;
    userSessions: number;
  };
  data: {
    users: UserAccount[];
    exams: Exam[];
    attempts: ExamAttempt[];
    auditLogs: AuditLogEntry[];
    userSessions: UserLoginSession[];
    globalConfig: GlobalSecurityConfig;
  };
}

export function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(
    date.getHours(),
  )}-${pad(date.getMinutes())}`;
}

export function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildClientBackupJson(
  state: PlatformState,
  exportedBy: string,
  sourceMode: 'mysql' | 'local',
): BackupArchive {
  const totalQuestions = state.exams.reduce((sum, ex) => sum + ex.questions.length, 0);
  return {
    version: 1,
    appName: 'Aura Exam Browser',
    exportedAt: new Date().toISOString(),
    exportedBy,
    sourceMode,
    summary: {
      users: state.users.length,
      exams: state.exams.length,
      questions: totalQuestions,
      attempts: state.attempts.length,
      auditLogs: state.auditLogs.length,
      userSessions: state.userSessions.length,
    },
    data: {
      // Strip raw passwords in JSON archive for safer storage
      users: state.users.map((u) => ({ ...u, password: '' })),
      exams: state.exams,
      attempts: state.attempts,
      auditLogs: state.auditLogs,
      userSessions: state.userSessions,
      globalConfig: state.globalConfig,
    },
  };
}

function escapeSql(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '0';
  const escaped = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\x1a/g, '\\Z');
  return `'${escaped}'`;
}

function toMysqlDatetime(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function buildClientBackupSql(state: PlatformState, exportedBy: string): string {
  const lines: string[] = [
    '-- ============================================================================',
    `-- Aura Exam Browser — Backup SQL (${new Date().toISOString()})`,
    `-- Diekspor oleh: ${exportedBy}`,
    '-- ============================================================================',
    '',
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 0;',
    '',
    `REPLACE INTO global_security_config (id, enforce_fullscreen_default, default_max_violations, strict_context_menu_block, maintenance_mode, managed_classes_json) VALUES (1, ${escapeSql(
      state.globalConfig.enforceFullscreenDefault,
    )}, ${escapeSql(state.globalConfig.defaultMaxViolations)}, ${escapeSql(
      state.globalConfig.strictContextMenuBlock,
    )}, ${escapeSql(state.globalConfig.maintenanceMode)}, ${escapeSql(
      Array.isArray(state.globalConfig.managedClasses)
        ? JSON.stringify(state.globalConfig.managedClasses)
        : null,
    )});`,
    '',
  ];

  if (state.users.length > 0) {
    lines.push('-- Users');
    for (const u of state.users) {
      lines.push(
        `REPLACE INTO users (id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, additional_subjects_json, avatar_url, active, created_at) VALUES (${escapeSql(
          u.id,
        )}, ${escapeSql(u.name)}, ${escapeSql(u.username ?? null)}, ${escapeSql(u.email)}, ${escapeSql(
          u.password && (u.password.startsWith('$2') || u.password.startsWith('scrypt:'))
            ? u.password
            : '',
        )}, ${escapeSql(u.role)}, ${escapeSql(u.identifier)}, ${escapeSql(
          u.departmentOrClass,
        )}, ${escapeSql(
          u.role === 'guru' ? JSON.stringify(Array.isArray(u.assignedClasses) ? u.assignedClasses : []) : null,
        )}, ${escapeSql(
          u.role === 'guru' ? JSON.stringify(Array.isArray(u.additionalSubjects) ? u.additionalSubjects : []) : null,
        )}, ${escapeSql(u.avatarUrl ?? null)}, ${escapeSql(u.active)}, ${escapeSql(toMysqlDatetime(u.createdAt))});`,
      );
    }
    lines.push('');
  }

  if (state.exams.length > 0) {
    lines.push('-- Exams & Questions');
    for (const e of state.exams) {
      lines.push(
        `REPLACE INTO exams (id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time, token, duration_minutes, passing_score, status, created_by, teacher_name, require_fullscreen, block_shortcuts, max_violations, shuffle_questions, show_result_to_student, created_at) VALUES (${escapeSql(
          e.id,
        )}, ${escapeSql(e.title)}, ${escapeSql(e.subject)}, ${escapeSql(
          e.targetClasses.join(', '),
        )}, ${escapeSql(JSON.stringify(e.targetClasses))}, ${escapeSql(
          e.scheduledDate ?? null,
        )}, ${escapeSql(e.scheduledStartTime ?? null)}, ${escapeSql(e.token)}, ${escapeSql(
          e.durationMinutes,
        )}, ${escapeSql(e.passingScore)}, ${escapeSql(e.status)}, ${escapeSql(
          e.createdBy,
        )}, ${escapeSql(e.teacherName)}, ${escapeSql(e.security.requireFullscreen)}, ${escapeSql(
          e.security.blockShortcuts,
        )}, ${escapeSql(e.security.maxViolations)}, ${escapeSql(
          e.security.shuffleQuestions,
        )}, ${escapeSql(e.security.showResultToStudent)}, ${escapeSql(toMysqlDatetime(e.createdAt))});`,
      );
      e.questions.forEach((q, idx) => {
        lines.push(
          `REPLACE INTO questions (id, exam_id, code, subject, class_level, topic, active, type, text, image_url, options_json, option_images_json, correct_answer, points, explanation, sort_order) VALUES (${escapeSql(
            q.id,
          )}, ${escapeSql(e.id)}, ${escapeSql(q.code ?? null)}, ${escapeSql(
            q.subject ?? null,
          )}, ${escapeSql(q.classLevel ?? null)}, ${escapeSql(q.topic ?? null)}, ${escapeSql(
            q.active !== false,
          )}, ${escapeSql(q.type)}, ${escapeSql(q.text)}, ${escapeSql(
            q.imageUrl ?? null,
          )}, ${escapeSql(JSON.stringify(q.options))}, ${escapeSql(
            q.optionImages ? JSON.stringify(q.optionImages) : null,
          )}, ${escapeSql(q.correctAnswer)}, ${escapeSql(q.points)}, ${escapeSql(
            q.explanation ?? null,
          )}, ${idx + 1});`,
        );
      });
    }
    lines.push('');
  }

  if (state.attempts.length > 0) {
    lines.push('-- Exam Attempts, Answers & Violations');
    for (const a of state.attempts) {
      lines.push(
        `REPLACE INTO exam_attempts (id, exam_id, student_id, status, started_at, submitted_at, elapsed_seconds, score, max_score, percentage, passed, camera_status, camera_snapshot) VALUES (${escapeSql(
          a.id,
        )}, ${escapeSql(a.examId)}, ${escapeSql(a.studentId)}, ${escapeSql(a.status)}, ${escapeSql(
          toMysqlDatetime(a.startedAt),
        )}, ${escapeSql(toMysqlDatetime(a.submittedAt))}, ${escapeSql(a.elapsedSeconds)}, ${escapeSql(
          a.score,
        )}, ${escapeSql(a.maxScore)}, ${escapeSql(a.percentage)}, ${escapeSql(a.passed)}, ${escapeSql(
          a.cameraStatus ?? null,
        )}, ${escapeSql(a.cameraSnapshot ?? null)});`,
      );
      const qIds = Array.from(new Set([...Object.keys(a.answers), ...a.flaggedQuestions]));
      for (const qId of qIds) {
        lines.push(
          `REPLACE INTO attempt_answers (attempt_id, question_id, selected_answer, is_flagged) VALUES (${escapeSql(
            a.id,
          )}, ${escapeSql(qId)}, ${escapeSql(a.answers[qId] ?? null)}, ${escapeSql(
            a.flaggedQuestions.includes(qId),
          )});`,
        );
      }
      for (const v of a.violations) {
        lines.push(
          `REPLACE INTO violations (id, attempt_id, type, detail, created_at) VALUES (${escapeSql(
            v.id,
          )}, ${escapeSql(a.id)}, ${escapeSql(v.type)}, ${escapeSql(v.detail)}, ${escapeSql(
            toMysqlDatetime(v.timestamp),
          )});`,
        );
      }
    }
    lines.push('');
  }

  if (state.auditLogs.length > 0) {
    lines.push('-- Audit Logs');
    for (const log of state.auditLogs) {
      lines.push(
        `REPLACE INTO audit_logs (id, actor_id, actor_name, actor_role, action, target, severity, created_at) VALUES (${escapeSql(
          log.id,
        )}, ${escapeSql(log.actorId)}, ${escapeSql(log.actorName)}, ${escapeSql(
          log.actorRole,
        )}, ${escapeSql(log.action)}, ${escapeSql(log.target)}, ${escapeSql(
          log.severity,
        )}, ${escapeSql(toMysqlDatetime(log.timestamp))});`,
      );
    }
    lines.push('');
  }

  lines.push('SET FOREIGN_KEY_CHECKS = 1;', '');
  return lines.join('\n');
}

export function parseBackupJsonFile(rawText: string): {
  archive?: BackupArchive;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawText) as Partial<BackupArchive> & {
      users?: UserAccount[];
      exams?: Exam[];
      attempts?: ExamAttempt[];
      globalConfig?: GlobalSecurityConfig;
      auditLogs?: AuditLogEntry[];
      userSessions?: UserLoginSession[];
    };

    // Support both wrapped BackupArchive and raw PlatformState JSON
    const dataBlock = parsed.data ?? (parsed.users && parsed.exams ? parsed : null);
    if (
      !dataBlock ||
      !Array.isArray(dataBlock.users) ||
      !Array.isArray(dataBlock.exams) ||
      !Array.isArray(dataBlock.attempts) ||
      !dataBlock.globalConfig
    ) {
      return {
        error:
          'Format file backup tidak valid. Pastikan Anda memilih file backup .JSON yang diekspor dari Aura Exam Browser.',
      };
    }

    const totalQuestions = dataBlock.exams.reduce(
      (sum, ex) => sum + (Array.isArray(ex.questions) ? ex.questions.length : 0),
      0,
    );

    const archive: BackupArchive = {
      version: parsed.version ?? 1,
      appName: parsed.appName ?? 'Aura Exam Browser',
      exportedAt: parsed.exportedAt ?? new Date().toISOString(),
      exportedBy: parsed.exportedBy ?? 'Administrator',
      sourceMode: parsed.sourceMode ?? 'local',
      summary: {
        users: dataBlock.users.length,
        exams: dataBlock.exams.length,
        questions: totalQuestions,
        attempts: dataBlock.attempts.length,
        auditLogs: Array.isArray(dataBlock.auditLogs) ? dataBlock.auditLogs.length : 0,
        userSessions: Array.isArray(dataBlock.userSessions) ? dataBlock.userSessions.length : 0,
      },
      data: {
        users: dataBlock.users,
        exams: dataBlock.exams,
        attempts: dataBlock.attempts,
        auditLogs: Array.isArray(dataBlock.auditLogs) ? dataBlock.auditLogs : [],
        userSessions: Array.isArray(dataBlock.userSessions) ? dataBlock.userSessions : [],
        globalConfig: dataBlock.globalConfig,
      },
    };
    return { archive };
  } catch {
    return {
      error: 'File tidak dapat dibaca sebagai JSON yang valid.',
    };
  }
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildAllScoresBackupExcelHtml(attempts: ExamAttempt[], exams: Exam[]): string {
  const examMap = new Map(exams.map((e) => [e.id, e]));
  const rows = attempts.map((att, idx) => {
    const exam = examMap.get(att.examId);
    const statusLabel =
      att.status === 'submitted'
        ? att.passed
          ? 'Lulus'
          : 'Belum Lulus'
        : att.status === 'locked'
          ? 'Terkunci'
          : 'Sedang Berlangsung';
    return `<tr>
      <td style="text-align:center;">${idx + 1}</td>
      <td>${escapeHtml(att.studentName)}</td>
      <td style="mso-number-format:'\\@';">${escapeHtml(att.studentIdentifier)}</td>
      <td>${escapeHtml(att.studentClass)}</td>
      <td>${escapeHtml(att.examTitle)}</td>
      <td>${escapeHtml(exam?.subject ?? '-')}</td>
      <td style="text-align:center;">${att.score} / ${att.maxScore}</td>
      <td style="text-align:center;font-weight:bold;">${att.percentage}%</td>
      <td style="text-align:center;">${att.violations.length}</td>
      <td style="text-align:center;">${escapeHtml(statusLabel)}</td>
      <td>${escapeHtml(att.submittedAt ? new Date(att.submittedAt).toLocaleString('id-ID') : '-')}</td>
    </tr>`;
  });

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8" /></head>
<body>
  <table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt;">
    <thead>
      <tr style="background:#0f172a;color:#ffffff;font-weight:bold;">
        <th>No</th>
        <th>Nama Siswa</th>
        <th>NISN</th>
        <th>Kelas</th>
        <th>Judul Ujian</th>
        <th>Mata Pelajaran</th>
        <th>Skor</th>
        <th>Nilai (%)</th>
        <th>Pelanggaran</th>
        <th>Status</th>
        <th>Waktu Kumpul</th>
      </tr>
    </thead>
    <tbody>
      ${rows.join('\n')}
    </tbody>
  </table>
</body>
</html>`;
}
