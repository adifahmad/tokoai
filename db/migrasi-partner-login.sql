-- Migrasi: login dashboard partner.
-- Aman dijalankan berulang. Jalankan setelah db/migrasi-referral.sql.

-- Partner mengatur email & password sendiri lewat link aktivasi (token di tabel partner).
ALTER TABLE partner ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS password_hash VARCHAR(100);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS aktivasi_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_partner_email ON partner (lower(email));
