# Part Inspection System (SPIS) — GitHub + Netlify + Google

## Isi paket
- `index.html`: aplikasi SPIS asli, dipertahankan.
- `netlify/functions/api.js`: jembatan API Netlify ke Google Apps Script.
- `google-apps-script/Code.gs`: backend Google Sheets + Google Drive.
- Database lama dan 153 PDF dimigrasikan langsung dari ZIP asli di Google Drive; data sensitif tidak dimasukkan ke repository GitHub.
- ZIP asli (49 MB PDF) perlu diunggah ke Google Drive untuk proses impor PDF.

## 1. Siapkan Google backend
1. Login ke akun Google yang akan menjadi pemilik database.
2. Buka https://script.google.com/ lalu buat project baru bernama `SPIS Cloud Backend`.
3. Salin seluruh isi `google-apps-script/Code.gs` ke editor `Code.gs`, lalu Save.
4. Pilih fungsi `setupSpisBackend` dan klik Run. Berikan izin Google Sheets dan Google Drive.
5. Buka Project Settings → Script Properties. Salin nilai `SPIS_API_TOKEN`.
6. Deploy → New deployment → type `Web app`; Execute as: **Me**; Who has access: **Anyone**. Deploy dan salin URL `/exec`.
7. Catat URL Web App dan token. Jangan bagikan token kepada pengguna lain.

## 2. Impor seluruh data dan PDF lama
1. Upload ZIP asli `EXPORT_PART_INSPECTION_SYSTEM_LAN_SYNC_v4_FULLSCREEN_SPIS.zip` ke Google Drive.
2. Dari URL file Drive, salin file ID (bagian setelah `/d/` dan sebelum `/view`).
3. Di `Code.gs`, cari fungsi `runLegacyImport()` lalu ganti `PASTE_DRIVE_ZIP_FILE_ID_HERE` dengan file ID ZIP Anda. Save.
4. Pilih fungsi `runLegacyImport` lalu klik Run dan berikan izin Drive bila diminta.
5. Tunggu sampai eksekusi selesai. Buka Executions / Logs untuk melihat jumlah master dan PDF yang diimpor. ZIP berisi sekitar 49 MB PDF; proses dapat memerlukan waktu dan kuota Apps Script.
6. Pastikan spreadsheet `SPIS Cloud Database` dan folder `SPIS_PDF_STORAGE` muncul di Google Drive.

## 3. Upload proyek ke GitHub
1. Buat repository baru, misalnya `part-inspection-system` (Private disarankan karena aplikasi ini untuk penggunaan internal). Jangan masukkan ZIP sumber atau kredensial ke repository.
2. Upload isi folder proyek ini ke repository (file `index.html`, `netlify.toml`, folder `netlify`, `google-apps-script`, `migration`, dan README).
3. Jangan upload ZIP berisi dokumen PDF ke repository publik. ZIP asli tetap di Drive untuk proses migrasi.

## 4. Deploy Netlify
1. Buka https://app.netlify.com/ → Add new site → Import an existing project → GitHub.
2. Pilih repository `part-inspection-system`.
3. Build command kosong; Publish directory `.`.
4. Site configuration → Environment variables, tambahkan:
   - `GOOGLE_APPS_SCRIPT_URL` = URL Web App Apps Script yang berakhiran `/exec`
   - `SPIS_API_TOKEN` = token dari Apps Script Script Properties
5. Trigger deploy ulang setelah environment variables disimpan.
6. Buka URL Netlify. Status sinkron seharusnya menampilkan `LAN Sinkron` (teks status UI lama belum diganti).

## Catatan keamanan & batasan penting
- Aplikasi sumber menggunakan login user/admin berbasis username/password yang disimpan di state aplikasi. Ini bukan autentikasi Google dan bukan kontrol keamanan server-side yang kuat. Batasi akses situs Netlify ke pengguna internal (Netlify access control/SSO) sebelum dipakai dengan data produksi.
- Semua user aplikasi saat ini dapat mengakses fungsi aplikasi yang sama; role Admin terutama mengatur menu pengelolaan di sisi browser. Penguatan otorisasi Admin server-side perlu tahap pengembangan terpisah.
- Snapshot JSON lama memuat kredensial aplikasi. Ubah password User dan Admin setelah migrasi, dan batasi akses Spreadsheet/Drive kepada pemilik/admin yang ditunjuk.
- Google Apps Script memiliki kuota ukuran, runtime, dan pemanggilan. Jika impor ZIP gagal karena ukuran/runtime, impor PDF secara bertahap atau jalankan beberapa batch; jangan menghapus ZIP sumber sebelum verifikasi.
- Backend ini menyimpan seluruh state aplikasi sebagai satu JSON dalam satu sel Google Sheets. Cocok sebagai jembatan migrasi awal; bila jumlah transaksi/pengguna bertambah besar, pindahkan data transaksi ke tabel terstruktur.
- Fungsi backup harian belum otomatis dijadwalkan. Buat trigger Apps Script harian setelah sistem live, atau minta saya siapkan tahap backup berikutnya.
