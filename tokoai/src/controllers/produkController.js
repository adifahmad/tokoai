const produkService = require('../services/produkService');
const tokoService = require('../services/tokoService');
const captionService = require('../services/ai/captionService');
const llm = require('../services/ai/groqClient');
const validate = require('../utils/validate');
const paketService = require('../services/paketService');
const imporService = require('../services/imporProdukService');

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

// ---------- Tambah banyak produk sekaligus ----------
exports.impor = async (req, res) => {
  const [kategori, sisaSlot] = await Promise.all([
    tokoService.listKategori(req.toko.id),
    paketService.sisaSlotProduk(req.toko),
  ]);
  res.render('produk/impor', {
    title: 'Tambah Banyak Produk', section: 'katalog', sub: 'impor',
    kategori, sisaSlot, aiAktif: llm.isEnabled(), maks: imporService.MAKS_PRODUK,
  });
};

// Template CSV untuk diisi di Excel / Google Sheets.
exports.template = (req, res) => {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="template-produk-tokoai.csv"');
  res.send('\uFEFFNama;Harga;Stok;Kategori\r\nKaos Polos Hitam;75000;20;Pakaian\r\nTote Bag Kanvas;45000;12;Tas\r\n');
};

// JSON: baca teks yang ditempel jadi daftar produk (belum disimpan).
exports.baca = async (req, res) => {
  const teks = typeof req.body.teks === 'string' ? req.body.teks.trim() : '';
  if (teks.length < 3) return res.status(400).json({ error: 'Tempel dulu daftar produknya.' });
  if (teks.length > 20000) return res.status(400).json({ error: 'Teks terlalu panjang (maks. 20.000 karakter). Bagi jadi beberapa kali.' });

  // Teks bebas dibaca AI dan memakai kuota "isi otomatis". Format tabel gratis tanpa kuota.
  let aiBoleh = llm.isEnabled();
  let alasanAi = null;
  if (aiBoleh) {
    try { await paketService.cekKuotaEkstrak(req.toko); } catch (err) {
      if (!(err instanceof paketService.PaketError)) throw err;
      aiBoleh = false; alasanAi = err.message;
    }
  }
  try {
    const hasil = await imporService.baca(req.toko.id, teks, { aiBoleh });
    if (hasil.sumber === 'ai') await paketService.catatPakai(req.toko.id, 'ekstrak');
    res.json({ ...hasil, sisaSlot: await paketService.sisaSlotProduk(req.toko) });
  } catch (err) {
    if (err.expose) return res.status(err.status || 400).json({ error: alasanAi ? `${err.message} (${alasanAi})` : err.message });
    console.error('[impor-produk]', err.status || '-', err?.error?.error?.code || '-', err.message);
    res.status(502).json({ error: 'AI sedang tidak bisa membaca daftar. Coba lagi sebentar, atau pakai format tabel.' });
  }
};

// JSON: simpan produk yang sudah dicek penjual.
exports.simpanBanyak = async (req, res) => {
  const masuk = Array.isArray(req.body.produk) ? req.body.produk : [];
  if (!masuk.length) return res.status(400).json({ error: 'Pilih minimal satu produk untuk disimpan.' });
  if (masuk.length > imporService.MAKS_PRODUK) {
    return res.status(400).json({ error: `Maksimal ${imporService.MAKS_PRODUK} produk sekali simpan.` });
  }
  const items = masuk.map(imporService.rapikan);
  const salah = items.findIndex((p) => !p.nama || p.harga === null);
  if (salah >= 0) {
    return res.status(400).json({ error: `Baris ${salah + 1}: nama dan harga wajib diisi dengan benar.` });
  }
  const sisa = await paketService.sisaSlotProduk(req.toko);
  if (sisa !== null && items.length > sisa) {
    return res.status(403).json({
      upgrade: true,
      error: sisa === 0
        ? 'Katalog paket Gratis sudah penuh. Upgrade ke Premium untuk menambah produk tanpa batas.'
        : `Paket Gratis hanya bisa menambah ${sisa} produk lagi. Kurangi pilihan, atau upgrade ke Premium.`,
    });
  }
  const jumlah = await imporService.simpan(req.toko.id, items);
  req.flash('ok', `${jumlah} produk ditambahkan ke katalog.`);
  res.json({ jumlah });
};
