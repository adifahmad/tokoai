const { query, withTransaction } = require('../config/db');
const aktivitas = require('./aktivitasService');
const crypto = require('crypto');
const { rupiah } = require('../utils/format');

const STATUS = ['baru', 'diproses', 'dikirim', 'selesai', 'batal'];
const STATUS_LABEL = { baru: 'Baru', diproses: 'Diproses', dikirim: 'Dikirim', selesai: 'Selesai', batal: 'Dibatalkan' };

// Alur status yang diizinkan. Selesai & batal adalah status akhir.
const TRANSISI = {
  baru: ['diproses', 'batal'],
  diproses: ['dikirim', 'batal'],
  dikirim: ['selesai'],
  selesai: [],
  batal: [],
};

class PesananError extends Error {
  constructor(msg) { super(msg); this.status = 400; this.expose = true; }
}

async function list(tokoId, status, { belumBayar = false } = {}) {
  const params = [tokoId];
  let filter = '';
  if (status && STATUS.includes(status)) { params.push(status); filter = 'AND p.status = $2'; }
  if (belumBayar) filter += " AND p.status_bayar = 'belum' AND p.status <> 'batal'";
  const { rows } = await query(
    `SELECT p.id, p.kode, p.nama_pelanggan, p.kontak, p.catatan, p.total, p.status, p.created_at,
            p.ongkir, p.metode_bayar, p.status_bayar, p.kurir, p.resi, p.token,
            string_agg(i.nama_produk || CASE WHEN i.qty > 1 THEN ' x' || i.qty ELSE '' END, ', ' ORDER BY i.id) AS produk
       FROM pesanan p JOIN pesanan_item i ON i.pesanan_id = p.id
      WHERE p.toko_id = $1 ${filter}
      GROUP BY p.id ORDER BY p.created_at DESC, p.id DESC`,
    params
  );
  return rows;
}

async function hitungPerStatus(tokoId) {
  const { rows } = await query(
    'SELECT status, COUNT(*)::int AS n FROM pesanan WHERE toko_id=$1 GROUP BY status',
    [tokoId]
  );
  const hasil = Object.fromEntries(STATUS.map((s) => [s, 0]));
  rows.forEach((r) => { hasil[r.status] = r.n; });
  hasil.semua = rows.reduce((s, r) => s + r.n, 0);
  const { rows: [b] } = await query(
    "SELECT COUNT(*)::int AS n FROM pesanan WHERE toko_id=$1 AND status_bayar='belum' AND status <> 'batal'", [tokoId]);
  hasil.belumBayar = b.n;
  return hasil;
}

/**
 * items: [{ produkId, qty }]
 * Stok dikunci (FOR UPDATE) lalu dikurangi dalam satu transaksi, jadi dua pesanan
 * bersamaan tidak bisa menjual stok yang sama.
 */
async function create(tokoId, { namaPelanggan, kontak, catatan, items, ongkir = 0, metodeBayar = null, kurir = null }) {
  const gabung = new Map();
  for (const it of items) {
    const qty = Number(it.qty);
    const id = Number(it.produkId);
    if (!Number.isInteger(id) || !Number.isInteger(qty) || qty < 1) throw new PesananError('Item pesanan tidak valid.');
    gabung.set(id, (gabung.get(id) || 0) + qty);
  }
  if (!gabung.size) throw new PesananError('Pilih minimal satu produk.');

  return withTransaction(async (c) => {
    await c.query('SELECT id FROM toko WHERE id=$1 FOR UPDATE', [tokoId]); // serialisasi nomor pesanan
    const ids = [...gabung.keys()];
    const { rows: produk } = await c.query(
      'SELECT id, nama, harga, stok FROM produk WHERE toko_id=$1 AND id = ANY($2::int[]) ORDER BY id FOR UPDATE',
      [tokoId, ids]
    );
    if (produk.length !== ids.length) throw new PesananError('Ada produk yang tidak ditemukan.');

    let total = 0;
    for (const p of produk) {
      const qty = gabung.get(p.id);
      if (p.stok < qty) throw new PesananError(`Stok "${p.nama}" tidak cukup (tersisa ${p.stok}).`);
      total += Number(p.harga) * qty;
    }

    const { rows: [seq] } = await c.query(
      `SELECT COALESCE(MAX(NULLIF(regexp_replace(kode, '\\D', '', 'g'), '')::int), 1000) + 1 AS n
         FROM pesanan WHERE toko_id=$1`,
      [tokoId]
    );
    const kode = `TK-${seq.n}`;
    // Metode bayar harus metode aktif milik toko ini; yang disimpan namanya (tetap terbaca walau metodenya dihapus).
    let metode = null;
    if (metodeBayar) {
      const { rows: [m] } = await c.query(
        'SELECT nama FROM metode_pembayaran WHERE toko_id=$1 AND id=$2 AND aktif', [tokoId, metodeBayar]);
      if (!m) throw new PesananError('Metode pembayaran tidak ditemukan.');
      metode = m.nama;
    }
    const { rows: [pesanan] } = await c.query(
      `INSERT INTO pesanan (toko_id, kode, nama_pelanggan, kontak, catatan, total, ongkir, metode_bayar, kurir, token)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, kode`,
      [tokoId, kode, namaPelanggan, kontak || null, catatan || null, total, ongkir, metode, kurir || null,
       crypto.randomBytes(16).toString('hex')]
    );

    for (const p of produk) {
      const qty = gabung.get(p.id);
      await c.query(
        `INSERT INTO pesanan_item (pesanan_id, produk_id, nama_produk, harga, qty, subtotal) VALUES ($1,$2,$3,$4,$5,$6)`,
        [pesanan.id, p.id, p.nama, p.harga, qty, Number(p.harga) * qty]
      );
      await c.query('UPDATE produk SET stok = stok - $2, updated_at = now() WHERE id = $1', [p.id, qty]);
    }

    await aktivitas.catat(tokoId, '🛒', `Pesanan baru #${kode} dari ${namaPelanggan} (${rupiah(total)})`, c);
    return pesanan;
  });
}

