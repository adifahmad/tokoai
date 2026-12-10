const tokoService = require('../services/tokoService');
const { teks, angka, asArray } = require('../utils/validate');
const paketService = require('../services/paketService');

const view = (sub, title) => ({ section: 'pengaturan', sub, title });

exports.profil = (req, res) => res.render('pengaturan/profil', view('profil', 'Profil Toko'));

exports.simpanProfil = async (req, res) => {
  const errors = [];
  const data = {
    nama: teks(req.body.nama, { wajib: true, maks: 120, label: 'Nama toko' }, errors),
    kategori_usaha: teks(req.body.kategori_usaha, { maks: 120, label: 'Kategori usaha' }, errors) || null,
    kota: teks(req.body.kota, { maks: 80, label: 'Kota' }, errors) || null,
    deskripsi: teks(req.body.deskripsi, { maks: 1000, label: 'Deskripsi' }, errors) || null,
    ambang_stok: angka(req.body.ambang_stok, { wajib: true, min: 0, maks: 1000, label: 'Ambang stok' }, errors),
  };
  if (errors.length) req.flash('error', errors.join(' '));
  else { await tokoService.updateProfil(req.toko.id, data); req.flash('ok', 'Profil toko disimpan.'); }
  res.redirect('/pengaturan');
};

exports.pembayaran = async (req, res) => {
  const metode = await tokoService.listPembayaran(req.toko.id);
  res.render('pengaturan/pembayaran', { ...view('pembayaran', 'Metode Pembayaran'), metode });
};

exports.simpanPembayaran = async (req, res) => {
  const ids = asArray(req.body.aktif).map(Number).filter(Number.isInteger);
  await tokoService.updatePembayaran(req.toko.id, ids);
  req.flash('ok', 'Metode pembayaran disimpan.');
  res.redirect('/pengaturan/pembayaran');
};

exports.pengiriman = (req, res) => res.render('pengaturan/pengiriman', view('pengiriman', 'Pengiriman'));

exports.simpanPengiriman = async (req, res) => {
  const errors = [];
  const data = {
    kurir: teks(req.body.kurir, { maks: 160, label: 'Kurir' }, errors),
    estimasi_kirim: teks(req.body.estimasi_kirim, { maks: 60, label: 'Estimasi kirim' }, errors),
    berat_default: angka(req.body.berat_default, { wajib: true, min: 1, maks: 100000, label: 'Berat default' }, errors),
  };
  if (errors.length) req.flash('error', errors.join(' '));
  else { await tokoService.updatePengiriman(req.toko.id, data); req.flash('ok', 'Pengaturan pengiriman disimpan.'); }
  res.redirect('/pengaturan/pengiriman');
};

exports.paket = async (req, res) => {
  const pemakaian = await paketService.ringkasPemakaian(req.toko);
  const cfg = paketService.cfg;
  const pesanWa = `Halo, saya mau upgrade TokoAI Premium.\nToko: ${req.toko.nama} (ID ${req.toko.id})\nEmail: ${req.session.user.email}`;
  res.render('pengaturan/paket', {
    ...view('paket', 'Paket & Langganan'),
    pemakaian, BATAS: cfg.BATAS, harga: cfg.hargaBulanan, infoPembayaran: cfg.infoPembayaran,
    linkWa: cfg.waAdmin ? `https://wa.me/${cfg.waAdmin}?text=${encodeURIComponent(pesanWa)}` : null,
  });
};
