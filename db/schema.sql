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
