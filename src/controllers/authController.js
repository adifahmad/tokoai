const authService = require('../services/authService');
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

exports.showLogin = (req, res) => res.render('auth/login', { title: 'Masuk', error: null, email: '' });

exports.login = async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = email && password ? await authService.login(email, password) : null;
  if (!user) {
    return res.status(401).render('auth/login', { title: 'Masuk', error: 'Email atau password salah.', email });
  }
  await simpanSesi(req, user);
  res.redirect('/');
};

exports.showRegister = (req, res) => res.render('auth/register', { title: 'Daftar', errors: [], old: {} });

exports.register = async (req, res) => {
  const errors = [];
  const old = {
    nama: teks(req.body.nama, { wajib: true, maks: 120, label: 'Nama' }, errors),
    namaToko: teks(req.body.namaToko, { wajib: true, maks: 120, label: 'Nama toko' }, errors),
    email: teks(req.body.email, { wajib: true, maks: 160, label: 'Email' }, errors).toLowerCase(),
  };
  const password = String(req.body.password || '');
  if (old.email && !EMAIL_RE.test(old.email)) errors.push('Format email tidak valid.');
  if (password.length < 8) errors.push('Password minimal 8 karakter.');
  if (errors.length) return res.status(422).render('auth/register', { title: 'Daftar', errors, old });

  try {
    const user = await authService.register({ ...old, password });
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
