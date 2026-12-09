const { query } = require('../config/db');

async function getToko(tokoId) {
  const { rows } = await query('SELECT * FROM toko WHERE id = $1', [tokoId]);
  return rows[0];
}

async function updateProfil(tokoId, { nama, kategori_usaha, kota, deskripsi, ambang_stok }) {
  await query(
    `UPDATE toko SET nama=$2, kategori_usaha=$3, kota=$4, deskripsi=$5, ambang_stok=$6 WHERE id=$1`,
    [tokoId, nama, kategori_usaha, kota, deskripsi, ambang_stok]
  );
}

async function updatePengiriman(tokoId, { kurir, estimasi_kirim, berat_default }) {
  await query(`UPDATE toko SET kurir=$2, estimasi_kirim=$3, berat_default=$4 WHERE id=$1`, [
    tokoId, kurir, estimasi_kirim, berat_default,
  ]);
}

async function listPembayaran(tokoId) {
  const { rows } = await query('SELECT * FROM metode_pembayaran WHERE toko_id=$1 ORDER BY id', [tokoId]);
  return rows;
}

// aktifIds: daftar id metode yang dicentang. Metode milik toko lain otomatis diabaikan oleh WHERE toko_id.
async function updatePembayaran(tokoId, aktifIds) {
  await query(
    'UPDATE metode_pembayaran SET aktif = (id = ANY($2::int[])) WHERE toko_id = $1',
    [tokoId, aktifIds]
  );
}

async function listKategori(tokoId) {
  const { rows } = await query(
    `SELECT k.id, k.nama, k.warna,
            COUNT(p.id)::int AS jumlah_produk,
            COALESCE(SUM(p.harga * p.stok), 0)::bigint AS nilai_stok
       FROM kategori k LEFT JOIN produk p ON p.kategori_id = k.id
      WHERE k.toko_id = $1
      GROUP BY k.id ORDER BY k.nama`,
    [tokoId]
  );
  return rows;
}

async function tambahKategori(tokoId, nama, warna) {
  await query(
    'INSERT INTO kategori (toko_id, nama, warna) VALUES ($1,$2,$3) ON CONFLICT (toko_id, nama) DO NOTHING',
    [tokoId, nama, warna]
  );
}

module.exports = { getToko, updateProfil, updatePengiriman, listPembayaran, updatePembayaran, listKategori, tambahKategori };
