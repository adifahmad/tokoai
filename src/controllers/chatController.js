const chatService = require('../services/ai/chatService');
const paketService = require('../services/paketService');

exports.chat = async (req, res) => {
  const pesan = typeof req.body.pesan === 'string' ? req.body.pesan.trim() : '';
  if (!pesan) return res.status(400).json({ error: 'Pesan kosong.' });
  try {
    await paketService.cekKuotaChat(req.toko);
  } catch (err) {
    if (!(err instanceof paketService.PaketError)) throw err;
    return res.status(err.status).json({ error: err.message, upgrade: !req.paket.premium });
  }
  try {
    const hasil = await chatService.jawab({
      tokoId: req.toko.id,
      namaToko: req.toko.nama,
      pesan,
      riwayat: req.body.riwayat,
    });
    await paketService.catatPakai(req.toko.id, 'chat');
    res.json(hasil);
  } catch (err) {
    if (err.expose) return res.status(err.status || 400).json({ error: err.message });
    // Catat status & kode error dari provider (tanpa isi pesan pengguna) supaya mudah dilacak di log Vercel.
    console.error('[chat]', err.status || '-', err?.error?.error?.code || '-', err.message);
    res.status(502).json({ error: 'Asisten AI sedang tidak bisa dihubungi. Coba lagi sebentar.' });
  }
};
