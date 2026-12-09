const llm = require('./groqClient');
const { query } = require('../../config/db');
const analitik = require('../analitikService');

async function kumpulkanData(tokoId) {
  const [ringkasan, terlaris, prediksi, pola, kategori] = await Promise.all([
    analitik.ringkasan(tokoId, 14),
    analitik.produkTerlaris(tokoId, 14, 5),
    analitik.prediksiStok(tokoId),
    analitik.polaHarian(tokoId, 28),
    analitik.perKategori(tokoId, 14),
  ]);
  return {
    ringkasan_14_hari: {
      omzet: ringkasan.omzet,
      omzet_14_hari_sebelumnya: ringkasan.omzet_sebelum,
      jumlah_pesanan: ringkasan.jumlah_pesanan,
      unit_terjual: ringkasan.terjual,
    },
    produk_terlaris: terlaris,
    risiko_stok: prediksi
      .filter((p) => p.level !== 'aman')
      .map((p) => ({ nama: p.nama, stok: p.stok, estimasi_habis_hari: p.estimasi === null ? null : +p.estimasi.toFixed(1) })),
    omzet_per_hari_dalam_minggu_28_hari: pola,
    per_kategori: kategori,
  };
}

const ATURAN = `Kamu analis bisnis untuk UMKM Indonesia. Berdasarkan data JSON toko, tulis 3-5 insight yang bisa langsung ditindaklanjuti.
Aturan ketat:
- Setiap angka di insight harus ada di data atau hasil hitungan langsung dari data. Jangan mengarang angka.
- Kalau data terlalu sedikit untuk menyimpulkan pola, katakan itu sebagai insight.
- Satu insight = satu temuan + satu saran konkret, maksimal 2 kalimat, Bahasa Indonesia santai.
Balas HANYA JSON: {"insights": ["...", "..."]}`;

async function generate(tokoId) {
  const data = await kumpulkanData(tokoId);
  if (data.ringkasan_14_hari.jumlah_pesanan === 0 && data.produk_terlaris.length === 0) {
    const err = new Error('Belum ada pesanan 14 hari terakhir, jadi belum ada pola yang bisa dianalisis.');
    err.status = 422; err.expose = true;
    throw err;
  }
  const out = await llm.chatJson([
    { role: 'system', content: ATURAN },
    { role: 'user', content: JSON.stringify(data) },
  ]);
  const insights = Array.isArray(out.insights)
    ? out.insights.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim().slice(0, 400)).slice(0, 5)
    : [];
  if (!insights.length) throw new Error('AI tidak menghasilkan insight yang valid.');

  await query('INSERT INTO ai_insight (toko_id, isi, model) VALUES ($1, $2, $3)', [
    tokoId, JSON.stringify({ insights }), llm.model(),
  ]);
  return insights;
}

async function terakhir(tokoId) {
  const { rows } = await query(
    'SELECT isi, model, created_at FROM ai_insight WHERE toko_id=$1 ORDER BY created_at DESC LIMIT 1',
    [tokoId]
  );
  return rows[0] ? { insights: rows[0].isi.insights, model: rows[0].model, created_at: rows[0].created_at } : null;
}

module.exports = { generate, terakhir, kumpulkanData };
