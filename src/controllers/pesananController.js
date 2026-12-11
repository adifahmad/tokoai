const pesananService = require('../services/pesananService');
const produkService = require('../services/produkService');
const { teks, angka, asArray } = require('../utils/validate');
const tokoService = require('../services/tokoService');
const pesanWa = require('../utils/pesanWa');
const { tanggal } = require('../utils/format');
const paketService = require('../services/paketService');
const ekstrakService = require('../services/ai/ekstrakPesananService');

const urlNota = (req, token) => `${req.protocol}://${req.get('host')}/nota/${token}`;
const daftarKurir = (toko) => String(toko.kurir || '').split(',').map((k) => k.trim()).filter(Boolean);

exports.index = async (req, res) => {
  const status = pesananService.STATUS.includes(req.query.status) ? req.query.status : null;
  const belumBayar = req.query.bayar === 'belum';
  const [pesanan, perStatus, produk, metode] = await Promise.all([
    pesananService.list(req.toko.id, status, { belumBayar }),
    pesananService.hitungPerStatus(req.toko.id),
    produkService.list(req.toko.id),
    tokoService.listPembayaran(req.toko.id, { hanyaAktif: true }),
  ]);
  pesanan.forEach((o) => {
    const link = urlNota(req, o.token);
    o.linkNota = link;
    o.waTagih = o.status !== 'batal' && o.status_bayar === 'belum' ? pesanWa.tagihan(req.toko, o, metode, link) : null;
    o.waResi = o.status === 'dikirim' ? pesanWa.resi(req.toko, o, link) : null;
    o.adaWa = !!require('../utils/whatsapp').nomor(o.kontak);
  });
  res.render('pesanan/index', {
    title: 'Pesanan', section: 'pesanan', sub: belumBayar ? 'belum-bayar' : status || 'semua', status, belumBayar, pesanan, perStatus,
    produkTersedia: produk.filter((p) => p.stok > 0), metode, kurirList: daftarKurir(req.toko),
    STATUS_LABEL: pesananService.STATUS_LABEL, TRANSISI: pesananService.TRANSISI,
  });
};

exports.create = async (req, res) => {
  const errors = [];
  const namaPelanggan = teks(req.body.nama_pelanggan, { wajib: true, maks: 120, label: 'Nama pelanggan' }, errors);
  const kontak = teks(req.body.kontak, { maks: 60, label: 'Kontak' }, errors);
  const catatan = teks(req.body.catatan, { maks: 500, label: 'Catatan' }, errors);
  const ongkir = angka(req.body.ongkir, { min: 0, maks: 10_000_000, label: 'Ongkir', def: 0 }, errors);
  const kurir = teks(req.body.kurir, { maks: 60, label: 'Kurir' }, errors) || null;
  const metodeBayar = Number(req.body.metode_bayar) || null;
  const produkIds = asArray(req.body.produk_id);
  const qtys = asArray(req.body.qty);
  const items = produkIds.map((id, i) => ({ produkId: id, qty: qtys[i] })).filter((it) => it.produkId);
  if (errors.length) {
    req.flash('error', errors.join(' '));
    return res.redirect('/pesanan');
  }
  try {
    const p = await pesananService.create(req.toko.id, { namaPelanggan, kontak, catatan, items, ongkir, kurir, metodeBayar });
    req.flash('ok', `Pesanan #${p.kode} dibuat. Stok produk sudah dikurangi.`);
  } catch (err) {
    if (!(err instanceof pesananService.PesananError)) throw err;
    req.flash('error', err.message);
  }
  res.redirect('/pesanan');
};

exports.ubahStatus = async (req, res) => {
  try {
    const errors = [];
    const kirim = {
      kurir: teks(req.body.kurir, { maks: 60, label: 'Kurir' }, errors) || null,
      resi: teks(req.body.resi, { maks: 60, label: 'Nomor resi' }, errors) || null,
    };
    if (errors.length) throw new pesananService.PesananError(errors.join(' '));
    await pesananService.ubahStatus(req.toko.id, Number(req.params.id), String(req.body.status || ''), kirim);
    req.flash('ok', 'Status pesanan diperbarui.');
  } catch (err) {
    if (!(err instanceof pesananService.PesananError)) throw err;
    req.flash('error', err.message);
  }
  res.redirect(kembaliKe(req));
};

const kembaliKe = (req) => {
  if (req.body.kembali === 'belum-bayar') return '/pesanan?bayar=belum';
  return pesananService.STATUS.includes(req.body.kembali) ? `/pesanan?status=${req.body.kembali}` : '/pesanan';
};

