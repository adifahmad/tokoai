-- Migrasi: sistem paket Gratis/Premium.
-- Aman dijalankan berulang. Jalankan sekali di setiap database (lokal & Neon).

-- Masa aktif Premium per toko. Premium aktif selama premium_sampai > sekarang.
ALTER TABLE toko ADD COLUMN IF NOT EXISTS premium_sampai TIMESTAMPTZ;
-- Asal Premium terakhir: 'coba' (masa coba), 'bayar' (berlangganan), 'demo' (akun demo)
ALTER TABLE toko ADD COLUMN IF NOT EXISTS premium_sumber VARCHAR(10);

-- Pemakaian fitur AI per toko per hari (zona WIB), untuk kuota paket.
CREATE TABLE IF NOT EXISTS ai_pemakaian (
  toko_id  INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  tanggal  DATE NOT NULL,
  jenis    VARCHAR(20) NOT NULL,
  jumlah   INT NOT NULL DEFAULT 0,
  PRIMARY KEY (toko_id, tanggal, jenis)
);

-- Riwayat aktivasi/pencabutan Premium oleh admin.
CREATE TABLE IF NOT EXISTS langganan_log (
  id          SERIAL PRIMARY KEY,
  toko_id     INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  aksi        VARCHAR(20) NOT NULL,
  hari        INT,
  catatan     VARCHAR(200),
  oleh        VARCHAR(160),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_langganan_toko ON langganan_log(toko_id, created_at DESC);

-- Akun demo selalu Premium supaya semua fitur bisa dicoba pengunjung.
UPDATE toko SET premium_sampai = now() + interval '10 years', premium_sumber = 'demo'
 WHERE user_id = (SELECT id FROM users WHERE email = 'demo@tokoai.id');
