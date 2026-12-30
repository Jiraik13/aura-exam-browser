-- ============================================================================
-- Aura Exam Browser — MySQL 8.0+ / MariaDB 10.4+ Relational Database Schema
-- Engine: InnoDB | Charset: utf8mb4_unicode_ci
-- DDL murni + konfigurasi awal idempoten: jalankan pada database yang sudah dipilih
-- (mis. database yang dibuat lewat hPanel/phpMyAdmin). Tidak memakai CREATE DATABASE/USE.
-- ============================================================================

-- 1. Tabel Pengguna (Admin, Guru, Siswa)
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  username VARCHAR(80) NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'guru', 'siswa') NOT NULL DEFAULT 'siswa',
  identifier VARCHAR(80) NOT NULL,
  department_or_class VARCHAR(120) NOT NULL,
  assigned_classes_json JSON NULL,
  additional_subjects_json JSON NULL,
  avatar_url TEXT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  tokens_invalid_before BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_users_role (role),
  INDEX idx_users_active (active),
  INDEX idx_users_username (username),
  INDEX idx_users_identifier (identifier)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Tabel Konfigurasi Keamanan Global
CREATE TABLE IF NOT EXISTS global_security_config (
  id TINYINT PRIMARY KEY DEFAULT 1,
  enforce_fullscreen_default TINYINT(1) NOT NULL DEFAULT 1,
  default_max_violations INT NOT NULL DEFAULT 3,
  strict_context_menu_block TINYINT(1) NOT NULL DEFAULT 1,
  maintenance_mode TINYINT(1) NOT NULL DEFAULT 0,
  max_concurrent_exam_sessions INT NOT NULL DEFAULT 500,
  api_write_rate_limit_per_10s INT NOT NULL DEFAULT 120,
  login_rate_limit_per_min INT NOT NULL DEFAULT 30,
  disable_camera_snapshot_upload TINYINT(1) NOT NULL DEFAULT 0,
  progress_save_interval_seconds INT NOT NULL DEFAULT 25,
  shed_non_essential_reads TINYINT(1) NOT NULL DEFAULT 0,
  managed_classes_json JSON NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Tabel Paket Ujian
CREATE TABLE IF NOT EXISTS exams (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  subject VARCHAR(120) NOT NULL,
  target_class VARCHAR(255) NOT NULL,
  target_classes_json JSON NULL,
  scheduled_date VARCHAR(16) NULL,
  scheduled_start_time VARCHAR(8) NULL,
  token VARCHAR(16) NOT NULL UNIQUE,
  duration_minutes INT NOT NULL DEFAULT 30,
  passing_score INT NOT NULL DEFAULT 75,
  status ENUM('draft', 'published', 'closed') NOT NULL DEFAULT 'draft',
  created_by VARCHAR(64) NOT NULL,
  teacher_name VARCHAR(150) NOT NULL,
  require_fullscreen TINYINT(1) NOT NULL DEFAULT 1,
  block_shortcuts TINYINT(1) NOT NULL DEFAULT 1,
  max_violations INT NOT NULL DEFAULT 3,
  shuffle_questions TINYINT(1) NOT NULL DEFAULT 0,
  show_result_to_student TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_exams_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  INDEX idx_exams_status (status),
  INDEX idx_exams_token (token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Tabel Butir Soal Ujian
CREATE TABLE IF NOT EXISTS questions (
  id VARCHAR(64) PRIMARY KEY,
  exam_id VARCHAR(64) NOT NULL,
  code VARCHAR(64) NULL,
  subject VARCHAR(120) NULL,
  class_level VARCHAR(120) NULL,
  topic VARCHAR(200) NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  type VARCHAR(32) NOT NULL DEFAULT 'multiple-choice',
  text TEXT NOT NULL,
  image_url TEXT NULL,
  options_json JSON NOT NULL,
  option_images_json JSON NULL,
  correct_answer TEXT NOT NULL,
  points INT NOT NULL DEFAULT 20,
  explanation TEXT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_questions_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
  INDEX idx_questions_exam_order (exam_id, sort_order, id),
  INDEX idx_questions_exam_type_active_order (exam_id, type, active, sort_order),
  INDEX idx_questions_exam_active (exam_id, active),
  INDEX idx_questions_code (code),
  INDEX idx_questions_subject (subject),
  INDEX idx_questions_class_level (class_level),
  INDEX idx_questions_topic (topic)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4b. Tabel Terpisah Media Gambar Soal & Referensi Pemakaian
CREATE TABLE IF NOT EXISTS question_media (
  id VARCHAR(64) PRIMARY KEY,
  exam_id VARCHAR(64) NOT NULL,
  url VARCHAR(500) NOT NULL UNIQUE,
  relative_path VARCHAR(500) NOT NULL,
  mime_type VARCHAR(64) NOT NULL,
  size_bytes INT NOT NULL DEFAULT 0,
  created_by VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_qmedia_exam (exam_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS question_media_refs (
  question_id VARCHAR(64) NOT NULL,
  slot VARCHAR(32) NOT NULL,
  media_url VARCHAR(500) NOT NULL,
  PRIMARY KEY (question_id, slot),
  INDEX idx_qmref_url (media_url),
  CONSTRAINT fk_qmref_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Tabel Sesi Pengerjaan Ujian Siswa
CREATE TABLE IF NOT EXISTS exam_attempts (
  id VARCHAR(64) PRIMARY KEY,
  exam_id VARCHAR(64) NOT NULL,
  student_id VARCHAR(64) NOT NULL,
  status ENUM('in_progress', 'submitted', 'locked') NOT NULL DEFAULT 'in_progress',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at DATETIME NULL,
  elapsed_seconds INT NOT NULL DEFAULT 0,
  score INT NOT NULL DEFAULT 0,
  max_score INT NOT NULL DEFAULT 0,
  percentage INT NOT NULL DEFAULT 0,
  passed TINYINT(1) NOT NULL DEFAULT 0,
  camera_status VARCHAR(24) NULL,
  camera_snapshot MEDIUMTEXT NULL,
  CONSTRAINT fk_attempts_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
  CONSTRAINT fk_attempts_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_attempts_exam_student (exam_id, student_id),
  INDEX idx_attempts_exam_status (exam_id, status),
  INDEX idx_attempts_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Tabel Jawaban & Penanda Ragu-ragu Per Soal
CREATE TABLE IF NOT EXISTS attempt_answers (
  attempt_id VARCHAR(64) NOT NULL,
  question_id VARCHAR(64) NOT NULL,
  selected_answer TEXT NULL,
  is_flagged TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT fk_ans_attempt FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
  CONSTRAINT fk_ans_question FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Tabel Log Pelanggaran Integritas Siswa
CREATE TABLE IF NOT EXISTS violations (
  id VARCHAR(64) PRIMARY KEY,
  attempt_id VARCHAR(64) NOT NULL,
  type ENUM('focus_loss', 'fullscreen_exit', 'shortcut_blocked', 'context_menu', 'camera_blocked') NOT NULL,
  detail VARCHAR(500) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_violations_attempt FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
  INDEX idx_violations_attempt (attempt_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Tabel Log Audit Sistem & Keamanan
CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  actor_id VARCHAR(64) NOT NULL,
  actor_name VARCHAR(150) NOT NULL,
  actor_role ENUM('admin', 'guru', 'siswa') NOT NULL,
  action VARCHAR(80) NOT NULL,
  target VARCHAR(500) NOT NULL,
  severity ENUM('info', 'warning', 'critical') NOT NULL DEFAULT 'info',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created (created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Tabel Sesi Login Aktif & Riwayat Login Pengguna
CREATE TABLE IF NOT EXISTS user_sessions (
  user_id VARCHAR(64) PRIMARY KEY,
  status ENUM('online', 'offline') NOT NULL DEFAULT 'online',
  login_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_active_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  device_info VARCHAR(255) NOT NULL DEFAULT 'Web Browser',
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_sessions_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Konfigurasi Awal Sistem (Idempotent)
-- ============================================================================

INSERT IGNORE INTO global_security_config (
  id, enforce_fullscreen_default, default_max_violations, strict_context_menu_block, maintenance_mode,
  max_concurrent_exam_sessions, api_write_rate_limit_per_10s, login_rate_limit_per_min,
  disable_camera_snapshot_upload, progress_save_interval_seconds, shed_non_essential_reads, managed_classes_json
) VALUES (
  1, 1, 3, 1, 0, 500, 120, 30, 0, 25, 0,
  JSON_ARRAY('X IPA 1', 'X IPA 2', 'XI IPA 1', 'XI IPA 2', 'XII IPA 1', 'XII IPA 2', 'XII IPA 3', 'XII IPS 1', 'XII IPS 2')
);
