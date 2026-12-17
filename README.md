# Aura Exam Browser

Aura Exam Browser adalah aplikasi berbasis web untuk mendukung pelaksanaan ujian berbasis komputer.

## Teknologi

- React
- Vite
- TypeScript
- Node.js
- Express.js
- MySQL

## Menjalankan Proyek Secara Lokal

### 1. Persiapan

Pastikan sudah terinstal:

- Node.js 20 LTS
- MySQL / XAMPP
- Git

### 2. Instalasi Dependencies

```bash
npm install
```

### 3. Konfigurasi Environment

Salin `.env.example` menjadi `.env`, kemudian sesuaikan konfigurasi database dan variabel lingkungan lainnya.

Jangan mengunggah file `.env` yang berisi password atau secret ke GitHub.

### 4. Menjalankan Aplikasi

Jalankan perintah sesuai script yang tersedia di `package.json`.

## Database

Buat database MySQL bernama `aura_exam_browser`, kemudian siapkan struktur tabel sesuai file SQL proyek.

## Keamanan

- Gunakan password yang kuat.
- Jangan menyimpan secret di repository publik.
- Gunakan HTTPS saat deployment.
- Pastikan autentikasi dan otorisasi API berjalan dengan benar.

## Status

Dalam tahap pengembangan.
