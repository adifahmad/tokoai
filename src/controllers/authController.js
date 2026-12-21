const authService = require('../services/authService');
const partnerService = require('../services/partnerService');
const resetService = require('../services/resetPasswordService');
const verifikasiService = require('../services/verifikasiEmailService');
const emailService = require('../services/emailService');
const paketCfg = require('../config/paket');
const wa = require('../utils/whatsapp');
const urlAplikasi = require('../utils/urlAplikasi');
const { teks } = require('../utils/validate');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function simpanSesi(req, user) {
  return new Promise((resolve, reject) => {
    // Regenerasi ID sesi setelah login untuk mencegah session fixation.
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.user = { id: user.id, nama: user.nama, email: user.email, tokoId: user.tokoId };
      req.session.save((e) => (e ? reject(e) : resolve()));
    });
  });
}

exports.showLogin = (req, res) => res.render('auth/login', {
  title: 'Masuk', error: null, email: '',
  info: req.query.reset === '1' ? 'Password berhasil diganti. Silakan masuk dengan password baru.' : null,
});

exports.login = async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = email && password ? await authService.login(email, password) : null;
  if (!user) {
    return res.status(401).render('auth/login', { title: 'Masuk', error: 'Email atau password salah.', email, info: null });
  }
  if (!user.terverifikasi && verifikasiService.wajib()) {
    return res.status(403).render('auth/cek-email', { title: 'Verifikasi email', email: user.email, baruDaftar: false, pesan: null });
  }
  await simpanSesi(req, user);
  res.redirect('/');
};

// Kode referral dari link partner (?ref=KODE). Hanya diisikan ke form; dicek ulang saat daftar.
exports.showRegister = (req, res) => res.render('auth/register', {
  title: 'Daftar', errors: [], old: { ref: partnerService.normalKode(req.query.ref) },
});

// Link pendek partner: /r/RINA
exports.linkPartner = (req, res) => res.redirect('/register?ref=' + encodeURIComponent(partnerService.normalKode(req.params.kode)));

exports.register = async (req, res) => {
  const errors = [];
  const old = {
    nama: teks(req.body.nama, { wajib: true, maks: 120, label: 'Nama' }, errors),
    namaToko: teks(req.body.namaToko, { wajib: true, maks: 120, label: 'Nama toko' }, errors),
    email: teks(req.body.email, { wajib: true, maks: 160, label: 'Email' }, errors).toLowerCase(),
    ref: partnerService.normalKode(req.body.ref),
  };
  const password = String(req.body.password || '');
  if (old.email && !EMAIL_RE.test(old.email)) errors.push('Format email tidak valid.');
  if (password.length < 8) errors.push('Password minimal 8 karakter.');
  const rawRef = String(req.body.ref || '').trim();
  const partner = old.ref ? await partnerService.cariAktif(old.ref) : null;
  if (rawRef && !partner) errors.push('Kode referral tidak ditemukan. Periksa lagi, atau kosongkan saja.');
  if (errors.length) return res.status(422).render('auth/register', { title: 'Daftar', errors, old });

  try {
    const user = await authService.register({ nama: old.nama, namaToko: old.namaToko, email: old.email, password, partnerId: partner ? partner.id : null });
    const kirim = await verifikasiService.kirim(req, user).catch((err) => { console.error('[verifikasi-email]', err.message); return { terkirim: false, alasan: 'gagal' }; });
    if (verifikasiService.wajib()) {
      // Belum masuk otomatis: akun baru bisa dipakai setelah email diverifikasi.
      const pesan = kirim.terkirim ? null : 'Email verifikasi belum terkirim. Tekan "Kirim ulang link" di bawah, atau hubungi admin.';
      return res.render('auth/cek-email', { title: 'Cek emailmu', email: user.email, baruDaftar: true, pesan });
    }
    await simpanSesi(req, user);
    req.flash('ok', `Selamat datang! Toko "${user.namaToko}" sudah siap. Mulai dengan menambah produk.`);
    res.redirect('/produk');
  } catch (err) {
    if (err.status === 409) return res.status(409).render('auth/register', { title: 'Daftar', errors: [err.message], old });
    throw err;
  }
};

exports.logout = (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('tokoai.sid');
    res.redirect('/login');
  });
};

// ---------- Lupa password ----------
const viewLupa = (extra) => ({
  title: 'Lupa password', email: '', terkirim: false, error: null,
  emailAktif: emailService.isEnabled(), ...extra,
});

// Link WhatsApp ke admin untuk jalur cadangan (kalau email belum aktif / tidak masuk).
function waAdmin(email) {
  return wa.link(paketCfg.waAdmin, `Halo admin TokoAI, saya lupa password akun dengan email ${email || '(isi email kamu)'}. Mohon dibantu reset.`);
}

exports.showLupa = (req, res) => res.render('auth/lupa-password', viewLupa({ waAdmin: waAdmin('') }));

