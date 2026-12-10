const analitik = require('../services/analitikService');
const insightService = require('../services/ai/insightService');
const captionService = require('../services/ai/captionService');
const llm = require('../services/ai/groqClient');
const paketService = require('../services/paketService');

exports.insight = async (req, res) => {
  const tokoId = req.toko.id;
  const [insight, prediksi, captions] = await Promise.all([
    insightService.terakhir(tokoId),
    analitik.prediksiStok(tokoId),
    captionService.terbaruUntukToko(tokoId, 4),
  ]);
  res.render('analitik/insight', {
    title: 'Analitik AI', section: 'analitik', sub: 'insight',
    insight, prediksi: prediksi.slice(0, 5), captions, aiAktif: llm.isEnabled(),
  });
};

exports.refreshInsight = async (req, res) => {
  try {
    paketService.wajibPremium(req.toko, 'Insight AI');
    await insightService.generate(req.toko.id);
    await paketService.catatPakai(req.toko.id, 'insight');
    req.flash('ok', 'Insight baru berhasil dibuat dari data terbaru.');
  } catch (err) {
    if (!err.expose) console.error('[insight]', err.message);
    req.flash('error', err.expose ? err.message : 'Gagal membuat insight. Coba lagi beberapa saat.');
  }
  res.redirect('/analitik');
};

exports.prediksi = async (req, res) => {
  const prediksi = await analitik.prediksiStok(req.toko.id);
  res.render('analitik/prediksi', { title: 'Prediksi Stok', section: 'analitik', sub: 'prediksi', prediksi });
};

exports.tren = async (req, res) => {
  const [tren, kategori] = await Promise.all([analitik.tren(req.toko.id), analitik.perKategori(req.toko.id)]);
  res.render('analitik/tren', { title: 'Tren Produk', section: 'analitik', sub: 'tren', tren, kategori });
};
