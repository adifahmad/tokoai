const pesananService = require('../services/pesananService');
const produkService = require('../services/produkService');
const { teks, asArray } = require('../utils/validate');
const { tanggal } = require('../utils/format');
const paketService = require('../services/paketService');
const ekstrakService = require('../services/ai/ekstrakPesananService');

exports.index = async (req, res) => {
  const status = pesananService.STATUS.includes(req.query.status) ? req.query.status : null;
  const [pesanan, perStatus, produk] = await Promise.all([
    pesananService.list(req.toko.id, status),
    pesananService.hitungPerStatus(req.toko.id),
    produkService.list(req.toko.id),
  ]);
  res.render('pesanan/index', {
    title: 'Pesanan', section: 'pesanan', sub: status || 'semua', status, pesanan, perStatus,
    produkTersedia: produk.filter((p) => p.stok > 0),
    STATUS_LABEL: pesananService.STATUS_LABEL, TRANSISI: pesananService.TRANSISI,
  });
};

exports.create = async (req, res) => {
  const errors = [];
  const namaPelanggan = teks(req.body.nama_pelanggan, { wajib: true, maks: 120, label: 'Nama pelanggan' }, errors);
  const kontak = teks(req.body.kontak, { maks: 60, label: 'Kontak' }, errors);
  const catatan = teks(req.body.catatan, { maks: 500, label: 'Catatan' }, errors);
  const produkIds = asArray(req.body.produk_id);
  const qtys = asArray(req.body.qty);
  const items = produkIds.map((id, i) => ({ produkId: id, qty: qtys[i] })).filter((it) => it.produkId);
  if (errors.length) {
    req.flash('error', errors.join(' '));
    return res.redirect('/pesanan');
  }
  try {
    const p = await pesananService.create(req.toko.id, { namaPelanggan, kontak, catatan, items });
    req.flash('ok', `Pesanan #${p.kode} dibuat. Stok produk sudah dikurangi.`);
  } catch (err) {
    if (!(err instanceof pesananService.PesananError)) throw err;
    req.flash('error', err.message);
  }
  res.redirect('/pesanan');
};

exports.ubahStatus = async (req, res) => {
  try {
    await pesananService.ubahStatus(req.toko.id, Number(req.params.id), String(req.body.status || ''));
    req.flash('ok', 'Status pesanan diperbarui.');
  } catch (err) {
    if (!(err instanceof pesananService.PesananError)) throw err;
    req.flash('error', err.message);
  }
  const kembali = pesananService.STATUS.includes(req.body.kembali) ? `/pesanan?status=${req.body.kembali}` : '/pesanan';
  res.redirect(kembali);
};

// Sel yang diawali = + - @ diberi tanda kutip agar tidak dieksekusi sebagai formula di Excel (CSV injection).
function sel(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

exports.exportCsv = async (req, res) => {
  const rows = await pesananService.list(req.toko.id, null);
  const header = ['Order ID', 'Pelanggan', 'Kontak', 'Produk', 'Total', 'Status', 'Tanggal', 'Catatan'];
  const lines = rows.map((o) =>
    [`#${o.kode}`, o.nama_pelanggan, o.kontak, o.produk, Number(o.total), pesananService.STATUS_LABEL[o.status], tanggal(o.created_at), o.catatan]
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
