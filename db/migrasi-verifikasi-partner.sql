-- Migrasi: verifikasi email partner yang mendaftar sendiri.
-- Aman dijalankan berulang. Jalankan setelah db/migrasi-partner-daftar.sql.
ALTER TABLE partner ADD COLUMN IF NOT EXISTS email_verif_at TIMESTAMPTZ;
-- Partner yang sudah aktif sebelum fitur ini dianggap terverifikasi.
UPDATE partner SET email_verif_at = COALESCE(aktivasi_at, setuju_at, created_at)
 WHERE status = 'aktif' AND email_verif_at IS NULL;
