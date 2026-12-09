const chatService = require('../services/ai/chatService');

exports.chat = async (req, res) => {
  const pesan = typeof req.body.pesan === 'string' ? req.body.pesan.trim() : '';
  if (!pesan) return res.status(400).json({ error: 'Pesan kosong.' });
  try {
    const hasil = await chatService.jawab({
      tokoId: req.toko.id,
      namaToko: req.toko.nama,
      pesan,
      riwayat: req.body.riwayat,
    });
    res.json(hasil);
  } catch (err) {
    if (err.expose) return res.status(err.status || 400).json({ error: err.message });
    console.error('[chat]', err.message);
    res.status(502).json({ error: 'Asisten AI sedang tidak bisa dihubungi. Coba lagi sebentar.' });
  }
};
