-- Skema TokoAI. Semua data bisnis terikat ke toko_id (multi-tenant per pemilik toko).

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  nama          VARCHAR(120) NOT NULL,
  email         VARCHAR(160) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS toko (
  id              SERIAL PRIMARY KEY,
  user_id         INT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  nama            VARCHAR(120) NOT NULL,
  kategori_usaha  VARCHAR(120),
  kota            VARCHAR(80),
  deskripsi       TEXT,
  ambang_stok     INT NOT NULL DEFAULT 5 CHECK (ambang_stok >= 0),
  kurir           VARCHAR(160) DEFAULT 'JNE, J&T, SiCepat',
  estimasi_kirim  VARCHAR(60) DEFAULT '1-2 hari',
  berat_default   INT DEFAULT 500 CHECK (berat_default > 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS metode_pembayaran (
  id          SERIAL PRIMARY KEY,
  toko_id     INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  nama        VARCHAR(120) NOT NULL,
  keterangan  VARCHAR(200),
  aktif       BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS kategori (
  id       SERIAL PRIMARY KEY,
  toko_id  INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  nama     VARCHAR(60) NOT NULL,
  warna    VARCHAR(7) NOT NULL DEFAULT '#C4740F',
  UNIQUE (toko_id, nama)
);

CREATE TABLE IF NOT EXISTS produk (
  id           SERIAL PRIMARY KEY,
  toko_id      INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  kategori_id  INT REFERENCES kategori(id) ON DELETE SET NULL,
  nama         VARCHAR(160) NOT NULL,
  harga        BIGINT NOT NULL CHECK (harga >= 0),
  stok         INT NOT NULL DEFAULT 0 CHECK (stok >= 0),
  deskripsi    TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_produk_toko ON produk(toko_id);

CREATE TABLE IF NOT EXISTS pesanan (
  id              SERIAL PRIMARY KEY,
  toko_id         INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  kode            VARCHAR(20) NOT NULL,
  nama_pelanggan  VARCHAR(120) NOT NULL,
  kontak          VARCHAR(60),
  total           BIGINT NOT NULL CHECK (total >= 0),
  status          VARCHAR(12) NOT NULL DEFAULT 'baru'
                  CHECK (status IN ('baru','diproses','dikirim','selesai','batal')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (toko_id, kode)
);
CREATE INDEX IF NOT EXISTS idx_pesanan_toko_tgl ON pesanan(toko_id, created_at DESC);

-- Nama & harga produk disalin saat transaksi, supaya riwayat tetap utuh walau produk diubah/dihapus.
CREATE TABLE IF NOT EXISTS pesanan_item (
  id           SERIAL PRIMARY KEY,
  pesanan_id   INT NOT NULL REFERENCES pesanan(id) ON DELETE CASCADE,
  produk_id    INT REFERENCES produk(id) ON DELETE SET NULL,
  nama_produk  VARCHAR(160) NOT NULL,
  harga        BIGINT NOT NULL,
  qty          INT NOT NULL CHECK (qty > 0),
  subtotal     BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_item_produk ON pesanan_item(produk_id);

CREATE TABLE IF NOT EXISTS aktivitas (
  id          SERIAL PRIMARY KEY,
  toko_id     INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  ikon        VARCHAR(8) NOT NULL DEFAULT '•',
  teks        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_aktivitas_toko ON aktivitas(toko_id, created_at DESC);

-- Hasil AI disimpan (cache) supaya tidak memanggil LLM setiap halaman dibuka.
CREATE TABLE IF NOT EXISTS ai_insight (
  id          SERIAL PRIMARY KEY,
  toko_id     INT NOT NULL REFERENCES toko(id) ON DELETE CASCADE,
  isi         JSONB NOT NULL,
  model       VARCHAR(80),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS produk_caption (
  id          SERIAL PRIMARY KEY,
  produk_id   INT NOT NULL REFERENCES produk(id) ON DELETE CASCADE,
  isi         TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tabel sesi untuk connect-pg-simple (sesi tetap ada walau server restart).
CREATE TABLE IF NOT EXISTS "session" (
  "sid"    VARCHAR NOT NULL PRIMARY KEY,
  "sess"   JSON NOT NULL,
  "expire" TIMESTAMP(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");

-- ===== Paket Gratis/Premium (sama dengan db/migrasi-paket.sql) =====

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

-- ===== Catatan pesanan (sama dengan db/migrasi-ekstrak.sql) =====
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS catatan TEXT;

-- ===== Pembayaran & pengiriman pesanan (sama dengan db/migrasi-bayar-kirim.sql) =====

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

-- ===== Gambar QRIS (sama dengan db/migrasi-qris.sql) =====
CREATE TABLE IF NOT EXISTS toko_qris (
  toko_id   INT PRIMARY KEY REFERENCES toko(id) ON DELETE CASCADE,
  gambar    BYTEA NOT NULL,
  mime      VARCHAR(20) NOT NULL,
  diubah_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== Reset password (sama dengan db/migrasi-reset-password.sql) =====
CREATE TABLE IF NOT EXISTS reset_password (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  CHAR(64) NOT NULL UNIQUE,
  sumber      VARCHAR(10) NOT NULL DEFAULT 'email',
  kedaluwarsa TIMESTAMPTZ NOT NULL,
  dipakai_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reset_password_user ON reset_password(user_id);

-- ===== Verifikasi email (sama dengan db/migrasi-verifikasi-email.sql) =====
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_terverifikasi_at TIMESTAMPTZ;

-- Token sekali pakai; yang disimpan hanya hash SHA-256-nya.
CREATE TABLE IF NOT EXISTS verifikasi_email (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  CHAR(64) NOT NULL UNIQUE,
  kedaluwarsa TIMESTAMPTZ NOT NULL,
  dipakai_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_verifikasi_email_user ON verifikasi_email(user_id);

-- Akun demo dianggap terverifikasi.
UPDATE users SET email_terverifikasi_at = now() WHERE email = 'demo@tokoai.id' AND email_terverifikasi_at IS NULL;

-- ===== Program partner (sama dengan db/migrasi-referral.sql) =====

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

-- ===== Login partner (sama dengan db/migrasi-partner-login.sql) =====
-- Partner mengatur email & password sendiri lewat link aktivasi (token di tabel partner).
ALTER TABLE partner ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS password_hash VARCHAR(100);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS aktivasi_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_partner_email ON partner (lower(email));

-- ===== Bayar langganan (sama dengan db/migrasi-bayar-langganan.sql) =====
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

-- ===== Pendaftaran partner (sama dengan db/migrasi-partner-daftar.sql) =====
-- status: menunggu (baru daftar) | aktif (disetujui) | ditolak
ALTER TABLE partner ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'aktif';
ALTER TABLE partner ADD COLUMN IF NOT EXISTS jaringan VARCHAR(300);
ALTER TABLE partner ADD COLUMN IF NOT EXISTS setuju_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_partner_status ON partner(status);

-- ===== Verifikasi email partner (sama dengan db/migrasi-verifikasi-partner.sql) =====
ALTER TABLE partner ADD COLUMN IF NOT EXISTS email_verif_at TIMESTAMPTZ;
-- Partner yang sudah aktif sebelum fitur ini dianggap terverifikasi.
UPDATE partner SET email_verif_at = COALESCE(aktivasi_at, setuju_at, created_at)
 WHERE status = 'aktif' AND email_verif_at IS NULL;
