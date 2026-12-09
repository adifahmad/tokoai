const { query } = require('../config/db');
const aktivitas = require('./aktivitasService');

const SELECT_PRODUK = `
  SELECT p.id, p.nama, p.harga, p.stok, p.deskripsi, p.kategori_id,
         k.nama AS kategori, COALESCE(k.warna, '#8A7A85') AS warna
    FROM produk p LEFT JOIN kategori k ON k.id = p.kategori_id`;

async function list(tokoId, { kategoriId, cari, menipis, ambang } = {}) {
  const where = ['p.toko_id = $1'];
  const params = [tokoId];
  if (kategoriId) { params.push(kategoriId); where.push(`p.kategori_id = $${params.length}`); }
  if (cari) { params.push(`%${cari}%`); where.push(`p.nama ILIKE $${params.length}`); }
  if (menipis) { params.push(ambang); where.push(`p.stok <= $${params.length}`); }
  const { rows } = await query(`${SELECT_PRODUK} WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC, p.id DESC`, params);
  return rows;
}

async function get(tokoId, id) {
  const { rows } = await query(`${SELECT_PRODUK} WHERE p.toko_id = $1 AND p.id = $2`, [tokoId, id]);
  return rows[0];
}

// Pastikan kategori milik toko yang sama sebelum dipakai (mencegah IDOR lintas toko).
async function validKategori(tokoId, kategoriId) {
  if (!kategoriId) return null;
  const { rows } = await query('SELECT id FROM kategori WHERE id=$1 AND toko_id=$2', [kategoriId, tokoId]);
  return rows[0] ? rows[0].id : null;
}

async function create(tokoId, data) {
  const kategoriId = await validKategori(tokoId, data.kategori_id);
  const { rows } = await query(
    `INSERT INTO produk (toko_id, kategori_id, nama, harga, stok, deskripsi)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, nama`,
    [tokoId, kategoriId, data.nama, data.harga, data.stok, data.deskripsi]
  );
  await aktivitas.catat(tokoId, '🏷️', `Produk "${rows[0].nama}" ditambahkan ke katalog`);
  return rows[0];
}

async function update(tokoId, id, data) {
  const kategoriId = await validKategori(tokoId, data.kategori_id);
  const { rowCount } = await query(
    `UPDATE produk SET kategori_id=$3, nama=$4, harga=$5, stok=$6, deskripsi=$7, updated_at=now()
      WHERE toko_id=$1 AND id=$2`,
    [tokoId, id, kategoriId, data.nama, data.harga, data.stok, data.deskripsi]
  );
  return rowCount > 0;
}

async function remove(tokoId, id) {
  const { rows } = await query('DELETE FROM produk WHERE toko_id=$1 AND id=$2 RETURNING nama', [tokoId, id]);
  if (rows[0]) await aktivitas.catat(tokoId, '🗑️', `Produk "${rows[0].nama}" dihapus dari katalog`);
  return rows.length > 0;
}

async function captions(produkId) {
  const { rows } = await query(
    'SELECT isi, created_at FROM produk_caption WHERE produk_id=$1 ORDER BY created_at DESC LIMIT 4',
    [produkId]
  );
  return rows;
}

module.exports = { list, get, create, update, remove, captions };
