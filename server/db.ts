import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql, { Connection, ConnectionOptions, Pool, PoolOptions, RowDataPacket } from 'mysql2/promise';

export interface DbStatus {
  connected: boolean;
  host: string;
  port: number;
  database: string;
  error?: string;
}

const DEFAULT_SOCKET = '/run/mysqld/mysqld.sock';
let pool: Pool | null = null;

function isUsingRemoteTcp(): boolean {
  const host = process.env.MYSQL_HOST?.trim();
  const password = process.env.MYSQL_PASSWORD?.trim();
  if (host && host !== '127.0.0.1' && host !== 'localhost') {
    return true;
  }
  return Boolean(password);
}

function ensureLocalMariaDbRunning(): void {
  if (process.env.NODE_ENV === 'production') return;
  if (isUsingRemoteTcp()) return;
  if (fs.existsSync(DEFAULT_SOCKET)) return;
  try {
    execSync('service mariadb start', { stdio: 'ignore' });
  } catch {
    // Ignore if mariadb service is unavailable in external environments
  }
}

function getConnectionOptions(includeDatabase: boolean): ConnectionOptions {
  const database = process.env.MYSQL_DATABASE || 'aura_exam_browser';
  const user = process.env.MYSQL_USER || 'root';

  if (!isUsingRemoteTcp() && fs.existsSync(DEFAULT_SOCKET)) {
    return {
      socketPath: process.env.MYSQL_SOCKET || DEFAULT_SOCKET,
      user,
      ...(includeDatabase ? { database } : {}),
    };
  }

  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user,
    password: process.env.MYSQL_PASSWORD || '',
    ...(includeDatabase ? { database } : {}),
  };
}

function getDisplayTarget() {
  return {
    host: isUsingRemoteTcp()
      ? process.env.MYSQL_HOST || '127.0.0.1'
      : fs.existsSync(DEFAULT_SOCKET)
        ? 'localhost (Unix Socket)'
        : process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE || 'aura_exam_browser',
  };
}

export function getPool(): Pool {
  if (!pool) {
    const base = getConnectionOptions(true);
    const poolLimit = Math.max(10, Math.min(100, Number(process.env.MYSQL_POOL_LIMIT || 40)));
    const poolOpts: PoolOptions = {
      ...base,
      waitForConnections: true,
      connectionLimit: poolLimit,
      maxIdle: 15,
      idleTimeout: 60000,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      connectTimeout: 10000,
      timezone: 'Z',
    };
    pool = mysql.createPool(poolOpts);
  }
  return pool;
}

export function getSchemaSqlPath(): string {
  const cwdPath = path.resolve(process.cwd(), 'database', 'schema.sql');
  if (fs.existsSync(cwdPath)) return cwdPath;
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'database', 'schema.sql');
}

