const llm = require('./groqClient');
const { query } = require('../../config/db');

async function generate(toko, produk) {
  const out = await llm.chatJson([
    {
      role: 'system',
      content: `Kamu copywriter media sosial untuk UMKM Indonesia. Buat 2 caption promosi Instagram yang berbeda gaya
(satu storytelling, satu ajakan langsung). Maks. 2 kalimat + 2-3 hashtag per caption. Jangan mengklaim hal yang
tidak ada di data (mis. bahan, lama pembuatan, diskon). Balas HANYA JSON: {"captions": ["...", "..."]}`,
    },
    {
      role: 'user',
      content: JSON.stringify({
        toko: { nama: toko.nama, kategori_usaha: toko.kategori_usaha, kota: toko.kota },
        produk: { nama: produk.nama, kategori: produk.kategori, harga: Number(produk.harga), deskripsi: produk.deskripsi },
      }),
    },
  ], 500);

  const captions = Array.isArray(out.captions)
    ? out.captions.filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim().slice(0, 500)).slice(0, 2)
    : [];
  if (!captions.length) throw new Error('AI tidak menghasilkan caption yang valid.');

  for (const isi of captions) {
    await query('INSERT INTO produk_caption (produk_id, isi) VALUES ($1, $2)', [produk.id, isi]);
  }
  return captions;
}

async function terbaruUntukToko(tokoId, limit = 4) {
  const { rows } = await query(
    `SELECT c.isi, c.created_at, p.nama AS produk FROM produk_caption c
       JOIN produk p ON p.id = c.produk_id WHERE p.toko_id = $1
      ORDER BY c.created_at DESC LIMIT $2`,
    [tokoId, limit]
  );
  return rows;
}

module.exports = { generate, terbaruUntukToko };
