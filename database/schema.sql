-- ============================================================================
-- Aura Exam Browser — MySQL 8.0+ Relational Database Schema & Seed Data
-- Engine: InnoDB | Charset: utf8mb4_unicode_ci
-- ============================================================================

CREATE DATABASE IF NOT EXISTS aura_exam_browser
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE aura_exam_browser;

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
-- Seed Data Awal (Idempotent)
-- ============================================================================

INSERT IGNORE INTO global_security_config (
  id, enforce_fullscreen_default, default_max_violations, strict_context_menu_block, maintenance_mode,
  max_concurrent_exam_sessions, api_write_rate_limit_per_10s, login_rate_limit_per_min,
  disable_camera_snapshot_upload, progress_save_interval_seconds, shed_non_essential_reads, managed_classes_json
) VALUES (
  1, 1, 3, 1, 0, 500, 120, 30, 0, 25, 0,
  JSON_ARRAY('X IPA 1', 'X IPA 2', 'XI IPA 1', 'XI IPA 2', 'XII IPA 1', 'XII IPA 2', 'XII IPA 3', 'XII IPS 1', 'XII IPS 2')
);

INSERT IGNORE INTO users (
  id, name, username, email, password_hash, role, identifier, department_or_class, assigned_classes_json, active, created_at
) VALUES
  ('usr-admin-1', 'Dr. Hendra Wijaya, M.Kom.', 'admin.hendra', 'admin@auraexam.sch.id', 'password123', 'admin', 'ADM-001', 'Pusat Teknologi & Integritas Ujian', NULL, 1, '2026-01-10 08:00:00'),
  ('usr-guru-1', 'Budi Santoso, S.Pd., M.T.', 'budi.santoso', 'guru@auraexam.sch.id', 'password123', 'guru', 'NIP 198804122015021001', 'Informatika & TIK', JSON_ARRAY('XII IPA 1', 'XII IPA 2', 'XII IPA 3'), 1, '2026-01-12 08:30:00'),
  ('usr-guru-2', 'Siti Rahmawati, M.Pd.', 'siti.rahmawati', 'siti.guru@auraexam.sch.id', 'password123', 'guru', 'NIP 199007192018032004', 'Matematika & Sains', JSON_ARRAY('XII IPA 1', 'XII IPA 2', 'XII IPS 1'), 1, '2026-01-15 09:00:00'),
  ('usr-siswa-1', 'Fauzan Azima', 'fauzan.azima', 'siswa@auraexam.sch.id', 'password123', 'siswa', 'NISN 0074829103', 'XII IPA 1', NULL, 1, '2026-02-01 07:15:00'),
  ('usr-siswa-2', 'Nadia Putri Maharani', 'nadia.putri', 'nadia@auraexam.sch.id', 'password123', 'siswa', 'NISN 0074829104', 'XII IPA 1', NULL, 1, '2026-02-01 07:20:00'),
  ('usr-siswa-3', 'Rafi Pratama Putra', 'rafi.pratama', 'rafi@auraexam.sch.id', 'password123', 'siswa', 'NISN 0074829109', 'XII IPA 2', NULL, 1, '2026-02-02 07:25:00');

INSERT IGNORE INTO exams (
  id, title, subject, target_class, target_classes_json, scheduled_date, scheduled_start_time, token, duration_minutes, passing_score, status,
  created_by, teacher_name, require_fullscreen, block_shortcuts, max_violations,
  shuffle_questions, show_result_to_student, created_at
) VALUES
  ('exam-inf-2026', 'Ujian Akhir Semester: Informatika & Arsitektur Web', 'Informatika', 'XII IPA 1, XII IPA 2', JSON_ARRAY('XII IPA 1', 'XII IPA 2'), '2026-12-01', '07:30', 'INF2026', 30, 75, 'published', 'usr-guru-1', 'Budi Santoso, S.Pd., M.T.', 1, 1, 3, 0, 1, '2026-11-28 09:00:00'),
  ('exam-mtk-2026', 'Evaluasi Tengah Semester: Kalkulus & Aljabar Linear', 'Matematika', 'XII IPA 1, XII IPA 2, XII IPS 1', JSON_ARRAY('XII IPA 1', 'XII IPA 2', 'XII IPS 1'), '2026-12-20', '09:00', 'MTK901', 45, 70, 'published', 'usr-guru-2', 'Siti Rahmawati, M.Pd.', 1, 1, 3, 1, 1, '2026-11-30 10:30:00'),
  ('exam-draft-1', 'Simulasi Tryout UTBK — Penalaran Kuantitatif', 'Informatika', 'XII IPA 2, XII IPA 3', JSON_ARRAY('XII IPA 2', 'XII IPA 3'), '2026-12-22', '10:00', 'SIM404', 25, 75, 'draft', 'usr-guru-1', 'Budi Santoso, S.Pd., M.T.', 1, 1, 2, 0, 0, '2026-12-01 14:00:00');