export async function initializeDatabase(): Promise<DbStatus> {
  ensureLocalMariaDbRunning();
  const target = getDisplayTarget();
  try {
    const connOpts = getConnectionOptions(true);
    const safeDbName = target.database.replace(/`/g, '');

    let schemaConn: Connection;
    try {
      schemaConn = await mysql.createConnection({
        ...connOpts,
        multipleStatements: true,
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== 'ER_BAD_DB_ERROR') throw err;

      // Shared hosting umumnya melarang CREATE DATABASE — jika ini gagal, beri pesan yang bisa ditindaklanjuti.
      const bootstrapConn = await mysql.createConnection({
        ...getConnectionOptions(false),
        multipleStatements: false,
      });
      try {
        await bootstrapConn.query(
          `CREATE DATABASE IF NOT EXISTS \`${safeDbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
        );
      } catch (createErr) {
        const detail = createErr instanceof Error ? createErr.message : String(createErr);
        throw new Error(
          `Database "${target.database}" belum ada dan user MySQL tidak dapat membuatnya (${detail}). Buat database ini terlebih dahulu melalui panel hosting/phpMyAdmin.`,
        );
      } finally {
        await bootstrapConn.end().catch(() => {});
      }

      schemaConn = await mysql.createConnection({
        ...connOpts,
        multipleStatements: true,
      });
    }

    try {
      const schemaPath = getSchemaSqlPath();
      if (!fs.existsSync(schemaPath)) {
        throw new Error(`File schema database tidak ditemukan: ${schemaPath}`);
      }
      const sql = fs.readFileSync(schemaPath, 'utf8');
      await schemaConn.query(sql);
    } finally {
      await schemaConn.end().catch(() => {});
    }

    // Reset pool so it binds cleanly after schema bootstrap
    if (pool) {
      await pool.end().catch(() => {});
      pool = null;
    }

    const activePool = getPool();
    await activePool.query<RowDataPacket[]>('SELECT 1');

    // Safe migration for pre-existing databases + performance indexes for 400+ concurrent users
    try {
      await activePool.query(
        `ALTER TABLE exams MODIFY COLUMN target_class VARCHAR(255) NOT NULL`,
      );
      await activePool.query(
        `ALTER TABLE exams ADD COLUMN IF NOT EXISTS target_classes_json JSON NULL AFTER target_class`,
      );
      await activePool.query(
        `ALTER TABLE exams ADD COLUMN IF NOT EXISTS scheduled_date VARCHAR(16) NULL AFTER target_classes_json`,
      );
      await activePool.query(
        `ALTER TABLE exams ADD COLUMN IF NOT EXISTS scheduled_start_time VARCHAR(8) NULL AFTER scheduled_date`,
      );
      await activePool.query(
        `ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS camera_status VARCHAR(24) NULL`,
      );
      await activePool.query(
        `ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS camera_snapshot MEDIUMTEXT NULL`,
      );
      await activePool.query(
        `ALTER TABLE violations MODIFY COLUMN type ENUM('focus_loss', 'fullscreen_exit', 'shortcut_blocked', 'context_menu', 'camera_blocked') NOT NULL`,
      );
      await activePool.query(
        `CREATE TABLE IF NOT EXISTS user_sessions (
          user_id VARCHAR(64) PRIMARY KEY,
          status ENUM('online', 'offline') NOT NULL DEFAULT 'online',
          login_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          last_active_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          device_info VARCHAR(255) NOT NULL DEFAULT 'Web Browser',
          CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          INDEX idx_sessions_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_attempts_exam_student ON exam_attempts (exam_id, student_id, status)`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_questions_exam_order ON questions (exam_id, sort_order)`,
      );
      await activePool.query(
        `ALTER TABLE global_security_config ADD COLUMN IF NOT EXISTS max_concurrent_exam_sessions INT NOT NULL DEFAULT 500`,
      );
      await activePool.query(
        `ALTER TABLE global_security_config ADD COLUMN IF NOT EXISTS api_write_rate_limit_per_10s INT NOT NULL DEFAULT 120`,
      );
      await activePool.query(
        `ALTER TABLE global_security_config ADD COLUMN IF NOT EXISTS login_rate_limit_per_min INT NOT NULL DEFAULT 30`,
      );
      await activePool.query(
        `ALTER TABLE global_security_config ADD COLUMN IF NOT EXISTS disable_camera_snapshot_upload TINYINT(1) NOT NULL DEFAULT 0`,
      );
      await activePool.query(
        `ALTER TABLE global_security_config ADD COLUMN IF NOT EXISTS progress_save_interval_seconds INT NOT NULL DEFAULT 25`,
      );
      await activePool.query(
        `ALTER TABLE global_security_config ADD COLUMN IF NOT EXISTS shed_non_essential_reads TINYINT(1) NOT NULL DEFAULT 0`,
      );
      await activePool.query(
        `ALTER TABLE global_security_config ADD COLUMN IF NOT EXISTS managed_classes_json JSON NULL`,
      );
      await activePool.query(
        `ALTER TABLE questions ADD COLUMN IF NOT EXISTS image_url TEXT NULL`,
      );
      await activePool.query(
        `ALTER TABLE questions ADD COLUMN IF NOT EXISTS option_images_json JSON NULL`,
      );
      await activePool.query(
        `ALTER TABLE questions ADD COLUMN IF NOT EXISTS code VARCHAR(64) NULL`,
      );
      await activePool.query(
        `ALTER TABLE questions ADD COLUMN IF NOT EXISTS subject VARCHAR(120) NULL`,
      );
      await activePool.query(
        `ALTER TABLE questions ADD COLUMN IF NOT EXISTS class_level VARCHAR(120) NULL`,
      );
      await activePool.query(
        `ALTER TABLE questions ADD COLUMN IF NOT EXISTS topic VARCHAR(200) NULL`,
      );
      await activePool.query(
        `ALTER TABLE questions ADD COLUMN IF NOT EXISTS active TINYINT(1) NOT NULL DEFAULT 1`,
      );
      await activePool.query(
        `ALTER TABLE questions MODIFY COLUMN type VARCHAR(32) NOT NULL DEFAULT 'multiple-choice'`,
      );
      await activePool.query(
        `ALTER TABLE questions MODIFY COLUMN correct_answer TEXT NOT NULL`,
      );
      await activePool.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(80) NULL AFTER name`,
      );
      await activePool.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_classes_json JSON NULL AFTER department_or_class`,
      );
      await activePool.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS additional_subjects_json JSON NULL AFTER assigned_classes_json`,
      );
      await activePool.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL AFTER additional_subjects_json`,
      );
      await activePool.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER active`,
      );
      await activePool.query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS tokens_invalid_before BIGINT NOT NULL DEFAULT 0 AFTER must_change_password`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_users_identifier ON users (identifier)`,
      );
      await activePool.query(
        `UPDATE global_security_config
         SET managed_classes_json = JSON_ARRAY('X IPA 1', 'X IPA 2', 'XI IPA 1', 'XI IPA 2', 'XII IPA 1', 'XII IPA 2', 'XII IPA 3', 'XII IPS 1', 'XII IPS 2')
         WHERE id = 1 AND managed_classes_json IS NULL`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC)`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_attempts_student_started ON exam_attempts (student_id, started_at DESC)`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_attempts_status ON exam_attempts (status)`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_attempts_exam_status ON exam_attempts (exam_id, status)`,
      );
      await activePool.query(
        `ALTER TABLE attempt_answers MODIFY COLUMN selected_answer TEXT NULL`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_users_role_active_created ON users (role, active, created_at DESC)`,
      );
      await activePool.query(
        `CREATE INDEX IF NOT EXISTS idx_violations_attempt_created ON violations (attempt_id, created_at ASC)`,
      );

      // Separated media storage & reference-tracking tables + Bank Soal search/filter indexes
      await activePool.query(
        `CREATE TABLE IF NOT EXISTS question_media (
          id VARCHAR(64) PRIMARY KEY,
          exam_id VARCHAR(64) NOT NULL,
          url VARCHAR(500) NOT NULL UNIQUE,
          relative_path VARCHAR(500) NOT NULL,
          mime_type VARCHAR(64) NOT NULL,
          size_bytes INT NOT NULL DEFAULT 0,
          created_by VARCHAR(64) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_qmedia_exam (exam_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      );
      await activePool.query(
        `CREATE TABLE IF NOT EXISTS question_media_refs (
          question_id VARCHAR(64) NOT NULL,
          slot VARCHAR(32) NOT NULL,
          media_url VARCHAR(500) NOT NULL,
          PRIMARY KEY (question_id, slot),
          INDEX idx_qmref_url (media_url),
          CONSTRAINT fk_qmref_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      );

      const questionIndexSqls = [
        `CREATE INDEX IF NOT EXISTS idx_questions_exam_order_id ON questions (exam_id, sort_order, id)`,
        `CREATE INDEX IF NOT EXISTS idx_questions_exam_type_active_order ON questions (exam_id, type, active, sort_order)`,
        `CREATE INDEX IF NOT EXISTS idx_questions_exam_active ON questions (exam_id, active)`,
        `CREATE INDEX IF NOT EXISTS idx_questions_code ON questions (code)`,
        `CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions (subject)`,
        `CREATE INDEX IF NOT EXISTS idx_questions_class_level ON questions (class_level)`,
        `CREATE INDEX IF NOT EXISTS idx_questions_topic ON questions (topic)`,
      ];
      for (const indexSql of questionIndexSqls) {
        try {
          await activePool.query(indexSql);
        } catch {
          // Ignore if index already exists or engine differs
        }
      }

      // Backfill question_media_refs for pre-existing questions
      try {
        const [mediaQuestions] = await activePool.query<RowDataPacket[]>(
          `SELECT id, image_url, option_images_json FROM questions WHERE image_url IS NOT NULL OR option_images_json IS NOT NULL`,
        );
        for (const row of mediaQuestions) {
          const qId = String(row.id);
          if (typeof row.image_url === 'string' && row.image_url.trim()) {
            await activePool.query(
              `INSERT IGNORE INTO question_media_refs (question_id, slot, media_url) VALUES (?, 'question', ?)`,
              [qId, row.image_url.trim()],
            );
          }
          if (row.option_images_json) {
            let optImages: unknown = row.option_images_json;
            if (typeof optImages === 'string') {
              try {
                optImages = JSON.parse(optImages);
              } catch {
                optImages = null;
              }
            }
            if (Array.isArray(optImages)) {
              for (let idx = 0; idx < optImages.length; idx++) {
                const url = optImages[idx];
                if (typeof url === 'string' && url.trim()) {
                  await activePool.query(
                    `INSERT IGNORE INTO question_media_refs (question_id, slot, media_url) VALUES (?, ?, ?)`,
                    [qId, `opt_${idx}`, url.trim()],
                  );
                }
              }
            }
          }
        }
      } catch {
        // Ignore backfill errors on initial empty schema
      }
    } catch {
      // Ignore if database engine does not support IF NOT EXISTS or column/index already matches
    }

    return {
      connected: true,
      host: target.host,
      port: target.port,
      database: target.database,
    };
  } catch (err) {
    return {
      connected: false,
      host: target.host,
      port: target.port,
      database: target.database,
      error: err instanceof Error ? err.message : 'Unable to connect to MySQL server',
    };
  }
}

export async function checkDbHealth(): Promise<DbStatus> {
  ensureLocalMariaDbRunning();
  const target = getDisplayTarget();
  try {
    const activePool = getPool();
    await activePool.query<RowDataPacket[]>('SELECT 1 AS ok');
    return {
      connected: true,
      host: target.host,
      port: target.port,
      database: target.database,
    };
  } catch (err) {
    return {
      connected: false,
      host: target.host,
      port: target.port,
      database: target.database,
      error: err instanceof Error ? err.message : 'MySQL connection unavailable',
    };
  }
}
