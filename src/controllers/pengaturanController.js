const tokoService = require('../services/tokoService');
const langgananService = require('../services/langgananService');
const { teks, angka, asArray } = require('../utils/validate');
const paketService = require('../services/paketService');
const wa = require('../utils/whatsapp');
const qrisService = require('../services/qrisService');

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
    no_wa: null,
  };
  const noWa = teks(req.body.no_wa, { maks: 30, label: 'Nomor WhatsApp' }, errors);
  if (noWa) {
    data.no_wa = wa.nomor(noWa);
    if (!data.no_wa) errors.push('Nomor WhatsApp tidak valid. Contoh: 081234567890.');
  }
  if (errors.length) req.flash('error', errors.join(' '));
  else { await tokoService.updateProfil(req.toko.id, data); req.flash('ok', 'Profil toko disimpan.'); }
  res.redirect('/pengaturan');
};

exports.pembayaran = async (req, res) => {
  const [metode, qris] = await Promise.all([tokoService.listPembayaran(req.toko.id), qrisService.info(req.toko.id)]);
  res.render('pengaturan/pembayaran', { ...view('pembayaran', 'Metode Pembayaran'), metode, qris, maks: tokoService.MAKS_METODE });
};

function bacaMetode(nama, detail, keterangan, errors) {
  return {
    nama: teks(nama, { wajib: true, maks: 120, label: 'Nama metode' }, errors),
    detail: teks(detail, { maks: 300, label: 'Detail pembayaran' }, errors) || null,
    keterangan: teks(keterangan, { maks: 200, label: 'Keterangan' }, errors) || null,
  };
}

exports.simpanPembayaran = async (req, res) => {
  const errors = [];
  const ids = asArray(req.body.id).map(Number);
  const nama = asArray(req.body.nama);
  const detail = asArray(req.body.detail);
  const ket = asArray(req.body.keterangan);
  const aktif = new Set(asArray(req.body.aktif).map(Number));
  const rows = ids.filter(Number.isInteger).map((id, i) => ({ id, ...bacaMetode(nama[i], detail[i], ket[i], errors), aktif: aktif.has(id) }));
  if (errors.length) req.flash('error', [...new Set(errors)].join(' '));
  else if (!rows.some((m) => m.aktif)) req.flash('error', 'Aktifkan minimal satu metode pembayaran.');
  else { await tokoService.updatePembayaran(req.toko.id, rows); req.flash('ok', 'Metode pembayaran disimpan.'); }
  res.redirect('/pengaturan/pembayaran');
};

exports.tambahPembayaran = async (req, res) => {
  const errors = [];
  const data = bacaMetode(req.body.nama, req.body.detail, req.body.keterangan, errors);
  if (errors.length) req.flash('error', errors.join(' '));
  else if (await tokoService.tambahPembayaran(req.toko.id, data)) req.flash('ok', `Metode "${data.nama}" ditambahkan.`);
  else req.flash('error', `Maksimal ${tokoService.MAKS_METODE} metode pembayaran.`);
  res.redirect('/pengaturan/pembayaran');
};

exports.hapusPembayaran = async (req, res) => {
  const ok = await tokoService.hapusPembayaran(req.toko.id, Number(req.params.id));
  req.flash(ok ? 'ok' : 'error', ok ? 'Metode pembayaran dihapus.' : 'Metode tidak ditemukan.');
  res.redirect('/pengaturan/pembayaran');
};

exports.pengiriman = (req, res) => res.render('pengaturan/pengiriman', view('pengiriman', 'Pengiriman'));

exports.simpanPengiriman = async (req, res) => {
  const errors = [];
  const data = {
    kurir: teks(req.body.kurir, { maks: 160, label: 'Kurir' }, errors),
    estimasi_kirim: teks(req.body.estimasi_kirim, { maks: 60, label: 'Estimasi kirim' }, errors),
    berat_default: angka(req.body.berat_default, { wajib: true, min: 1, maks: 100000, label: 'Berat default' }, errors),
    ongkir_default: angka(req.body.ongkir_default, { min: 0, maks: 10_000_000, label: 'Ongkir default', def: 0 }, errors),
  };
  if (errors.length) req.flash('error', errors.join(' '));
  else { await tokoService.updatePengiriman(req.toko.id, data); req.flash('ok', 'Pengaturan pengiriman disimpan.'); }
  res.redirect('/pengaturan/pengiriman');
};

exports.paket = async (req, res) => {
  const [pemakaian, permintaan, qrisLangganan] = await Promise.all([
    paketService.ringkasPemakaian(req.toko),
    langgananService.statusToko(req.toko.id),
    langgananService.infoQris(),
  ]);
  const cfg = paketService.cfg;
  const pesanWa = `Halo, saya sudah upload bukti bayar TokoAI Premium.\nToko: ${req.toko.nama} (ID ${req.toko.id})\nEmail: ${req.session.user.email}`;
  res.render('pengaturan/paket', {
    ...view('paket', 'Paket & Langganan'),
    pemakaian, BATAS: cfg.BATAS, harga: cfg.hargaBulanan, infoPembayaran: cfg.infoPembayaran,
    pilihanBayar: langgananService.daftarPilihan(), permintaan, adaQrisLangganan: Boolean(qrisLangganan),
    linkWa: cfg.waAdmin ? `https://wa.me/${cfg.waAdmin}?text=${encodeURIComponent(pesanWa)}` : null,
  });
};

// ---------- Bayar Premium lewat aplikasi ----------
// Body berupa foto bukti bayar mentah (sudah dikompres di browser); lama langganan lewat ?hari=.
exports.unggahBukti = async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Pilih foto bukti bayar dulu.' });
  const hasil = await langgananService.buatPermintaan(req.toko.id, req.query.hari, req.body);
  if (hasil.error) return res.status(400).json({ error: hasil.error });
  req.flash('ok', 'Bukti bayar terkirim. Premium aktif setelah dicek admin, biasanya di hari yang sama.');
  res.json({ ok: true });
};

exports.batalBayar = async (req, res) => {
  const ok = await langgananService.batalkan(req.toko.id);
  req.flash(ok ? 'ok' : 'error', ok ? 'Permintaan dibatalkan. Kamu bisa upload bukti yang baru.' : 'Tidak ada permintaan yang menunggu.');
  res.redirect('/pengaturan/paket');
};

exports.gambarQrisLangganan = async (req, res, next) => {
  const q = await langgananService.ambilQris();
  if (!q) return next();
  res.set({ 'Content-Type': q.mime, 'Cache-Control': 'private, max-age=300' });
  res.send(q.gambar);
};

// ---------- Gambar QRIS ----------
// Body berupa file gambar mentah (bukan JSON), dikirim dari browser setelah dikompres.
exports.unggahQris = async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Pilih gambar QRIS dulu.' });
  const hasil = await qrisService.simpan(req.toko.id, req.body);
  if (hasil.error) return res.status(400).json({ error: hasil.error });
  req.flash('ok', 'Gambar QRIS disimpan. Pembeli akan melihatnya di nota.');
  res.json({ ok: true });
};

exports.hapusQris = async (req, res) => {
  await qrisService.hapus(req.toko.id);
  req.flash('ok', 'Gambar QRIS dihapus.');
  res.redirect('/pengaturan/pembayaran');
};

exports.gambarQris = async (req, res, next) => {
  const q = await qrisService.ambil(req.toko.id);
  if (!q) return next();
  res.set({ 'Content-Type': q.mime, 'Cache-Control': 'private, max-age=300' });
  res.send(q.gambar);
};
