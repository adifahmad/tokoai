// Verifikasi email pemilik akun. Kalau wajib (SMTP aktif), akun belum bisa dipakai sebelum terverifikasi.
const crypto = require('crypto');
const { query, withTransaction } = require('../config/db');
const emailService = require('./emailService');
const urlAplikasi = require('../utils/urlAplikasi');

const JAM_BERLAKU = 24;
const MAKS_KIRIM_PER_JAM = 3;

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
const formatValid = (t) => /^[a-f0-9]{64}$/.test(String(t || ''));
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const cfgPaket = require('../config/paket');
// Wajib hanya kalau email benar-benar bisa dikirim; tanpa SMTP tidak ada yang bisa verifikasi.
const wajib = () => cfgPaket.wajibVerifikasiEmail && emailService.isEnabled();

// Kirim ulang dari halaman publik (belum login). Respons selalu sama supaya tidak membocorkan email terdaftar.
async function kirimUlangPublik(req, email) {
  const { rows: [u] } = await query('SELECT id, nama, email FROM users WHERE email = $1 AND email_terverifikasi_at IS NULL', [email]);
  if (!u) return { terkirim: false, alasan: 'tidak-ada' };
  return kirim(req, u);
}

async function verifikasiManual(userId) {
  const { rows } = await query(
    'UPDATE users SET email_terverifikasi_at = COALESCE(email_terverifikasi_at, now()) WHERE id = $1 RETURNING email', [userId]);
  return rows[0] || null;
}

async function sudahTerverifikasi(userId) {
  const { rows: [u] } = await query('SELECT email_terverifikasi_at FROM users WHERE id = $1', [userId]);
  return Boolean(u && u.email_terverifikasi_at);
}

async function bolehKirim(userId) {
  const { rows: [r] } = await query(
    `SELECT COUNT(*)::int AS n FROM verifikasi_email WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
    [userId]
  );
  return r.n < MAKS_KIRIM_PER_JAM;
}

async function buatToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await withTransaction(async (c) => {
    // Token lama yang belum dipakai dibatalkan; hanya link terbaru yang berlaku.
    await c.query('UPDATE verifikasi_email SET kedaluwarsa = now() WHERE user_id = $1 AND dipakai_at IS NULL AND kedaluwarsa > now()', [userId]);
    await c.query(
      `INSERT INTO verifikasi_email (user_id, token_hash, kedaluwarsa) VALUES ($1, $2, now() + make_interval(hours => $3))`,
      [userId, hashToken(token), JAM_BERLAKU]
    );
  });
  return token;
}

// Kirim email verifikasi. Mengembalikan { terkirim, alasan }.
async function kirim(req, user) {
  if (!emailService.isEnabled()) return { terkirim: false, alasan: 'email-mati' };
  const base = urlAplikasi(req);
  if (!base) { console.error('[verifikasi-email] APP_URL belum diset.'); return { terkirim: false, alasan: 'app-url' }; }
  if (await sudahTerverifikasi(user.id)) return { terkirim: false, alasan: 'sudah' };
  if (!(await bolehKirim(user.id))) return { terkirim: false, alasan: 'batas' };
  const token = await buatToken(user.id);
  const link = `${base}/verifikasi-email/${token}`;
  try {
    await emailService.kirim({
      ke: user.email,
      judul: 'Verifikasi email akun TokoAI',
      teks: `Halo ${user.nama},\n\nKlik link ini untuk memverifikasi email akun TokoAI-mu (berlaku ${JAM_BERLAKU} jam):\n${link}\n\nEmail yang terverifikasi memastikan kamu bisa memulihkan akun kalau lupa password.\nKalau kamu tidak merasa mendaftar di TokoAI, abaikan email ini.\n\nTokoAI`,
      html: `<p>Halo ${escapeHtml(user.nama)},</p><p>Terima kasih sudah mendaftar di TokoAI. Klik tombol di bawah untuk memverifikasi emailmu (berlaku ${JAM_BERLAKU} jam).</p>
<p><a href="${link}" style="display:inline-block;background:#4A2545;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700">Verifikasi email</a></p>
<p style="color:#666;font-size:13px">Atau buka: ${link}</p>
<p style="color:#666;font-size:13px">Email yang terverifikasi memastikan kamu bisa memulihkan akun kalau lupa password. Kalau kamu tidak merasa mendaftar di TokoAI, abaikan email ini.</p><p>TokoAI</p>`,
    });
    return { terkirim: true };
  } catch (err) {
    console.error('[verifikasi-email] gagal kirim:', err.code || '-', err.message);
    return { terkirim: false, alasan: 'gagal' };
  }
}

// Pakai token. Mengembalikan email yang terverifikasi, atau null kalau token tidak berlaku.
async function verifikasi(token) {
  if (!formatValid(token)) return null;
  return withTransaction(async (c) => {
    const { rows: [r] } = await c.query(
      `SELECT v.id, v.user_id, u.email FROM verifikasi_email v JOIN users u ON u.id = v.user_id
        WHERE v.token_hash = $1 AND v.dipakai_at IS NULL AND v.kedaluwarsa > now() FOR UPDATE OF v`,
      [hashToken(token)]
    );
    if (!r) return null;
    await c.query('UPDATE verifikasi_email SET dipakai_at = now() WHERE id = $1', [r.id]);
    await c.query('UPDATE users SET email_terverifikasi_at = COALESCE(email_terverifikasi_at, now()) WHERE id = $1', [r.user_id]);
    return { userId: r.user_id, email: r.email };
  });
}

module.exports = { wajib, kirimUlangPublik, verifikasiManual, kirim, verifikasi, buatToken, sudahTerverifikasi, JAM_BERLAKU };
