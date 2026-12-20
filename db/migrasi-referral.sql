-- Migrasi: program partner (kode referral, pembayaran, komisi).
-- Aman dijalankan berulang. Jalankan sekali di setiap database (lokal & Neon).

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