exports.ubahBayar = async (req, res) => {
  try {
    const lunas = req.body.lunas === '1';
    const p = await pesananService.ubahBayar(req.toko.id, Number(req.params.id), lunas);
    req.flash('ok', lunas ? `Pesanan #${p.kode} ditandai lunas.` : `Pesanan #${p.kode} ditandai belum bayar.`);
  } catch (err) {
    if (!(err instanceof pesananService.PesananError)) throw err;
    req.flash('error', err.message);
  }
  res.redirect(kembaliKe(req));
};

exports.updateResi = async (req, res) => {
  const errors = [];
  const data = {
    kurir: teks(req.body.kurir, { maks: 60, label: 'Kurir' }, errors) || null,
    resi: teks(req.body.resi, { maks: 60, label: 'Nomor resi' }, errors) || null,
  };
  try {
    if (errors.length) throw new pesananService.PesananError(errors.join(' '));
    await pesananService.updateResi(req.toko.id, Number(req.params.id), data);
    req.flash('ok', 'Data pengiriman disimpan.');
  } catch (err) {
    if (!(err instanceof pesananService.PesananError)) throw err;
    req.flash('error', err.message);
  }
  res.redirect(kembaliKe(req));
};

// Halaman nota publik untuk pembeli (tanpa login).
exports.nota = async (req, res, next) => {
  const data = await pesananService.nota(req.params.token);
  if (!data) return next(require('http-errors')(404, 'Nota tidak ditemukan. Periksa lagi link dari penjual.'));
  const p = data.pesanan;
  const pesanKonfirmasi = `Halo ${p.toko_nama}, saya ${p.nama_pelanggan} mau konfirmasi pembayaran pesanan #${p.kode}.`;
  res.set('X-Robots-Tag', 'noindex');
  res.render('nota', {
    title: `Nota #${p.kode}`, ...data, STATUS_LABEL: pesananService.STATUS_LABEL,
    waToko: require('../utils/whatsapp').link(p.toko_wa, pesanKonfirmasi),
  });
};

exports.qrisNota = async (req, res, next) => {
  const q = await pesananService.qrisNota(req.params.token);
  if (!q) return next(require('http-errors')(404, 'Gambar QRIS tidak ditemukan.'));
  res.set({ 'Content-Type': q.mime, 'Cache-Control': 'public, max-age=300', 'X-Robots-Tag': 'noindex' });
  res.send(q.gambar);
};

// Sel yang diawali = + - @ diberi tanda kutip agar tidak dieksekusi sebagai formula di Excel (CSV injection).
function sel(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

exports.exportCsv = async (req, res) => {
  const rows = await pesananService.list(req.toko.id, null);
  const header = ['Order ID', 'Pelanggan', 'Kontak', 'Produk', 'Subtotal', 'Ongkir', 'Total Bayar', 'Pembayaran', 'Metode',
    'Status', 'Kurir', 'Resi', 'Tanggal', 'Catatan'];
  const lines = rows.map((o) =>
    [`#${o.kode}`, o.nama_pelanggan, o.kontak, o.produk, Number(o.total), Number(o.ongkir), Number(o.total) + Number(o.ongkir),
      o.status_bayar === 'lunas' ? 'Lunas' : 'Belum bayar', o.metode_bayar, pesananService.STATUS_LABEL[o.status],
      o.kurir, o.resi, tanggal(o.created_at), o.catatan]
      .map(sel).join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="pesanan-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + [header.map(sel).join(','), ...lines].join('\r\n'));
};

// JSON: isi formulir pesanan dari teks chat. Tidak menyimpan apa pun.
exports.ekstrak = async (req, res) => {
  const teksChat = typeof req.body.teks === 'string' ? req.body.teks.trim() : '';
  if (teksChat.length < 5) return res.status(400).json({ error: 'Tempel dulu teks chat pesanannya.' });
  if (teksChat.length > 2000) return res.status(400).json({ error: 'Teks chat terlalu panjang (maks. 2.000 karakter).' });
  try {
    await paketService.cekKuotaEkstrak(req.toko);
  } catch (err) {
    if (!(err instanceof paketService.PaketError)) throw err;
    return res.status(err.status).json({ error: err.message, upgrade: !req.paket.premium });
  }
  try {
    const hasil = await ekstrakService.ekstrak(req.toko.id, teksChat);
    await paketService.catatPakai(req.toko.id, 'ekstrak');
    res.json(hasil);
  } catch (err) {
    if (err.expose) return res.status(err.status || 400).json({ error: err.message });
    console.error('[ekstrak]', err.status || '-', err?.error?.error?.code || '-', err.message);
    res.status(502).json({ error: 'AI sedang tidak bisa membaca chat. Coba lagi sebentar, atau isi manual.' });
  }
};
