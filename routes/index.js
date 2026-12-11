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
  router.use(function (req, res, next) {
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

  return router;
};
