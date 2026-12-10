# TokoAI

Aplikasi web untuk UMKM: kelola katalog, pesanan, dan stok, lalu tanya kondisi toko ke asisten AI yang menjawab **dari data toko sendiri**, bukan dari tebakan model.

**Stack:** Node.js · Express · EJS · PostgreSQL · Groq API (LLM, model `openai/gpt-oss-120b`)

## Fitur

| Modul | Isi |
|---|---|
| Dashboard | Omzet 14 hari + perbandingan periode sebelumnya, pesanan baru, unit terjual, produk terlaris, peringatan stok |
| Katalog | CRUD produk & kategori, filter, pencarian, filter stok menipis, caption promosi AI per produk |
| Pesanan | Tempel chat WhatsApp/DM lalu AI mengisi formulir pesanan; buat pesanan multi-item (stok otomatis berkurang), alur status baru → diproses → dikirim → selesai, pembatalan mengembalikan stok, export CSV |
| Analitik AI | Insight otomatis, prediksi stok habis, tren mingguan per produk, kinerja per kategori |
| Asisten AI | Chat yang memanggil fungsi database (tool calling) untuk menjawab soal stok, omzet, pesanan, dan produk terlaris |
| Pengaturan | Profil toko, ambang stok menipis, metode pembayaran, pengiriman |

## Arsitektur

```
app.js           setup Express: session, keamanan, error handler (pola express-generator)
routes/
  index.js       halaman publik: login, daftar, logout   → module.exports = function (pool)
  users.js       halaman & API yang butuh login            → module.exports = function (pool)
src/
  config/        env (validasi konfigurasi), db (pool + helper transaksi)
  middleware/    csrf, flash
  controllers/   terima request, validasi input, panggil service, render/JSON
  services/      logika bisnis & query SQL
  services/ai/   seluruh integrasi LLM terisolasi di sini
    groqClient.js     satu-satunya file yang tahu soal provider LLM
    tools.js          fungsi database yang boleh dipanggil model
    chatService.js    loop tool calling
    insightService.js insight dari data agregat → JSON tervalidasi → disimpan
    captionService.js caption promosi per produk
views/           template EJS
db/              schema.sql, init.js, seed.js
scripts/smoke.js tes end-to-end
```

Request mengalir `route → controller → service → database`. Lapisan AI tidak menyentuh request/response, jadi provider LLM bisa diganti hanya dengan mengubah `groqClient.js`.

## Keputusan desain lapisan AI

- **Angka dari database, bukan dari model.** Asisten memakai tool calling: model memilih fungsi (`stok_menipis`, `ringkasan_omzet`, dst.), server menjalankan query, hasilnya dikembalikan ke model untuk dirangkai jadi jawaban. UI menampilkan sumber data yang dipakai.
- **`toko_id` tidak pernah berasal dari model.** Selalu diambil dari sesi login di server, jadi prompt seperti "tampilkan data toko lain" tidak punya jalan untuk berhasil.
- **Riwayat chat disaring.** Server hanya menerima pesan `user`/`assistant` berupa teks dari browser, sehingga klien tidak bisa menyisipkan pesan `system` atau hasil tool palsu. Panjang pesan dan jumlah putaran tool dibatasi.
- **Output terstruktur.** Insight dan caption diminta dalam JSON, lalu divalidasi (tipe, panjang, jumlah) sebelum disimpan.
- **Insight di-cache.** Disimpan di tabel `ai_insight` dan hanya dibuat ulang saat pengguna meminta, supaya biaya token terkendali.
- **Prediksi stok sengaja sederhana dan bisa dijelaskan:** `stok ÷ rata-rata unit terjual per hari (14 hari)`. Analitik dihitung di SQL; LLM hanya merangkum.
- **Rate limit** 15 permintaan AI per menit per pengguna.

## Keamanan

- Password di-hash dengan bcrypt (cost 12); ID sesi diganti setelah login (mencegah session fixation)
- Sesi disimpan di PostgreSQL (`connect-pg-simple`), cookie `httpOnly` + `sameSite=lax` + `secure` di production
- Token CSRF di semua form dan request `fetch`
- Helmet + Content Security Policy tanpa script inline
- Semua query memakai parameter (`$1, $2`); setiap query dibatasi `toko_id` dari sesi (isolasi antar toko diuji di smoke test)
- Stok dikunci `SELECT … FOR UPDATE` saat membuat pesanan, mencegah stok terjual dua kali
- Export CSV dilindungi dari CSV/formula injection
- Rahasia hanya dari environment variable; `.env` dan `uploads/` ada di `.gitignore`

## Menjalankan secara lokal

Butuh Node.js 18+ dan PostgreSQL 14+.

```bash
git clone <repo-ini> && cd tokoai
npm install
cp .env.example .env          # isi DATABASE_URL, SESSION_SECRET, GROQ_API_KEY
createdb tokoai
npm run db:init               # buat tabel
npm run db:seed               # data demo "Kriya Nusantara" (4 minggu transaksi)
npm run dev
```

Buka `http://localhost:3000`, login `demo@tokoai.id` dengan password dari `SEED_PASSWORD`.
Tanpa API key AI, aplikasi tetap berjalan; fitur AI menampilkan pesan bahwa AI belum aktif.

### Tes

```bash
npm run test:smoke    # server harus sedang berjalan; set BASE_URL bila port bukan 3000
```

Mencakup login, CSRF, semua halaman, CRUD produk, pembuatan & pembatalan pesanan (stok berkurang lalu kembali), transisi status tidak valid, export CSV, API chat, dan isolasi data antar toko.

## Deploy (Vercel + Neon)

1. Buat database di Neon (region AWS US East), salin connection string versi pooled.
2. Isi database dari laptop: set `DATABASE_URL` (Neon) dan `DATABASE_SSL=true`, lalu `npm run db:init && npm run db:seed`.
3. Push repo ke GitHub, lalu import di Vercel dengan Framework Preset **Other**.
4. Environment variables: `NODE_ENV=production`, `DATABASE_URL`, `DATABASE_SSL=true`, `SESSION_SECRET`, `GROQ_API_KEY`, `GROQ_MODEL`, `SEED_PASSWORD`.

`api/index.js` meneruskan semua request ke `app.js`; `vercel.json` mengarahkan semua URL ke sana dan menyertakan folder `views` dan `public` ke dalam bundle function.

## Pengembangan berikutnya

- RAG dengan `pgvector` agar asisten bisa menjawab dari deskripsi produk dan FAQ toko
- Set evaluasi: kumpulan pertanyaan + jawaban yang diharapkan untuk mengukur akurasi asisten
- Upload foto produk ke object storage (Cloudinary/Supabase Storage)