INSERT IGNORE INTO questions (
  id, exam_id, type, text, options_json, correct_answer, points, explanation, sort_order
) VALUES
  ('q-inf-1', 'exam-inf-2026', 'multiple-choice', 'Protokol apa yang digunakan untuk menjamin komunikasi terenkripsi antara browser dan server web?', JSON_ARRAY('HTTP', 'FTP', 'HTTPS (TLS/SSL)', 'Telnet'), 'HTTPS (TLS/SSL)', 20, 'HTTPS menggunakan lapisan enkripsi TLS/SSL untuk menjaga kerahasiaan dan integritas data.', 1),
  ('q-inf-2', 'exam-inf-2026', 'multiple-choice', 'Dalam basis data relasional, kunci yang digunakan untuk menjaga integritas referensial antar tabel disebut?', JSON_ARRAY('Candidate Key', 'Foreign Key', 'Composite Index', 'Hash Key'), 'Foreign Key', 20, 'Foreign Key merujuk pada Primary Key di tabel lain untuk menjaga relasi tetap konsisten.', 2),
  ('q-inf-3', 'exam-inf-2026', 'multiple-choice', 'Kompleksitas waktu algoritma Binary Search pada array terurut berukuran N adalah?', JSON_ARRAY('O(1)', 'O(log N)', 'O(N)', 'O(N log N)'), 'O(log N)', 20, 'Binary Search membagi ruang pencarian menjadi setengah pada setiap iterasi.', 3),
  ('q-inf-4', 'exam-inf-2026', 'true-false', 'API RESTful bersifat stateless, artinya setiap permintaan klien harus membawa seluruh informasi yang dibutuhkan server tanpa bergantung pada sesi memori server.', JSON_ARRAY('Benar', 'Salah'), 'Benar', 20, 'Statelessness adalah prinsip utama arsitektur REST agar skalabilitas server lebih mudah.', 4),
  ('q-inf-5', 'exam-inf-2026', 'multiple-choice', 'Event DOM apa pada browser yang paling akurat mendeteksi ketika pengguna berpindah ke tab lain?', JSON_ARRAY('onmouseover', 'visibilitychange', 'DOMContentLoaded', 'resize'), 'visibilitychange', 20, 'Document visibilitychange dipicu saat tab menjadi tersembunyi (document.hidden === true).', 5),
  ('q-mtk-1', 'exam-mtk-2026', 'multiple-choice', 'Turunan pertama dari f(x) = 3x² + 5x - 7 adalah?', JSON_ARRAY('6x + 5', '3x + 5', '6x - 7', 'x³ + 5'), '6x + 5', 25, 'Menggunakan aturan pangkat: d/dx(3x²) = 6x dan d/dx(5x) = 5.', 1),
  ('q-mtk-2', 'exam-mtk-2026', 'multiple-choice', 'Nilai determinan dari matriks 2x2 [[4, 2], [1, 3]] adalah?', JSON_ARRAY('10', '14', '8', '12'), '10', 25, 'det = (4 × 3) - (2 × 1) = 12 - 2 = 10.', 2),
  ('q-mtk-3', 'exam-mtk-2026', 'true-false', 'Integral tentu dari suatu fungsi kontinu pada interval [a, b] merepresentasikan luas daerah bertanda di bawah kurva.', JSON_ARRAY('Benar', 'Salah'), 'Benar', 25, NULL, 3),
  ('q-mtk-4', 'exam-mtk-2026', 'multiple-choice', 'Jika log₁₀(1000) = x, maka nilai x adalah?', JSON_ARRAY('2', '3', '4', '10'), '3', 25, NULL, 4),
  ('q-sim-1', 'exam-draft-1', 'multiple-choice', 'Bilangan prima terkecil yang lebih besar dari 20 adalah?', JSON_ARRAY('21', '23', '25', '27'), '23', 50, NULL, 1),
  ('q-sim-2', 'exam-draft-1', 'true-false', 'Semua bilangan genap lebih besar dari 2 adalah bilangan komposit.', JSON_ARRAY('Benar', 'Salah'), 'Benar', 50, NULL, 2);

