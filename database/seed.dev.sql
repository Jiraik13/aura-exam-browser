-- ============================================================================
-- OPSIONAL (MANUAL SAJA) — Data contoh untuk pengembangan lokal
-- JANGAN dijalankan otomatis dan JANGAN dijalankan pada database produksi.
-- Catatan: hash kata sandi di bawah masih berupa teks contoh ("password123") dan
-- TIDAK dapat dipakai login karena verifikasi plaintext sudah dinonaktifkan.
-- Untuk memakai akun contoh di lokal, reset kata sandinya melalui admin atau ganti
-- password_hash dengan hash bcrypt yang valid.
-- ============================================================================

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
