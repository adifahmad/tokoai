-- Migrasi gabungan: program partner, login & pendaftaran partner, bayar Premium lewat aplikasi.
-- Aman dijalankan berulang (semua pakai IF NOT EXISTS). Jalankan sekali di Neon dan pgAdmin.

-- ===== migrasi-referral.sql =====

-- Partner yang mempromosikan TokoAI. Skema komisi disimpan per partner,
-- supaya perubahan skema nanti tidak mengubah hak partner lama.
CREATE TABLE IF NOT EXISTS partner (
  id             SERIAL PRIMARY KEY,
  kode           VARCHAR(20) NOT NULL UNIQUE,
  nama           VARCHAR(120) NOT NULL,
  no_wa          VARCHAR(30),
  skema          VARCHAR(20) NOT NULL DEFAULT 'perintis',
  bonus_awal     INT NOT NULL DEFAULT 15000,
  persen_komisi  INT NOT NULL DEFAULT 30,
  token          CHAR(32) NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  aktif          BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Toko mana dibawa partner mana (diisi saat daftar lewat link/kode referral).
ALTER TABLE toko ADD COLUMN IF NOT EXISTS partner_id INT REFERENCES partner(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_toko_partner ON toko(partner_id);

-- Setiap pembayaran langganan yang diterima. Bonus dan komisi dihitung saat
-- pembayaran dicatat dan disimpan apa adanya, supaya rekap bisa diaudit.
CREATE TABLE IF NOT EXISTS pembayaran_langganan (
  id          SERIAL PRIMARY KEY,
  toko_id     INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  jumlah      INT NOT NULL CHECK (jumlah > 0),
  hari        INT NOT NULL,
  partner_id  INT REFERENCES partner(id) ON DELETE SET NULL,
  bonus       INT NOT NULL DEFAULT 0,
  komisi      INT NOT NULL DEFAULT 0,
  catatan     VARCHAR(200),
  oleh        VARCHAR(160),
  dibayar_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bayar_partner ON pembayaran_langganan(partner_id, dibayar_at);
CREATE INDEX IF NOT EXISTS idx_bayar_toko ON pembayaran_langganan(toko_id, dibayar_at);

-- Komisi yang sudah ditransfer ke partner, per bulan (format YYYY-MM, zona WIB).
CREATE TABLE IF NOT EXISTS pencairan_komisi (
  partner_id  INT NOT NULL REFERENCES partner(id) ON DELETE CASCADE,
  periode     CHAR(7) NOT NULL,
  jumlah      INT NOT NULL,
  oleh        VARCHAR(160),
  dibayar_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id, periode)
);

-- ===== migrasi-partner-login.sql =====

-- Partner mengatur email & password sendiri lewat link aktivasi (token di tabel partner).
ALTER TABLE partner ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS password_hash VARCHAR(100);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS aktivasi_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_partner_email ON partner (lower(email));

-- ===== migrasi-bayar-langganan.sql =====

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

-- ===== migrasi-partner-daftar.sql =====

-- status: menunggu (baru daftar) | aktif (disetujui) | ditolak
ALTER TABLE partner ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'aktif';
ALTER TABLE partner ADD COLUMN IF NOT EXISTS jaringan VARCHAR(300);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS setuju_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_partner_status ON partner(status);