async function ubahStatus(tokoId, pesananId, statusBaru, { kurir, resi } = {}) {
  return withTransaction(async (c) => {
    const { rows: [p] } = await c.query(
      'SELECT id, kode, status FROM pesanan WHERE toko_id=$1 AND id=$2 FOR UPDATE',
      [tokoId, pesananId]
    );
    if (!p) throw new PesananError('Pesanan tidak ditemukan.');
    if (!TRANSISI[p.status].includes(statusBaru)) {
      throw new PesananError(`Status ${STATUS_LABEL[p.status]} tidak bisa diubah ke ${STATUS_LABEL[statusBaru] || statusBaru}.`);
    }
    await c.query('UPDATE pesanan SET status=$2 WHERE id=$1', [p.id, statusBaru]);
    if (statusBaru === 'dikirim' && (kurir || resi)) {
      await c.query('UPDATE pesanan SET kurir = COALESCE($2, kurir), resi = COALESCE($3, resi) WHERE id=$1',
        [p.id, kurir || null, resi || null]);
    }

    // Pembatalan mengembalikan stok.
    if (statusBaru === 'batal') {
      await c.query(
        `UPDATE produk pr SET stok = pr.stok + i.qty, updated_at = now()
           FROM pesanan_item i WHERE i.pesanan_id = $1 AND i.produk_id = pr.id`,
        [p.id]
      );
    }
    const ikon = { diproses: '⚙️', dikirim: '📦', selesai: '✅', batal: '✖️' }[statusBaru];
    await aktivitas.catat(tokoId, ikon, `Pesanan #${p.kode} ditandai ${STATUS_LABEL[statusBaru].toLowerCase()}`, c);
  });
}

async function ubahBayar(tokoId, pesananId, lunas) {
  const { rows: [p] } = await query(
    `UPDATE pesanan SET status_bayar = $3::varchar, dibayar_at = CASE WHEN $3::varchar = 'lunas' THEN now() ELSE NULL END
      WHERE toko_id=$1 AND id=$2 AND status <> 'batal' RETURNING kode`,
    [tokoId, pesananId, lunas ? 'lunas' : 'belum']
  );
  if (!p) throw new PesananError('Pesanan tidak ditemukan atau sudah dibatalkan.');
  if (lunas) await aktivitas.catat(tokoId, '💰', `Pembayaran pesanan #${p.kode} diterima`);
  return p;
}

async function updateResi(tokoId, pesananId, { kurir, resi }) {
  const { rowCount } = await query(
    'UPDATE pesanan SET kurir=$3, resi=$4 WHERE toko_id=$1 AND id=$2', [tokoId, pesananId, kurir || null, resi || null]);
  if (!rowCount) throw new PesananError('Pesanan tidak ditemukan.');
}

// Untuk halaman nota publik. Token 32 hex acak, jadi tidak bisa ditebak.
async function nota(token) {
  const { rows: [p] } = await query(
    `SELECT p.*, t.nama AS toko_nama, t.kota AS toko_kota, t.no_wa AS toko_wa
       FROM pesanan p JOIN toko t ON t.id = p.toko_id WHERE p.token = $1`, [token]);
  if (!p) return null;
  const [{ rows: items }, { rows: metode }, { rows: [q] }] = await Promise.all([
    query('SELECT nama_produk, harga, qty, subtotal FROM pesanan_item WHERE pesanan_id=$1 ORDER BY id', [p.id]),
    query('SELECT nama, detail, keterangan FROM metode_pembayaran WHERE toko_id=$1 AND aktif ORDER BY id', [p.toko_id]),
    query('SELECT diubah_at FROM toko_qris WHERE toko_id=$1', [p.toko_id]),
  ]);
  return { pesanan: p, items, metode, qrisVersi: q ? new Date(q.diubah_at).getTime() : null };
}

// Gambar QRIS toko pemilik pesanan (untuk nota publik).
async function qrisNota(token) {
  const { rows: [r] } = await query(
    `SELECT q.gambar, q.mime FROM pesanan p JOIN toko_qris q ON q.toko_id = p.toko_id WHERE p.token = $1`, [token]);
  return r || null;
}

module.exports = {
  STATUS, STATUS_LABEL, TRANSISI, list, hitungPerStatus, create, ubahStatus, ubahBayar, updateResi, nota, qrisNota, PesananError,
};
