const bcrypt = require('bcrypt');
const { query, withTransaction } = require('../config/db');

const KATEGORI_AWAL = [
  ['Umum', '#C4740F'],
];
// Detail (nomor rekening dsb.) diisi penjual sendiri di Pengaturan > Pembayaran.
const PEMBAYARAN_AWAL = [
  ['Transfer Bank', 'Kirim bukti transfer lewat WhatsApp', true],
  ['QRIS', 'Semua e-wallet & m-banking', false],
  ['COD (Bayar di Tempat)', 'Bayar tunai ke kurir', false],
];

async function register({ nama, email, password, namaToko, partnerId = null }) {
  const hash = await bcrypt.hash(password, 12);
  return withTransaction(async (c) => {
    const exists = await c.query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (exists.rowCount) {
      const err = new Error('Email sudah terdaftar.');
      err.status = 409;
      throw err;
    }
    const u = await c.query(
      'INSERT INTO users (nama, email, password_hash) VALUES ($1,$2,$3) RETURNING id, nama, email',
      [nama, email, hash]
    );
    // Toko baru mendapat masa coba Premium (default 14 hari), lalu otomatis kembali ke Gratis.
    const t = await c.query(
      `INSERT INTO toko (user_id, nama, premium_sampai, premium_sumber, partner_id)
       VALUES ($1, $2, CASE WHEN $3::int > 0 THEN now() + make_interval(days => $3::int) END, CASE WHEN $3::int > 0 THEN 'coba' END, $4)
       RETURNING id, nama`,
      [u.rows[0].id, namaToko, require('../config/paket').hariMasaCoba, partnerId]
    );
    const tokoId = t.rows[0].id;
    for (const [n, w] of KATEGORI_AWAL) {
      await c.query('INSERT INTO kategori (toko_id, nama, warna) VALUES ($1,$2,$3)', [tokoId, n, w]);
    }
    for (const [n, k, a] of PEMBAYARAN_AWAL) {
      await c.query('INSERT INTO metode_pembayaran (toko_id, nama, keterangan, aktif) VALUES ($1,$2,$3,$4)', [tokoId, n, k, a]);
    }
    return { ...u.rows[0], tokoId, namaToko: t.rows[0].nama };
  });
}

async function login(email, password) {
  const { rows } = await query(
    `SELECT u.id, u.nama, u.email, u.password_hash, u.email_terverifikasi_at, t.id AS toko_id, t.nama AS nama_toko
       FROM users u JOIN toko t ON t.user_id = u.id
      WHERE u.email = $1`,
    [email]
  );
  const user = rows[0];
  // Selalu jalankan bcrypt.compare agar waktu respons tidak membocorkan apakah email terdaftar.
  const hash = user ? user.password_hash : '$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinval';
  const cocok = await bcrypt.compare(password, hash);
  if (!user || !cocok) return null;
  return { id: user.id, nama: user.nama, email: user.email, tokoId: user.toko_id, namaToko: user.nama_toko, terverifikasi: Boolean(user.email_terverifikasi_at) };
}

module.exports = { register, login };