INSERT IGNORE INTO exam_attempts (
  id, exam_id, student_id, status, started_at, submitted_at, elapsed_seconds, score, max_score, percentage, passed
) VALUES
  ('att-seed-1', 'exam-inf-2026', 'usr-siswa-2', 'submitted', '2026-12-04 01:05:00', '2026-12-04 01:21:40', 1000, 100, 100, 100, 1),
  ('att-seed-2', 'exam-inf-2026', 'usr-siswa-3', 'locked', '2026-12-04 01:30:00', NULL, 412, 20, 100, 20, 0);

INSERT IGNORE INTO attempt_answers (attempt_id, question_id, selected_answer, is_flagged) VALUES
  ('att-seed-1', 'q-inf-1', 'HTTPS (TLS/SSL)', 0),
  ('att-seed-1', 'q-inf-2', 'Foreign Key', 0),
  ('att-seed-1', 'q-inf-3', 'O(log N)', 0),
  ('att-seed-1', 'q-inf-4', 'Benar', 0),
  ('att-seed-1', 'q-inf-5', 'visibilitychange', 0),
  ('att-seed-2', 'q-inf-1', 'HTTPS (TLS/SSL)', 0),
  ('att-seed-2', 'q-inf-2', 'Candidate Key', 0),
  ('att-seed-2', 'q-inf-3', NULL, 1);

INSERT IGNORE INTO violations (id, attempt_id, type, detail, created_at) VALUES
  ('viol-seed-1', 'att-seed-2', 'focus_loss', 'Siswa berpindah tab saat mengerjakan soal #2', '2026-12-04 01:32:14'),
  ('viol-seed-2', 'att-seed-2', 'shortcut_blocked', 'Percobaan pintasan Ctrl+C / DevTools diblokir', '2026-12-04 01:34:02'),
  ('viol-seed-3', 'att-seed-2', 'fullscreen_exit', 'Keluar dari mode layar penuh (melebihi batas 3x)', '2026-12-04 01:36:52');

INSERT IGNORE INTO audit_logs (id, actor_id, actor_name, actor_role, action, target, severity, created_at) VALUES
  ('audit-1', 'usr-admin-1', 'Dr. Hendra Wijaya, M.Kom.', 'admin', 'POLICY_UPDATED', 'Aktivasi Mode Ketat Layar Penuh & Blokir Shortcut Global', 'info', '2026-12-04 00:45:00'),
  ('audit-2', 'usr-guru-1', 'Budi Santoso, S.Pd., M.T.', 'guru', 'EXAM_PUBLISHED', 'Ujian Akhir Semester: Informatika & Arsitektur Web (Token: INF2026)', 'info', '2026-12-04 00:55:00'),
  ('audit-3', 'usr-siswa-3', 'Rafi Pratama Putra', 'siswa', 'SESSION_AUTO_LOCKED', 'Ujian Akhir Semester: Informatika (3/3 Pelanggaran Integritas)', 'critical', '2026-12-04 01:36:52');

INSERT IGNORE INTO user_sessions (user_id, status, login_at, last_active_at, device_info) VALUES
  ('usr-siswa-2', 'offline', '2026-12-04 01:02:00', '2026-12-04 01:22:00', 'Chrome Exam Client'),
  ('usr-siswa-3', 'online', '2026-12-04 01:28:00', '2026-12-04 01:36:52', 'Chrome Exam Client');
