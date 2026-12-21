// Semua halaman & API yang butuh login.
var express = require('express');
var rateLimit = require('express-rate-limit');
var h = require('../src/utils/asyncHandler');
var dashboard = require('../src/controllers/dashboardController');
var produk = require('../src/controllers/produkController');
var pesanan = require('../src/controllers/pesananController');
var analitik = require('../src/controllers/analitikController');
var pengaturan = require('../src/controllers/pengaturanController');
var chat = require('../src/controllers/chatController');
var admin = require('../src/controllers/adminController');
var verifikasiService = require('../src/services/verifikasiEmailService');
var partnerAdmin = require('../src/controllers/partnerController');
var bayarAdmin = require('../src/controllers/bayarController');
var auth = require('../src/controllers/authController');
var emailService = require('../src/services/emailService');
var rateLimit = require('express-rate-limit');
var paketService = require('../src/services/paketService');

module.exports = function (pool) {
  var router = express.Router();

  // cek login + ambil data toko milik user
  router.use(h(async function (req, res, next) {
    if (!req.session.user) {
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Sesi berakhir, silakan login lagi.' });
      return res.redirect('/login');
    }
    const { rows } = await pool.query(
      `SELECT t.*, u.email_terverifikasi_at FROM toko t JOIN users u ON u.id = t.user_id WHERE t.id = $1`,
      [req.session.user.tokoId]
    );
    if (!rows[0]) return req.session.destroy(function () { res.redirect('/login'); });

    req.toko = rows[0];
    req.paket = paketService.status(rows[0]);
    res.locals.toko = rows[0];
    res.locals.paket = req.paket;
    res.locals.isAdmin = paketService.isAdmin(req.session.user);
    // Sesi lama dari akun yang belum verifikasi: tahan di halaman "Verifikasi emailmu dulu" (admin dikecualikan).
    if (!rows[0].email_terverifikasi_at && verifikasiService.wajib() && !res.locals.isAdmin) {
      if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'Verifikasi emailmu dulu.' });
      return res.status(403).render('auth/cek-email', { title: 'Verifikasi email', email: req.session.user.email, baruDaftar: false, pesan: null });
    }
    // Pita pengingat verifikasi hanya muncul kalau pengiriman email aktif.
    res.locals.emailBelumVerif = !rows[0].email_terverifikasi_at && emailService.isEnabled();
    res.locals.currentPath = req.path;
    next();
  }));

  // angka badge di sidebar (stok menipis, pesanan baru, pesanan selesai)
  router.use(async function (req, res, next) {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    try {
      const { rows } = await pool.query(
        `SELECT (SELECT COUNT(*) FROM produk  WHERE toko_id = $1 AND stok <= $2)::int     AS menipis,
                (SELECT COUNT(*) FROM pesanan WHERE toko_id = $1 AND status = 'baru')::int    AS baru,
                (SELECT COUNT(*) FROM pesanan WHERE toko_id = $1 AND status = 'selesai')::int AS selesai`,
        [req.toko.id, req.toko.ambang_stok]
      );
      res.locals.nav = rows[0];
    } catch (err) {
      console.error('[badge sidebar]', err.message);
    }
    next();
  });

  // panggilan AI berbayar per token, jadi dibatasi per user
  var aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 15,
    keyGenerator: function (req) { return 'u' + req.session.user.id; },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Terlalu banyak permintaan ke AI. Tunggu sebentar ya.' },
  });

  // Dashboard
  router.get('/', h(dashboard.beranda));
  router.get('/aktivitas', h(dashboard.aktivitas));

  // Katalog produk
  router.get('/produk', h(produk.index));
  router.get('/produk/kategori', h(produk.kategori));
  router.get('/produk/impor', h(produk.impor));
  router.get('/produk/template.csv', h(produk.template));
  router.post('/produk/kategori', h(produk.tambahKategori));
  router.post('/produk', h(produk.create));
  router.post('/produk/:id(\\d+)', h(produk.update));
  router.post('/produk/:id(\\d+)/hapus', h(produk.remove));

  // Pesanan
  router.get('/pesanan', h(pesanan.index));
  router.get('/pesanan/export', h(pesanan.exportCsv));
  router.post('/pesanan', h(pesanan.create));
  router.post('/pesanan/:id(\\d+)/status', h(pesanan.ubahStatus));
  router.post('/pesanan/:id(\\d+)/bayar', h(pesanan.ubahBayar));
  router.post('/pesanan/:id(\\d+)/resi', h(pesanan.updateResi));

  // Analitik AI
  router.get('/analitik', h(analitik.insight));
  router.post('/analitik/insight', h(analitik.refreshInsight));
  router.get('/analitik/prediksi', h(analitik.prediksi));
  router.get('/analitik/tren', h(analitik.tren));

  // Pengaturan
  router.get('/pengaturan', pengaturan.profil);
  router.post('/pengaturan', h(pengaturan.simpanProfil));
  router.get('/pengaturan/pembayaran', h(pengaturan.pembayaran));
  router.post('/pengaturan/pembayaran', h(pengaturan.simpanPembayaran));
  router.post('/pengaturan/pembayaran/tambah', h(pengaturan.tambahPembayaran));
  router.get('/pengaturan/qris', h(pengaturan.gambarQris));
  router.post('/api/pengaturan/qris', express.raw({ type: ['image/png', 'image/jpeg'], limit: '1mb' }), h(pengaturan.unggahQris));
  router.post('/pengaturan/qris/hapus', h(pengaturan.hapusQris));
  router.get('/langganan/qris', h(pengaturan.gambarQrisLangganan));
  router.post('/api/langganan/bukti', express.raw({ type: ['image/png', 'image/jpeg'], limit: '1mb' }), h(pengaturan.unggahBukti));
  router.post('/langganan/batal', h(pengaturan.batalBayar));
  router.post('/pengaturan/pembayaran/:id(\\d+)/hapus', h(pengaturan.hapusPembayaran));
  router.get('/pengaturan/pengiriman', pengaturan.pengiriman);
  router.get('/pengaturan/paket', h(pengaturan.paket));

  // Admin (hanya email di ADMIN_EMAILS; selain itu dianggap halaman tidak ada)
  var kirimUlangLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 6, standardHeaders: 'draft-7', legacyHeaders: false });
  router.post('/verifikasi-email/kirim-ulang', kirimUlangLimiter, h(auth.kirimUlangVerifikasi));

  router.get('/admin', admin.wajibAdmin, h(admin.index));
  router.post('/admin/toko/:id(\\d+)/premium', admin.wajibAdmin, h(admin.aktifkan));
  router.post('/admin/toko/:id(\\d+)/cabut', admin.wajibAdmin, h(admin.cabut));
  router.post('/admin/toko/:id(\\d+)/reset-password', admin.wajibAdmin, h(admin.linkReset));
  router.post('/admin/toko/:id(\\d+)/verifikasi', admin.wajibAdmin, h(admin.verifikasiManual));
  router.get('/admin/bayar', admin.wajibAdmin, h(bayarAdmin.index));
  router.get('/admin/bayar/:id(\\d+)/bukti', admin.wajibAdmin, h(bayarAdmin.bukti));
  router.post('/admin/bayar/:id(\\d+)/konfirmasi', admin.wajibAdmin, h(bayarAdmin.konfirmasi));
  router.post('/admin/bayar/:id(\\d+)/tolak', admin.wajibAdmin, h(bayarAdmin.tolak));
  router.post('/api/admin/qris-langganan', admin.wajibAdmin, express.raw({ type: ['image/png', 'image/jpeg'], limit: '1mb' }), h(bayarAdmin.unggahQris));
  router.post('/admin/qris-langganan/hapus', admin.wajibAdmin, h(bayarAdmin.hapusQris));
  router.get('/admin/partner', admin.wajibAdmin, h(partnerAdmin.index));
  router.post('/admin/partner', admin.wajibAdmin, h(partnerAdmin.tambah));
  router.post('/admin/partner/:id(\\d+)/aktif', admin.wajibAdmin, h(partnerAdmin.ubahAktif));
  router.post('/admin/partner/:id(\\d+)/cairkan', admin.wajibAdmin, h(partnerAdmin.cairkan));
  router.post('/admin/partner/:id(\\d+)/ganti-link', admin.wajibAdmin, h(partnerAdmin.gantiLink));
  router.post('/admin/partner/:id(\\d+)/putuskan', admin.wajibAdmin, h(partnerAdmin.putuskan));
  router.post('/pengaturan/pengiriman', h(pengaturan.simpanPengiriman));

  // API (dipanggil lewat fetch dari browser)
  router.post('/api/chat', aiLimiter, h(chat.chat));
  router.post('/api/pesanan/ekstrak', aiLimiter, h(pesanan.ekstrak));
  router.post('/api/produk/:id(\\d+)/caption', aiLimiter, h(produk.caption));
  router.post('/api/produk/baca', aiLimiter, h(produk.baca));
  router.post('/api/produk/simpan-banyak', h(produk.simpanBanyak));

  return router;
};
