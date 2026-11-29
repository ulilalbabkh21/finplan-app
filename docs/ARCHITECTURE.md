# FinPlan V6

Cabang `dev` berjalan pada Cloudflare Pages Preview. Pages menyajikan HTML, CSS, dan modul JavaScript dari `public/`. Pages Functions di `functions/api/` mengakses D1 melalui binding `DB`. Sesi dari form login menentukan pemilik setiap data keuangan.

Halaman aktif dimuat dari `public/assets/js/app.js`. Registrasi Dev memerlukan `ALLOW_DEV_REGISTRATION=true`. Pemulihan password menggunakan `RESEND_API_KEY` (secret) dan `RESET_EMAIL_FROM` (alamat pengirim terverifikasi). Setelah mengubah variabel Preview, deploy ulang cabang Dev agar Functions memuat konfigurasi baru.

Terapkan migrasi SQL secara berurutan ketika membuat database baru. Jalankan `node --test tests/finplan.test.mjs` dengan Node 24 untuk memeriksa sintaks modul browser dan pencatatan bagian kartu kredit serta piutang peserta.
