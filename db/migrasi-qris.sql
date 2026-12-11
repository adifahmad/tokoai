-- Gambar QRIS toko (satu per toko), disimpan di tabel terpisah supaya
-- query data toko biasa tidak ikut memuat gambarnya. Aman dijalankan berulang kali.
CREATE TABLE IF NOT EXISTS toko_qris (
  toko_id   INT PRIMARY KEY REFERENCES toko(id) ON DELETE CASCADE,
  gambar    BYTEA NOT NULL,
  mime      VARCHAR(20) NOT NULL,
  diubah_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
