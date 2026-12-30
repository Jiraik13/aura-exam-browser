# Panduan Deploy Aura Exam Browser ke Hostinger Node.js / VPS

Arsitektur aplikasi ini adalah **satu proses Express.js persisten + MySQL + folder upload lokal (`uploads/`)** yang menyajikan bundle frontend produksi dari `dist/` pada mode `NODE_ENV=production`. Arsitektur ini cocok untuk **Hostinger Node.js (hPanel)** atau **VPS Node.js (PM2)**, bukan untuk static hosting murni.

## 0. Prasyarat di Hostinger
1. Paket hosting Anda mendukung **Node.js** (di hPanel tersedia menu **Advanced → Node.js**). Shared hosting yang hanya mendukung PHP tidak dapat menjalankan backend Express ini.
2. Domain/subdomain (contoh `e-ujian.mtsn2padangpariaman.sch.id`) sudah ditambahkan di hPanel (**Domains**) dan DNS `A` record-nya mengarah ke IP server Hostinger.
3. **SSL/HTTPS aktif** di hPanel (SSL gratis Let's Encrypt terbit). Wajib karena cookie sesi HTTPS memakai `Secure` dan proctoring kamera browser (`getUserMedia`) hanya berjalan di `https://`.
4. Pastikan sumber daya server memadai untuk jumlah peserta serentak (pool koneksi MySQL default 40; sesuaikan `MYSQL_POOL_LIMIT` bila paket membatasi koneksi bersamaan).

## 1. Buat Database dan User MySQL di hPanel
Di hPanel → **Databases → MySQL Databases**:
1. Buat database baru, catat nama lengkapnya (biasanya berprefix, mis. `u123456_aura`).
2. Buat user MySQL baru dengan kata sandi kuat, lalu berikan akses penuh (All Privileges) user tersebut **ke database itu saja**.
3. Simpan 5 nilai berikut untuk diisi sebagai Environment Variables:
   - `MYSQL_HOST` (lihat di hPanel, sering berupa `localhost` atau `127.0.0.1` / hostname remote)
   - `MYSQL_PORT` (`3306`)
   - `MYSQL_USER`
   - `MYSQL_PASSWORD`
   - `MYSQL_DATABASE` (nama lengkap berprefix, mis. `u123456_aura`)

> Catatan: `database/schema.sql` sekarang berisi DDL murni (`CREATE TABLE IF NOT EXISTS ...` + `INSERT IGNORE` konfigurasi global) tanpa `CREATE DATABASE` atau `USE`. Saat server start, `initializeDatabase()` menjalankan DDL tersebut langsung di dalam `MYSQL_DATABASE`. Anda juga bisa menjalankannya manual lewat phpMyAdmin dengan **memilih database itu dulu** lalu tab **SQL** / **Import**.

## 2. Upload Kode dan Build Frontend
Deploy kode dari branch yang sudah memuat perbaikan terbaru (mis. merge `TeacherAIAssistantPanel` ke `main` bila memakai integrasi Git).

Jalankan di terminal/SSH server (di folder root proyek):

```bash
npm install
npm run build
```

Pastikan file `dist/index.html` dan folder `dist/assets/` terbentuk. Folder `uploads/questions` dan `uploads/avatars` harus bisa ditulis oleh user proses Node.js (otomatis dibuat oleh server saat start).

## 3. Environment Variables di Panel Hosting
Isi di pengaturan Environment Variables aplikasi Node.js di hPanel (variabel di hPanel diprioritaskan karena `dotenv` tidak menimpa variabel environment yang sudah ada):

| Variabel | Nilai | Keterangan |
|---|---|---|
| `NODE_ENV` | `production` | **Wajib.** Tanpa ini Express menjalankan Vite dev server. |
| `APP_URL` | `https://e-ujian.mtsn2padangpariaman.sch.id` | URL publik lengkap dengan `https://` |
| `AUTH_SECRET` | *(64 karakter hex acak baru)* | Wajib di produksi (server menolak start tanpa ini). Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `MYSQL_HOST` | *(dari hPanel)* | |
| `MYSQL_PORT` | `3306` | |
| `MYSQL_USER` | *(user DB dari hPanel)* | Jangan gunakan `root` tanpa password |
| `MYSQL_PASSWORD` | *(password DB dari hPanel)* | |
| `MYSQL_DATABASE` | *(nama DB dari hPanel)* | Mis. `u123456_aura` |
| `MYSQL_POOL_LIMIT` | `20` *(opsional)* | Atur lebih rendah bila paket MySQL membatasi koneksi bersamaan |
| `GEMINI_API_KEY` | *(API key asli dari Google AI Studio)* | Sisi server saja — jangan pernah diberi prefix `VITE_` |
| `AI_PROVIDER` | `gemini` | |
| `AI_MODEL` | `gemini-3.6-flash` | `gemini-2.0-flash` sudah dimatikan Google per 1 Juni 2026 |
| `AI_MAX_QUESTIONS` | `10` | |
| `AI_TIMEOUT_MS` | `30000` | |
| `AI_RATE_LIMIT_PER_MIN` | `10` | |

`PORT` otomatis diberikan Hostinger/Passenger (`process.env.PORT` diprioritaskan oleh server).

## 4. Konfigurasi Aplikasi Node.js dan Menjalankan Server
- **Node.js version**: pilih LTS yang tersedia dan stabil (contoh 20.x atau 22.x).
- **Application root**: folder tempat proyek di-upload (berisi `package.json`, `server/`, `database/`, `dist/`).
- **Startup command / script**: gunakan `npm start` (script `start` menjalankan `tsx server/index.ts`, yang otomatis menyajikan `dist/` ketika `NODE_ENV=production`). Bila hPanel versi Anda meminta *Application startup file* kustom, gunakan opsi perintah startup kustom `npx tsx server/index.ts` yang tersedia di pengaturan aplikasi Node.js hPanel.

Untuk **VPS** (Ubuntu/Debian), jalankan dengan PM2 agar proses tetap hidup dan restart otomatis:

```bash
npm install -g pm2
NODE_ENV=production pm2 start npm --name aura-exam -- start
pm2 save
pm2 startup
```

## 5. Membuat Admin Pertama di Database Produksi (Wajib untuk DB Kosong)
Pada database baru, tabel `users` masih kosong dan server tidak lagi menyuntik akun contoh otomatis. Buat admin pertama lewat SSH/terminal server di folder root proyek:

```bash
# Cara termudah & aman: buat sandi sementara acak otomatis (dicetak sekali ke terminal)
npm run create:admin -- --username admin.sekolah --email admin@sekolah.sch.id

# Atau interaktif (bisa mengetik sandi sendiri tanpa terlihat di layar)
npm run create:admin
```

Script ini:
- Menghubungkan ke MySQL memakai `MYSQL_*` dari environment panel atau `.env` lokal di server (env panel diutamakan).
- Tidak membuat database dan tidak mengubah skema — hanya memasukkan 1 baris ke `users`.
- Menyimpan kata sandi sebagai **hash bcrypt** (`bcryptjs`, 10 rounds).
- Menolak username/email duplikat dan kata sandi umum yang lemah (minimal 8 karakter).
- Mengatur `must_change_password = 1` secara default, sehingga pada login pertama admin **wajib membuat kata sandi baru pribadi** lewat halaman ganti kata sandi wajib.

## 6. Verifikasi Setelah Deploy
1. Cek endpoint kesehatan server:
   ```bash
   curl -i https://e-ujian.mtsn2padangpariaman.sch.id/api/health
   ```
   Harus merespons HTTP 200 dengan isi `"connected":true` dan nama database produksi. Jika `"connected":false`, baca field `error`:
   - `Access denied` → periksa `MYSQL_USER`/`MYSQL_PASSWORD`/`MYSQL_HOST`.
   - Database belum ada / akses `CREATE DATABASE` ditolak → buat database dulu di hPanel dan pastikan `MYSQL_DATABASE` sesuai persis.
2. Buka domain `https://e-ujian...` di browser → login sebagai admin pertama → ganti kata sandi melalui layar wajib.
3. Uji unggah 1 gambar soal (memastikan folder `uploads/questions` writable dan gambar dapat dibuka lewat `/uploads/questions/...`).
4. Uji AI Assistant sebagai admin/guru (memastikan `GEMINI_API_KEY` valid dan kuota model `AI_MODEL` tersedia di Google AI Studio).

## 7. Pengujian Mode Produksi Secara Lokal di Windows (Sebelum Upload)
Jangan mengaktifkan `NODE_ENV=production` di `.env` lokal untuk `npm run dev`. Gunakan PowerShell di sesi terpisah dan port berbeda:

```powershell
npm run build
$env:NODE_ENV="production"
$env:PORT="4001"
npm start
```

Setelah selesai menguji, tekan `Ctrl+C` lalu tutup terminal tersebut supaya variabel sesi `$env:NODE_ENV` tidak terbawa ke sesi pengembangan berikutnya.
