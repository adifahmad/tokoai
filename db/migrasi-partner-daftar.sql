-- Migrasi: pendaftaran partner mandiri (daftar sendiri, admin menyetujui).
-- Aman dijalankan berulang. Jalankan setelah db/migrasi-partner-login.sql.

-- status: menunggu (baru daftar) | aktif (disetujui) | ditolak
ALTER TABLE partner ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'aktif';
ALTER TABLE partner ADD COLUMN IF NOT EXISTS jaringan VARCHAR(300);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS setuju_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_partner_status ON partner(status);
