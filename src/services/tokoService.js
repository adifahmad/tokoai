const { query } = require('../config/db');

async function getToko(tokoId) {
  const { rows } = await query('SELECT * FROM toko WHERE id = $1', [tokoId]);
  return rows[0];
}

async function updateProfil(tokoId, { nama, kategori_usaha, kota, deskripsi, ambang_stok, no_wa }) {
  await query(
    `UPDATE toko SET nama=$2, kategori_usaha=$3, kota=$4, deskripsi=$5, ambang_stok=$6, no_wa=$7 WHERE id=$1`,
    [tokoId, nama, kategori_usaha, kota, deskripsi, ambang_stok, no_wa]
  );
}

async function updatePengiriman(tokoId, { kurir, estimasi_kirim, berat_default, ongkir_default }) {
  await query(`UPDATE toko SET kurir=$2, estimasi_kirim=$3, berat_default=$4, ongkir_default=$5 WHERE id=$1`, [
    tokoId, kurir, estimasi_kirim, berat_default, ongkir_default,
  ]);
}

async function listPembayaran(tokoId, { hanyaAktif = false } = {}) {
  const { rows } = await query(
    `SELECT * FROM metode_pembayaran WHERE toko_id=$1 ${hanyaAktif ? 'AND aktif' : ''} ORDER BY id`, [tokoId]);
  return rows;
}

// rows: [{ id, nama, detail, keterangan, aktif }]. WHERE toko_id mengabaikan id milik toko lain.
async function updatePembayaran(tokoId, rows) {
  for (const m of rows) {
    await query(
      'UPDATE metode_pembayaran SET nama=$3, detail=$4, keterangan=$5, aktif=$6 WHERE toko_id=$1 AND id=$2',
      [tokoId, m.id, m.nama, m.detail, m.keterangan, m.aktif]
    );
  }
}

const MAKS_METODE = 10;
async function tambahPembayaran(tokoId, { nama, detail, keterangan }) {
  const { rows: [r] } = await query('SELECT COUNT(*)::int AS n FROM metode_pembayaran WHERE toko_id=$1', [tokoId]);
  if (r.n >= MAKS_METODE) return false;
  await query(
    'INSERT INTO metode_pembayaran (toko_id, nama, detail, keterangan, aktif) VALUES ($1,$2,$3,$4,true)',
    [tokoId, nama, detail, keterangan]
  );
  return true;
}

async function hapusPembayaran(tokoId, id) {
  const { rowCount } = await query('DELETE FROM metode_pembayaran WHERE toko_id=$1 AND id=$2', [tokoId, id]);
  return rowCount > 0;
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

module.exports = {
  getToko, updateProfil, updatePengiriman, listPembayaran, updatePembayaran, tambahPembayaran, hapusPembayaran,
  listKategori, tambahKategori, MAKS_METODE,
};
