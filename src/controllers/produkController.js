const produkService = require('../services/produkService');
const tokoService = require('../services/tokoService');
const captionService = require('../services/ai/captionService');
const llm = require('../services/ai/groqClient');
const validate = require('../utils/validate');
const paketService = require('../services/paketService');

exports.index = async (req, res) => {
  const menipis = req.query.filter === 'menipis';
  const kategoriId = Number(req.query.kategori) || null;
  const cari = String(req.query.cari || '').trim().slice(0, 60);
  const [produk, kategori] = await Promise.all([
    produkService.list(req.toko.id, { kategoriId, cari, menipis, ambang: req.toko.ambang_stok }),
    tokoService.listKategori(req.toko.id),
  ]);
  res.render('produk/index', {
    title: 'Katalog Produk', section: 'katalog', sub: menipis ? 'menipis' : 'semua',
    produk, kategori, kategoriId, cari, menipis, aiAktif: llm.isEnabled(),
  });
};

exports.kategori = async (req, res) => {
  const kategori = await tokoService.listKategori(req.toko.id);
  res.render('produk/kategori', { title: 'Kategori', section: 'katalog', sub: 'kategori', kategori });
};

exports.tambahKategori = async (req, res) => {
  const errors = [];
  const nama = validate.teks(req.body.nama, { wajib: true, maks: 60, label: 'Nama kategori' }, errors);
  const warna = /^#[0-9a-fA-F]{6}$/.test(req.body.warna || '') ? req.body.warna : '#C4740F';
  if (errors.length) req.flash('error', errors.join(' '));
  else {
    await tokoService.tambahKategori(req.toko.id, nama, warna);
    req.flash('ok', `Kategori "${nama}" ditambahkan.`);
  }
  res.redirect('/produk/kategori');
};

exports.create = async (req, res) => {
  const { data, errors } = validate.produk(req.body);
  if (errors.length) {
    req.flash('error', errors.join(' '));
    return res.redirect('/produk');
  }
  try {
    await paketService.cekBatasProduk(req.toko);
  } catch (err) {
    if (!(err instanceof paketService.PaketError)) throw err;
    req.flash('error', err.message);
    return res.redirect('/pengaturan/paket');
  }
  await produkService.create(req.toko.id, data);
  req.flash('ok', `Produk "${data.nama}" ditambahkan.`);
  res.redirect('/produk');
};

exports.update = async (req, res) => {
  const { data, errors } = validate.produk(req.body);
  if (errors.length) req.flash('error', errors.join(' '));
  else if (await produkService.update(req.toko.id, Number(req.params.id), data)) req.flash('ok', `Produk "${data.nama}" diperbarui.`);
  else req.flash('error', 'Produk tidak ditemukan.');
  res.redirect('/produk');
};

exports.remove = async (req, res) => {
  const ok = await produkService.remove(req.toko.id, Number(req.params.id));
  req.flash(ok ? 'ok' : 'error', ok ? 'Produk dihapus.' : 'Produk tidak ditemukan.');
  res.redirect('/produk');
};

// JSON: dipanggil lewat fetch dari tombol "Buat caption AI".
exports.caption = async (req, res) => {
  try {
    paketService.wajibPremium(req.toko, 'Caption AI');
  } catch (err) {
    return res.status(err.status).json({ error: err.message, upgrade: true });
  }
  const produk = await produkService.get(req.toko.id, Number(req.params.id));
  if (!produk) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
  const captions = await captionService.generate(req.toko, produk);
  await paketService.catatPakai(req.toko.id, 'caption');
  res.json({ captions });
};
