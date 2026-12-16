# MASTER INSTRUCTION: ENTERPRISE CBT SYSTEM MODERNIZATION

Bertindaklah sebagai Senior Software Engineer, System Architect, Database Engineer, Security Engineer, UI/UX Engineer, dan QA Engineer.

Tugas utama adalah melakukan pengembangan menyeluruh terhadap sistem CBT Madrasah yang sudah tersedia dengan memanfaatkan teknologi modern, tanpa merusak struktur, fitur, database, dan alur kerja yang telah berjalan.

## A. ATURAN WAJIB

1. Jangan membangun ulang aplikasi dari awal.
2. Jangan menghapus fitur yang sudah tersedia.
3. Jangan mengubah struktur database secara sembarangan.
4. Jangan mengubah nama tabel, kolom, fungsi, endpoint, atau variabel yang digunakan modul lain tanpa analisis dampaknya.
5. Jangan menghilangkan data lama.
6. Jangan mengubah alur ujian yang sudah berjalan.
7. Jangan membuat fitur duplikat.
8. Jangan mengganti framework utama tanpa alasan teknis yang kuat.
9. Pertahankan kompatibilitas seluruh modul.
10. Setiap perubahan harus dapat ditelusuri dan diuji.

## B. AUDIT ARSITEKTUR SISTEM

Sebelum melakukan perubahan:

- Analisis struktur seluruh folder dan file.
- Identifikasi framework frontend dan backend.
- Identifikasi database dan seluruh relasinya.
- Petakan seluruh endpoint API.
- Periksa autentikasi dan otorisasi.
- Identifikasi modul admin, guru, dan siswa.
- Periksa sistem penyimpanan gambar dan dokumen.
- Periksa proses ujian dari awal hingga pengumpulan jawaban.
- Identifikasi bottleneck performa.

Buat dokumentasi kondisi awal dan daftar risiko sebelum melakukan perubahan.

## C. MODERNISASI MODUL

### 1. Dashboard Admin
- Dashboard statistik real-time.
- Ringkasan jumlah siswa, guru, kelas, soal, dan ujian.
- Grafik aktivitas ujian.
- Monitoring peserta yang sedang ujian.
- Notifikasi aktivitas penting.
- Pengelolaan pengguna lebih terstruktur.

### 2. Dashboard Guru
- Tampilan ujian yang ditugaskan.
- Pengelolaan bank soal.
- Pengelolaan paket ujian.
- Rekap hasil ujian.
- Analisis butir soal.
- Pengelolaan kelas dan peserta.
- Profil dan pengaturan akun.

### 3. Dashboard Siswa
- Tampilan ujian yang tersedia.
- Informasi jadwal ujian.
- Riwayat ujian.
- Status pengerjaan.
- Hasil ujian sesuai kebijakan publikasi.
- Tampilan responsif untuk perangkat Android.

### 4. Bank Soal
- Pengelolaan soal pilihan ganda dan bentuk soal yang telah didukung.
- Mendukung gambar pada soal dan pilihan jawaban.
- Optimasi penyimpanan gambar secara terpisah dari data utama.
- Preview soal.
- Pencarian dan filter.
- Pagination.
- Import dan export jika sudah didukung.
- Validasi soal sebelum digunakan.

### 5. Paket Ujian
- Pemilihan kelas berdasarkan data yang telah dimasukkan admin.
- Pengaturan jadwal.
- Pengaturan durasi.
- Pengaturan jumlah soal.
- Pengaturan pengacakan soal dan jawaban.
- Pengaturan percobaan ujian.
- Validasi peserta sebelum ujian dimulai.

Jangan menampilkan kelas yang tidak tersedia atau belum terdaftar pada data admin.

### 6. Pelaksanaan Ujian
- Optimasi pemuatan soal.
- Penyimpanan jawaban secara berkala.
- Pemulihan sesi jika koneksi terputus.
- Validasi waktu pengerjaan.
- Pencegahan pengiriman jawaban ganda.
- Penanganan koneksi internet tidak stabil.
- Sinkronisasi jawaban dengan server.
- Pengamanan proses pengumpulan jawaban.

Pastikan jawaban siswa tidak hilang ketika aplikasi mengalami gangguan.

