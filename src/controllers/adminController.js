const paketService = require('../services/paketService');
const createError = require('http-errors');
const { query } = require('../config/db');
const resetService = require('../services/resetPasswordService');
const urlAplikasi = require('../utils/urlAplikasi');
const wa = require('../utils/whatsapp');
const partnerService = require('../services/partnerService');
const langgananService = require('../services/langgananService');

// Halaman admin disamarkan sebagai 404 untuk pengguna biasa.
exports.wajibAdmin = (req, res, next) => {
  if (!paketService.isAdmin(req.session.user)) return next(createError(404, 'Halaman tidak ditemukan.'));
  next();
};

exports.index = async (req, res) => {
  const [toko, riwayat, jumlahMenunggu] = await Promise.all([paketService.daftarToko(), paketService.riwayat(15), langgananService.jumlahMenunggu()]);
  const rows = toko.map((t) => ({ ...t, st: paketService.status(t) }));
  // Link reset yang baru dibuat hanya ditampilkan sekali.
  const linkReset = req.session.linkReset || null;
  delete req.session.linkReset;
  res.render('admin/index', {
    title: 'Admin', section: 'admin', sub: 'admin', daftar: rows, riwayat, jumlahMenunggu,
    ringkas: {
      total: rows.length,
      premiumBayar: rows.filter((t) => t.st.premium && t.st.sumber === 'bayar').length,
      masaCoba: rows.filter((t) => t.st.masaCoba).length,
    },
    harga: paketService.cfg.hargaBulanan,
    linkReset,
  });
};

exports.aktifkan = async (req, res) => {
  const hari = Math.min(366, Math.max(1, Number.parseInt(req.body.hari, 10) || 30));
  const catatan = String(req.body.catatan || '').trim().slice(0, 200);
  // Uang yang benar-benar diterima. Kosong = harga bulanan × jumlah bulan; 0 = Premium gratis (tanpa komisi).
  const isian = String(req.body.jumlah ?? '').replace(/\D/g, '');
  const jumlah = isian === '' ? paketService.cfg.hargaBulanan * Math.max(1, Math.round(hari / 30)) : Math.min(100000000, Number(isian));
  const tokoId = Number(req.params.id);
  const hasil = await paketService.aktifkanPremium(tokoId, hari, req.session.user.email, catatan);
  if (!hasil) { req.flash('error', 'Toko tidak ditemukan.'); return res.redirect('/admin'); }
  const sampai = new Date(hasil.premium_sampai).toLocaleDateString('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });
  let pesan = `Premium "${hasil.nama}" aktif sampai ${sampai}.`;
  if (jumlah > 0) {
    const b = await partnerService.catatPembayaran({ tokoId, jumlah, hari, oleh: req.session.user.email, catatan });
    pesan += ` Pembayaran Rp${jumlah.toLocaleString('id-ID')} dicatat.`;
    if (b && b.partner_id) pesan += ` Hak partner: Rp${(b.bonus + b.komisi).toLocaleString('id-ID')}${b.bonus ? ' (termasuk bonus awal)' : ''}.`;
  } else {
    pesan += ' Dicatat sebagai Premium gratis, tanpa pembayaran.';
  }
  req.flash('ok', pesan);
  res.redirect('/admin');
};

exports.cabut = async (req, res) => {
  const hasil = await paketService.cabutPremium(Number(req.params.id), req.session.user.email);
  req.flash(hasil ? 'ok' : 'error', hasil ? `Premium "${hasil.nama}" dicabut, toko kembali ke paket Gratis.` : 'Toko tidak ditemukan.');
  res.redirect('/admin');
};

// Buat link reset password untuk pemilik toko yang lupa password (dikirim admin lewat WhatsApp).
exports.linkReset = async (req, res) => {
  const { rows: [t] } = await query(
    `SELECT t.nama, t.no_wa, t.premium_sumber, u.id AS user_id, u.nama AS pemilik, u.email
       FROM toko t JOIN users u ON u.id = t.user_id WHERE t.id = $1`,
    [Number(req.params.id)]
  );
  if (!t) { req.flash('error', 'Toko tidak ditemukan.'); return res.redirect('/admin'); }
  if (t.premium_sumber === 'demo') { req.flash('error', 'Akun demo tidak perlu direset.'); return res.redirect('/admin'); }
  const base = urlAplikasi(req);
  if (!base) { req.flash('error', 'Isi environment variable APP_URL dulu (alamat situs, mis. https://tokoai-gamma.vercel.app).'); return res.redirect('/admin'); }
  const { token } = await resetService.buatToken(t.user_id, 'admin');
  const url = `${base}/reset-password/${token}`;
  req.session.linkReset = {
    toko: t.nama, email: t.email, url,
    wa: wa.link(t.no_wa, `Halo ${t.pemilik}, ini link untuk membuat password baru akun TokoAI (${t.email}). Berlaku 24 jam dan hanya bisa dipakai sekali:\n${url}`),
  };
  res.redirect('/admin');
};

// Verifikasi email manual, untuk pemilik toko yang tidak menerima email verifikasi.
exports.verifikasiManual = async (req, res) => {
  const { rows: [t] } = await require('../config/db').query('SELECT user_id, nama FROM toko WHERE id = $1', [Number(req.params.id)]);
  if (!t) { req.flash('error', 'Toko tidak ditemukan.'); return res.redirect('/admin'); }
  const u = await require('../services/verifikasiEmailService').verifikasiManual(t.user_id);
  req.flash('ok', `Email ${u.email} (${t.nama}) ditandai terverifikasi. Pemiliknya sekarang bisa masuk.`);
  res.redirect('/admin');
};