exports.lupa = async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 160);
  if (!EMAIL_RE.test(email)) {
    return res.status(422).render('auth/lupa-password', viewLupa({ email, error: 'Format email tidak valid.', waAdmin: waAdmin('') }));
  }
  if (emailService.isEnabled()) {
    const user = await resetService.cariUserByEmail(email);
    const base = urlAplikasi(req);
    if (user && base && await resetService.bolehKirimEmail(user.id)) {
      const { token, menit } = await resetService.buatToken(user.id, 'email');
      const link = `${base}/reset-password/${token}`;
      try {
        await emailService.kirim({
          ke: user.email,
          judul: 'Reset password TokoAI',
          teks: `Halo ${user.nama},\n\nKlik link ini untuk membuat password baru (berlaku ${menit} menit):\n${link}\n\nKalau kamu tidak meminta reset password, abaikan email ini. Password lamamu tetap aman.\n\nTokoAI`,
          html: `<p>Halo ${escapeHtml(user.nama)},</p><p>Klik tombol di bawah untuk membuat password baru. Link berlaku <b>${menit} menit</b>.</p>
<p><a href="${link}" style="display:inline-block;background:#4A2545;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700">Buat password baru</a></p>
<p style="color:#666;font-size:13px">Atau buka: ${link}</p>
<p style="color:#666;font-size:13px">Kalau kamu tidak meminta reset password, abaikan email ini. Password lamamu tetap aman.</p><p>TokoAI</p>`,
        });
      } catch (err) {
        console.error('[lupa-password] email gagal:', err.code || '-', err.message);
      }
    } else if (user && !base) {
      console.error('[lupa-password] APP_URL belum diset, email reset tidak dikirim.');
    }
  }
  // Jawaban selalu sama, supaya halaman ini tidak bisa dipakai untuk mengecek email mana yang terdaftar.
  res.render('auth/lupa-password', viewLupa({ email, terkirim: true, waAdmin: waAdmin(email) }));
};

exports.showReset = async (req, res) => {
  const akun = await resetService.periksa(req.params.token);
  res.render('auth/reset-password', { title: 'Buat password baru', valid: Boolean(akun), email: akun ? akun.email : '', token: req.params.token, errors: [] });
};

exports.reset = async (req, res) => {
  const password = String(req.body.password || '');
  const konfirmasi = String(req.body.konfirmasi || '');
  const errors = [];
  if (password.length < 8) errors.push('Password minimal 8 karakter.');
  if (password.length > 200) errors.push('Password terlalu panjang.');
  if (password !== konfirmasi) errors.push('Konfirmasi password tidak sama.');
  const akun = await resetService.periksa(req.params.token);
  if (!akun) return res.status(410).render('auth/reset-password', { title: 'Buat password baru', valid: false, email: '', token: '', errors: [] });
  if (errors.length) {
    return res.status(422).render('auth/reset-password', { title: 'Buat password baru', valid: true, email: akun.email, token: req.params.token, errors });
  }
  const hasil = await resetService.gantiPassword(req.params.token, password);
  if (!hasil) return res.status(410).render('auth/reset-password', { title: 'Buat password baru', valid: false, email: '', token: '', errors: [] });
  res.redirect('/login?reset=1');
};

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Verifikasi email ----------
exports.verifikasiEmail = async (req, res) => {
  const hasil = await verifikasiService.verifikasi(req.params.token);
  res.status(hasil ? 200 : 410).render('auth/verifikasi-email', {
    title: 'Verifikasi email', berhasil: Boolean(hasil), email: hasil ? hasil.email : '',
    sudahMasuk: Boolean(req.session.user),
  });
};

// Kirim ulang link verifikasi tanpa login (dari halaman "Cek emailmu").
exports.kirimUlangPublik = async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 160);
  const hasil = EMAIL_RE.test(email) ? await verifikasiService.kirimUlangPublik(req, email) : { alasan: 'tidak-ada' };
  const pesan = hasil.alasan === 'batas'
    ? 'Sudah 3 kali dikirim dalam satu jam terakhir. Cek folder Spam, atau coba lagi nanti.'
    : hasil.alasan === 'gagal' || hasil.alasan === 'app-url'
      ? 'Email gagal dikirim. Coba lagi sebentar, atau hubungi admin.'
      : 'Kalau email ini terdaftar dan belum terverifikasi, link baru sudah dikirim. Cek kotak masuk dan folder Spam.';
  res.render('auth/cek-email', { title: 'Cek emailmu', email, baruDaftar: false, pesan });
};

exports.kirimUlangVerifikasi = async (req, res) => {
  const u = req.session.user;
  const hasil = await verifikasiService.kirim(req, { id: u.id, nama: u.nama, email: u.email });
  const pesan = {
    sudah: ['ok', 'Emailmu sudah terverifikasi.'],
    batas: ['error', 'Sudah 3 kali dikirim dalam satu jam terakhir. Cek folder Spam, atau coba lagi nanti.'],
    'email-mati': ['error', 'Pengiriman email sedang tidak aktif.'],
    'app-url': ['error', 'Pengiriman email belum diatur dengan benar.'],
    gagal: ['error', 'Email gagal dikirim. Coba lagi sebentar.'],
  }[hasil.alasan] || ['ok', `Link verifikasi dikirim ke ${u.email}. Cek kotak masuk atau folder Spam.`];
  req.flash(pesan[0], pesan[1]);
  const kembali = String(req.body.kembali || '/');
  res.redirect(/^\/(?!\/)[\w\-\/?=&.]*$/.test(kembali) ? kembali : '/');
};
