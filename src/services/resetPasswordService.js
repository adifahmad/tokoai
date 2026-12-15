// Reset password dengan token sekali pakai.
// Token asli hanya ada di link yang dikirim; database menyimpan hash SHA-256-nya.
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { query, withTransaction } = require('../config/db');

const MENIT_EMAIL = 30; // link dari email berlaku 30 menit
const MENIT_ADMIN = 24 * 60; // link dari admin (dikirim manual lewat WA) berlaku 24 jam
const MAKS_EMAIL_PER_JAM = 3; // per akun, menahan spam ke kotak masuk orang

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const formatValid = (token) => /^[a-f0-9]{64}$/.test(String(token || ''));

async function cariUserByEmail(email) {
  const { rows: [u] } = await query('SELECT id, nama, email FROM users WHERE email = $1', [email]);
  return u || null;
}

async function bolehKirimEmail(userId) {
  const { rows: [r] } = await query(
    `SELECT COUNT(*)::int AS n FROM reset_password
      WHERE user_id = $1 AND sumber = 'email' AND created_at > now() - interval '1 hour'`,
    [userId]
  );
  return r.n < MAKS_EMAIL_PER_JAM;
}

// Membuat token baru. Token lama yang belum dipakai milik akun itu ikut dibatalkan,
// jadi hanya link terbaru yang berlaku.
async function buatToken(userId, sumber = 'email') {
  const token = crypto.randomBytes(32).toString('hex');
  const menit = sumber === 'admin' ? MENIT_ADMIN : MENIT_EMAIL;
  await withTransaction(async (c) => {
    await c.query('DELETE FROM reset_password WHERE user_id = $1 AND dipakai_at IS NULL', [userId]);
    await c.query(
      `INSERT INTO reset_password (user_id, token_hash, sumber, kedaluwarsa)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
      [userId, hashToken(token), sumber, menit]
    );
  });
  return { token, menit };
}

// Token masih berlaku? Mengembalikan data akun (tanpa hash password) atau null.
async function periksa(token) {
  if (!formatValid(token)) return null;
  const { rows: [r] } = await query(
    `SELECT u.id, u.email, u.nama FROM reset_password r JOIN users u ON u.id = r.user_id
      WHERE r.token_hash = $1 AND r.dipakai_at IS NULL AND r.kedaluwarsa > now()`,
    [hashToken(token)]
  );
  return r || null;
}

// Ganti password, tandai token terpakai, dan keluarkan akun itu dari semua perangkat.
async function gantiPassword(token, passwordBaru) {
  if (!formatValid(token)) return null;
  const hash = await bcrypt.hash(passwordBaru, 12);
  return withTransaction(async (c) => {
    const { rows: [r] } = await c.query(
      `SELECT r.id, r.user_id, r.sumber, u.email FROM reset_password r JOIN users u ON u.id = r.user_id
        WHERE r.token_hash = $1 AND r.dipakai_at IS NULL AND r.kedaluwarsa > now()
        FOR UPDATE OF r`,
      [hashToken(token)]
    );
    if (!r) return null;
    await c.query('UPDATE users SET password_hash = $2 WHERE id = $1', [r.user_id, hash]);
    await c.query('UPDATE reset_password SET dipakai_at = now() WHERE id = $1', [r.id]);
    // Link yang sampai lewat email membuktikan pemilik email itu, jadi email ikut terverifikasi.
    if (r.sumber === 'email') {
      await c.query('UPDATE users SET email_terverifikasi_at = COALESCE(email_terverifikasi_at, now()) WHERE id = $1', [r.user_id]);
    }
    await c.query('DELETE FROM reset_password WHERE user_id = $1 AND dipakai_at IS NULL', [r.user_id]);
    // Sesi login lama (mis. di HP yang hilang) ikut dihapus.
    await c.query(`DELETE FROM "session" WHERE (sess -> 'user' ->> 'id')::int = $1`, [r.user_id]);
    return { userId: r.user_id, email: r.email };
  });
}

module.exports = { cariUserByEmail, bolehKirimEmail, buatToken, periksa, gantiPassword, MENIT_EMAIL, MENIT_ADMIN };
