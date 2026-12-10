const paketService = require('../services/paketService');
const createError = require('http-errors');

// Halaman admin disamarkan sebagai 404 untuk pengguna biasa.
exports.wajibAdmin = (req, res, next) => {
  if (!paketService.isAdmin(req.session.user)) return next(createError(404, 'Halaman tidak ditemukan.'));
  next();
};

exports.index = async (req, res) => {
  const [toko, riwayat] = await Promise.all([paketService.daftarToko(), paketService.riwayat(15)]);
  const rows = toko.map((t) => ({ ...t, st: paketService.status(t) }));
  res.render('admin/index', {
    title: 'Admin', section: 'admin', sub: 'admin', daftar: rows, riwayat,
    ringkas: {
      total: rows.length,
      premiumBayar: rows.filter((t) => t.st.premium && t.st.sumber === 'bayar').length,
      masaCoba: rows.filter((t) => t.st.masaCoba).length,
    },
    harga: paketService.cfg.hargaBulanan,
  });
};

exports.aktifkan = async (req, res) => {
  const hari = Math.min(366, Math.max(1, Number.parseInt(req.body.hari, 10) || 30));
  const catatan = String(req.body.catatan || '').trim().slice(0, 200);
  const hasil = await paketService.aktifkanPremium(Number(req.params.id), hari, req.session.user.email, catatan);
  if (hasil) req.flash('ok', `Premium "${hasil.nama}" aktif sampai ${new Date(hasil.premium_sampai).toLocaleDateString('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })}.`);
  else req.flash('error', 'Toko tidak ditemukan.');
  res.redirect('/admin');
};

exports.cabut = async (req, res) => {
  const hasil = await paketService.cabutPremium(Number(req.params.id), req.session.user.email);
  req.flash(hasil ? 'ok' : 'error', hasil ? `Premium "${hasil.nama}" dicabut, toko kembali ke paket Gratis.` : 'Toko tidak ditemukan.');
  res.redirect('/admin');
};
