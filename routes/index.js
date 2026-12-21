// Halaman publik: login, daftar, logout.
var express = require('express');
var rateLimit = require('express-rate-limit');
var h = require('../src/utils/asyncHandler');
var auth = require('../src/controllers/authController');
var pesanan = require('../src/controllers/pesananController');

module.exports = function (pool) {
  var router = express.Router();

  // halaman login & daftar tidak perlu dibuka lagi kalau sudah login
  function guestOnly(req, res, next) {
    if (req.session.user) return res.redirect('/');
    next();
  }

  // batasi percobaan login untuk menahan brute force
  var loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: function (req, res) {
      res.status(429).render('auth/login', {
        title: 'Masuk', email: req.body.email || '',
        error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.',
      });
    },
  });

  // Info akun demo di halaman login (akun ini memang untuk dicoba publik).
  // Set TAMPILKAN_AKUN_DEMO=false untuk menyembunyikannya.
  var paketCfg = require('../src/config/paket');
  router.use(function (req, res, next) {
    res.locals.paketInfo = { harga: paketCfg.hargaBulanan, hariCoba: paketCfg.hariMasaCoba, maksProduk: paketCfg.BATAS.gratis.maksProduk };
    res.locals.demo = process.env.TAMPILKAN_AKUN_DEMO === 'false'
      ? null
      : { email: 'demo@tokoai.id', password: process.env.SEED_PASSWORD || 'demo12345' };
    next();
  });

  // nota pesanan untuk pembeli: publik, tapi alamatnya memakai token acak
  var notaLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false });
  router.get('/nota/:token([a-f0-9]{32})', notaLimiter, h(pesanan.nota));
  router.get('/nota/:token([a-f0-9]{32})/qris', notaLimiter, h(pesanan.qrisNota));

  router.get('/healthz', h(async function (req, res) {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  }));

  router.get('/login', guestOnly, auth.showLogin);
  router.post('/login', guestOnly, loginLimiter, h(auth.login));
  router.get('/register', guestOnly, auth.showRegister);
  router.post('/register', guestOnly, h(auth.register));
  router.post('/logout', auth.logout);

  // Program partner: link referral pendek dan laporan komisi untuk partner (token acak, tanpa login).
  var partnerCtl = require('../src/controllers/partnerController');
  router.get('/r/:kode([A-Za-z0-9]{3,20})', auth.linkPartner);
  var partnerLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: function (req, res) {
      res.status(429).render('partner/masuk', { title: 'Masuk partner', email: '', waAdmin: null, error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' });
    },
  });
  var partnerDaftarLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: function (req, res) { res.status(429).send('Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.'); },
  });
  router.get('/partner/daftar', h(partnerCtl.showDaftar));
  router.post('/partner/daftar', partnerDaftarLimiter, h(partnerCtl.daftar));
  router.get('/partner/verifikasi/:token([a-f0-9]{32})', notaLimiter, h(partnerCtl.verifikasi));
  router.post('/partner/verifikasi/kirim-ulang', partnerDaftarLimiter, h(partnerCtl.kirimUlangVerifikasi));
  router.get('/partner/masuk', partnerCtl.showMasuk);
  router.post('/partner/masuk', partnerLoginLimiter, h(partnerCtl.masuk));
  router.post('/partner/keluar', partnerCtl.keluar);
  router.get('/partner', partnerCtl.wajibPartner, h(partnerCtl.dashboard));
  router.get('/partner/materi', partnerCtl.wajibPartner, h(partnerCtl.materi));
  router.get('/partner/:token([a-f0-9]{32})', notaLimiter, h(partnerCtl.showAktivasi));
  router.post('/partner/:token([a-f0-9]{32})', partnerLoginLimiter, h(partnerCtl.aktivasi));

  // Lupa password. Dibatasi per IP supaya tidak dipakai untuk spam email.
  var lupaLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: function (req, res) {
      res.status(429).render('auth/lupa-password', {
        title: 'Lupa password', email: '', terkirim: false, emailAktif: true, waAdmin: null,
        error: 'Terlalu banyak permintaan. Coba lagi dalam 15 menit.',
      });
    },
  });
  var resetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
  router.get('/verifikasi-email/:token([a-f0-9]{64})', resetLimiter, h(auth.verifikasiEmail));
  var kirimUlangPublikLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 6, standardHeaders: 'draft-7', legacyHeaders: false });
  router.post('/verifikasi-email/kirim-ulang-publik', kirimUlangPublikLimiter, h(auth.kirimUlangPublik));
  router.get('/lupa-password', guestOnly, auth.showLupa);
  router.post('/lupa-password', guestOnly, lupaLimiter, h(auth.lupa));
  router.get('/reset-password/:token([a-f0-9]{64})', resetLimiter, h(auth.showReset));
  router.post('/reset-password/:token([a-f0-9]{64})', resetLimiter, h(auth.reset));

  return router;
};