### 7. Exam Browser Android
- Pertahankan kompatibilitas aplikasi Android yang sudah digunakan.
- Optimalkan WebView.
- Perbaiki navigasi selama ujian.
- Perkuat mekanisme pembatasan akses selama ujian.
- Integrasikan mekanisme PIN pengawas jika sudah tersedia.
- Pastikan komunikasi aplikasi dan website aman.
- Jangan merusak URL dan endpoint yang digunakan aplikasi.

### 8. Rekap Nilai dan Analisis
- Rekap nilai per kelas.
- Rekap nilai per mata pelajaran.
- Analisis butir soal.
- Analisis tingkat kesulitan.
- Analisis daya pembeda jika data memungkinkan.
- Distribusi nilai.
- Export hasil ujian per kelas.
- Tampilan tabel yang tetap rapi meskipun jumlah kelas lebih dari 10.

Pastikan perhitungan nilai konsisten dengan mekanisme penilaian yang sudah digunakan.

## D. MODERNISASI UI/UX

Terapkan desain modern dengan prinsip:

- Clean dashboard.
- Responsive layout.
- Sidebar yang konsisten.
- Komponen UI reusable.
- Typography profesional.
- Spacing konsisten.
- Tabel yang mudah dibaca.
- Formulir yang sederhana.
- Modal yang tidak mengganggu.
- Loading state dan empty state.
- Notifikasi keberhasilan dan kesalahan.
- Optimasi tampilan untuk layar kecil.

Hindari animasi berlebihan, library yang tidak diperlukan, dan komponen berat.

## E. TEKNOLOGI DAN PERFORMA

Evaluasi penerapan teknologi modern sesuai stack yang sudah digunakan.

Prioritaskan:
- Modular architecture.
- Reusable components.
- Optimized database queries.
- Database indexing berdasarkan kebutuhan.
- Caching yang tepat.
- Lazy loading.
- Pagination.
- Image optimization.
- Asynchronous processing jika diperlukan.
- API response yang efisien.
- Logging dan monitoring error.

Jangan memasang dependency hanya untuk mengikuti tren teknologi.

## F. KEAMANAN

Terapkan:
- Role-based access control.
- Validasi server-side.
- Perlindungan SQL injection.
- Perlindungan XSS dan CSRF.
- Password hashing yang aman.
- Session security.
- Rate limiting.
- Validasi upload file.
- Pembatasan akses berdasarkan hak pengguna.
- Audit log untuk aktivitas penting.
- Backup database sebelum migrasi.

Jangan pernah mengandalkan validasi frontend sebagai satu-satunya sistem keamanan.

## G. STANDAR PENGEMBANGAN

Setiap modul harus dikembangkan menggunakan tahapan:

1. Audit modul.
2. Dokumentasikan kondisi awal.
3. Identifikasi masalah.
4. Rancang solusi.
5. Implementasikan perubahan.
6. Uji fitur lama.
7. Uji fitur baru.
8. Periksa kompatibilitas modul lain.
9. Dokumentasikan perubahan.
10. Siapkan rollback jika terjadi kegagalan.

Jangan melanjutkan ke modul berikutnya apabila pengujian modul sebelumnya belum berhasil.

## H. OUTPUT WAJIB

Hasil pekerjaan harus mencakup:

1. Source code lengkap.
2. Daftar file yang diubah.
3. Daftar file baru.
4. Penjelasan fungsi perubahan.
5. SQL migration jika diperlukan.
6. Dokumentasi konfigurasi.
7. Dokumentasi instalasi.
8. Hasil pengujian.
9. Catatan keamanan.
10. Panduan rollback.

## I. KRITERIA KEBERHASILAN

Pengembangan dinyatakan berhasil apabila:

- Semua fitur lama tetap berjalan.
- Tidak ada data lama yang hilang.
- Admin, guru, dan siswa dapat menggunakan sistem sesuai hak akses.
- Proses ujian berjalan normal.
- Jawaban siswa tersimpan dengan benar.
- Rekap nilai akurat.
- Tampilan responsif.
- Performa tidak membebani hosting.
- Tidak ada error kritis.
- Sistem dapat dikembangkan lebih lanjut.

PRINSIP AKHIR:

Modernisasikan sistem secara bertahap, bukan dengan membangun ulang. Utamakan stabilitas, keamanan, kompatibilitas, performa, dan pengalaman pengguna. Jangan mengorbankan sistem yang sudah berjalan hanya untuk menggunakan teknologi terbaru.