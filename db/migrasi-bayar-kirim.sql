-- Pembayaran & pengiriman yang terhubung ke pesanan.
-- Aman dijalankan berulang kali.

-- Nomor WhatsApp toko (untuk tombol konfirmasi di nota) dan ongkir default.
ALTER TABLE toko ADD COLUMN IF NOT EXISTS no_wa VARCHAR(20);
ALTER TABLE toko ADD COLUMN IF NOT EXISTS ongkir_default BIGINT NOT NULL DEFAULT 0;

-- Detail metode bayar: nomor rekening / nama pemilik / link QRIS.
ALTER TABLE metode_pembayaran ADD COLUMN IF NOT EXISTS detail VARCHAR(300);

-- Data pembayaran & pengiriman per pesanan.
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS ongkir BIGINT NOT NULL DEFAULT 0;
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS metode_bayar VARCHAR(120);
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS status_bayar VARCHAR(10) NOT NULL DEFAULT 'belum';
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS dibayar_at TIMESTAMPTZ;
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS kurir VARCHAR(60);
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS resi VARCHAR(60);
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS token VARCHAR(32);

DO $$ BEGIN
  ALTER TABLE pesanan ADD CONSTRAINT pesanan_status_bayar_cek CHECK (status_bayar IN ('belum', 'lunas'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE pesanan ADD CONSTRAINT pesanan_ongkir_cek CHECK (ongkir >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Token acak untuk link nota publik (pesanan lama ikut dibuatkan).
UPDATE pesanan SET token = replace(gen_random_uuid()::text, '-', '') WHERE token IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pesanan_token ON pesanan(token);
ALTER TABLE pesanan ALTER COLUMN token SET DEFAULT replace(gen_random_uuid()::text, '-', '');

-- Pesanan lama yang sudah dikirim/selesai dianggap lunas (hanya pesanan sebelum fitur ini ada).
UPDATE pesanan SET status_bayar = 'lunas', dibayar_at = created_at
 WHERE status IN ('dikirim', 'selesai') AND status_bayar = 'belum' AND dibayar_at IS NULL
   AND created_at < '2026-12-12';
