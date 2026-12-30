import type { GlobalSecurityConfig } from './types';

export const LOCK_MESSAGES = {
  FOCUS_LOST: 'Pelanggaran: Fokus tab atau jendela ujian berpindah. Kejadian tercatat otomatis.',
  FULLSCREEN_EXIT: 'Peringatan: Mode layar penuh ditutup. Kembalikan ke layar penuh untuk melanjutkan.',
  SHORTCUT_BLOCKED: 'Akses Ditolak: Pintasan keyboard sistem (Copy/Paste/DevTools) diblokir.',
  CONTEXT_MENU: 'Akses Ditolak: Klik kanan dinonaktifkan selama sesi ujian berlangsung.',
  CAMERA_OFF: 'Kamera pengawas mati atau akses kamera dicabut. Halaman ujian dikunci otomatis.',
  CAMERA_COVERED: 'Kamera terdeteksi tertutup atau gelap. Halaman ujian dikunci otomatis.',
  SESSION_LOCKED: 'Sesi Dikunci: Pelanggaran integritas atau kamera pengawas tidak aktif/tertutup. Hanya Admin yang dapat mereset ujian (jawaban Anda tetap tersimpan).',
};

export const AVAILABLE_CLASSES: string[] = [
  'X IPA 1',
  'X IPA 2',
  'XI IPA 1',
  'XI IPA 2',
  'XII IPA 1',
  'XII IPA 2',
  'XII IPA 3',
  'XII IPS 1',
  'XII IPS 2',
];

export const INITIAL_GLOBAL_CONFIG: GlobalSecurityConfig = {
  enforceFullscreenDefault: true,
  defaultMaxViolations: 3,
  strictContextMenuBlock: true,
  maintenanceMode: false,
  maxConcurrentExamSessions: 500,
  apiWriteRateLimitPer10s: 120,
  loginRateLimitPerMin: 30,
  disableCameraSnapshotUpload: false,
  progressSaveIntervalSeconds: 25,
  shedNonEssentialReads: false,
  managedClasses: [...AVAILABLE_CLASSES],
};
