-- Migrasi: bayar Premium lewat aplikasi (upload bukti, konfirmasi admin sekali klik).
-- Aman dijalankan berulang. Jalankan setelah db/migrasi-referral.sql.

-- Pengaturan aplikasi berupa gambar, misalnya QRIS TokoAI untuk membayar langganan.
CREATE TABLE IF NOT EXISTS pengaturan_gambar (
  kunci      VARCHAR(40) PRIMARY KEY,
  gambar     BYTEA NOT NULL,
  mime       VARCHAR(20) NOT NULL,
  diubah_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Permintaan aktivasi Premium dari toko, dengan foto bukti bayar.
CREATE TABLE IF NOT EXISTS permintaan_bayar (
  id            SERIAL PRIMARY KEY,
  toko_id       INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  hari          INT NOT NULL,
  jumlah        INT NOT NULL CHECK (jumlah > 0),
  bukti         BYTEA,
  mime          VARCHAR(20),
  status        VARCHAR(12) NOT NULL DEFAULT 'menunggu',  -- menunggu | dikonfirmasi | ditolak | dibatalkan
  alasan        VARCHAR(200),
  pembayaran_id INT REFERENCES pembayaran_langganan(id) ON DELETE SET NULL,
  oleh          VARCHAR(160),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  diproses_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_permintaan_bayar_status ON permintaan_bayar(status, created_at);
-- Satu toko hanya boleh punya satu permintaan yang menunggu.
CREATE UNIQUE INDEX IF NOT EXISTS idx_permintaan_bayar_satu ON permintaan_bayar(toko_id) WHERE status = 'menunggu';
