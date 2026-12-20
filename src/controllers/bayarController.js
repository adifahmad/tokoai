// Admin: konfirmasi pembayaran Premium dari toko, dan atur QRIS TokoAI.
const langgananService = require('../services/langgananService');

exports.index = async (req, res) => {
  const [menunggu, riwayat, qris] = await Promise.all([
    langgananService.daftarMenunggu(), langgananService.riwayat(20), langgananService.infoQris(),
  ]);
  res.render('admin/bayar', {
    title: 'Konfirmasi bayar', section: 'admin', sub: 'bayar', menunggu, riwayat, qris,
    jumlahMenunggu: menunggu.length,
  });
};

exports.bukti = async (req, res, next) => {
  const b = await langgananService.ambilBukti(Number(req.params.id));
  if (!b) return next();
  res.set({ 'Content-Type': b.mime, 'Cache-Control': 'private, no-store' });
  res.send(b.bukti);
};

exports.konfirmasi = async (req, res) => {
  const hasil = await langgananService.konfirmasi(Number(req.params.id), req.session.user.email);
  if (!hasil) {
    req.flash('error', 'Permintaan ini sudah diproses atau tidak ditemukan.');
  } else {
    const sampai = new Date(hasil.toko.premium_sampai).toLocaleDateString('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });
    let pesan = `Premium "${hasil.toko.nama}" aktif sampai ${sampai}. Pembayaran Rp${hasil.jumlah.toLocaleString('id-ID')} dicatat.`;
    if (hasil.bayar.partner_id) pesan += ` Hak partner: Rp${(hasil.bayar.bonus + hasil.bayar.komisi).toLocaleString('id-ID')}.`;
    req.flash('ok', pesan);
  }
  res.redirect('/admin/bayar');
};

exports.tolak = async (req, res) => {
  const alasan = String(req.body.alasan || '').trim().slice(0, 200) || 'Pembayaran belum kami terima.';
  const hasil = await langgananService.tolak(Number(req.params.id), alasan, req.session.user.email);
  req.flash(hasil ? 'ok' : 'error', hasil ? `Permintaan "${hasil.toko}" ditolak. Toko melihat alasannya di halaman Paket.` : 'Permintaan ini sudah diproses atau tidak ditemukan.');
  res.redirect('/admin/bayar');
};

exports.unggahQris = async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Pilih gambar QRIS dulu.' });
  const hasil = await langgananService.simpanQris(req.body);
  if (hasil.error) return res.status(400).json({ error: hasil.error });
  req.flash('ok', 'QRIS TokoAI disimpan. Toko melihatnya di halaman Paket saat akan bayar.');
  res.json({ ok: true });
};

exports.hapusQris = async (req, res) => {
  await langgananService.hapusQris();
  req.flash('ok', 'QRIS TokoAI dihapus.');
  res.redirect('/admin/bayar');
};
