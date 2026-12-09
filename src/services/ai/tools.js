/**
 * Tool yang boleh dipanggil model saat chat.
 * Penting: tokoId TIDAK pernah berasal dari model. Selalu diambil dari sesi login di server,
 * jadi model tidak bisa membaca data toko lain walaupun diminta lewat prompt.
 */
const { query } = require('../../config/db');
const analitik = require('../analitikService');
const pesanan = require('../pesananService');

const clampInt = (v, min, max, def) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

const definisi = [
  {
    type: 'function',
    function: {
      name: 'cari_produk',
      description: 'Cari produk berdasarkan sebagian nama. Mengembalikan stok, harga, dan kategori.',
      parameters: {
        type: 'object',
        properties: { kata_kunci: { type: 'string', description: 'Sebagian nama produk, mis. "batik" atau "dompet"' } },
        required: ['kata_kunci'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'stok_menipis',
      description: 'Daftar produk yang stoknya di bawah/sama dengan ambang batas toko, termasuk yang habis.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ringkasan_omzet',
      description: 'Omzet, jumlah pesanan, dan unit terjual dalam N hari terakhir, plus perbandingan dengan periode sebelumnya.',
      parameters: {
        type: 'object',
        properties: { hari: { type: 'integer', description: 'Jumlah hari ke belakang, 1-90. Hari ini saja = 1.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ringkasan_pesanan',
      description: 'Jumlah pesanan per status (baru, diproses, dikirim, selesai, batal) dan 5 pesanan terbaru untuk status tertentu.',
      parameters: {
        type: 'object',
        properties: { status: { type: 'string', enum: ['baru', 'diproses', 'dikirim', 'selesai', 'batal'] } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'produk_terlaris',
      description: 'Produk dengan omzet tertinggi dalam N hari terakhir.',
      parameters: {
        type: 'object',
        properties: { hari: { type: 'integer' }, jumlah: { type: 'integer', description: 'Berapa produk, maks 10' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'prediksi_stok',
      description: 'Perkiraan berapa hari lagi stok tiap produk habis, berdasarkan kecepatan jual 14 hari terakhir.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

const eksekutor = {
  async cari_produk(tokoId, { kata_kunci }) {
    const kunci = String(kata_kunci || '').slice(0, 60);
    const { rows } = await query(
      `SELECT p.nama, p.stok, p.harga::bigint AS harga, k.nama AS kategori
         FROM produk p LEFT JOIN kategori k ON k.id = p.kategori_id
        WHERE p.toko_id = $1 AND p.nama ILIKE $2 ORDER BY p.nama LIMIT 10`,
      [tokoId, `%${kunci}%`]
    );
    return { hasil: rows.map((r) => ({ ...r, harga: Number(r.harga) })), jumlah: rows.length };
  },

  async stok_menipis(tokoId) {
    const { rows } = await query(
      `SELECT p.nama, p.stok, t.ambang_stok FROM produk p JOIN toko t ON t.id = p.toko_id
        WHERE p.toko_id = $1 AND p.stok <= t.ambang_stok ORDER BY p.stok, p.nama`,
      [tokoId]
    );
    return { ambang: rows[0]?.ambang_stok ?? null, produk: rows.map(({ nama, stok }) => ({ nama, stok })) };
  },

  async ringkasan_omzet(tokoId, { hari }) {
    const r = await analitik.ringkasan(tokoId, clampInt(hari, 1, 90, 14));
    return {
      periode_hari: r.hari,
      omzet: r.omzet,
      omzet_periode_sebelumnya: r.omzet_sebelum,
      perubahan_persen: r.perubahan === null ? null : Math.round(r.perubahan * 10) / 10,
      jumlah_pesanan: r.jumlah_pesanan,
      unit_terjual: r.terjual,
    };
  },

  async ringkasan_pesanan(tokoId, { status }) {
    const perStatus = await pesanan.hitungPerStatus(tokoId);
    const out = { per_status: perStatus };
    if (status && pesanan.STATUS.includes(status)) {
      const list = await pesanan.list(tokoId, status);
      out.terbaru = list.slice(0, 5).map((p) => ({
        kode: '#' + p.kode, pelanggan: p.nama_pelanggan, produk: p.produk, total: Number(p.total),
      }));
    }
    return out;
  },

  async produk_terlaris(tokoId, { hari, jumlah }) {
    const h = clampInt(hari, 1, 90, 14);
    return { periode_hari: h, produk: await analitik.produkTerlaris(tokoId, h, clampInt(jumlah, 1, 10, 5)) };
  },

  async prediksi_stok(tokoId) {
    const rows = await analitik.prediksiStok(tokoId);
    return {
      metode: 'stok / rata-rata unit terjual per hari (14 hari terakhir)',
      produk: rows.slice(0, 10).map((r) => ({
        nama: r.nama,
        stok: r.stok,
        terjual_per_hari: Math.round(r.kecepatan * 100) / 100,
        estimasi_habis_hari: r.estimasi === null ? null : Math.round(r.estimasi * 10) / 10,
        rekomendasi: r.rekomendasi,
      })),
    };
  },
};

async function jalankan(tokoId, nama, argsJson) {
  const fn = eksekutor[nama];
  if (!fn) return { error: `Tool ${nama} tidak dikenal.` };
  let args = {};
  try { args = argsJson ? JSON.parse(argsJson) : {}; } catch { return { error: 'Argumen tool tidak valid.' }; }
  return fn(tokoId, args || {});
}

module.exports = { definisi, jalankan };
