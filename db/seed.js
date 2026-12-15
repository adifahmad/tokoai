// Data demo "Kriya Nusantara" dengan riwayat pesanan 4 minggu, supaya dashboard & AI punya pola nyata.
// Aman dijalankan ulang: akun demo lama dihapus dulu (cascade).
require('dotenv').config({ quiet: true });
const bcrypt = require('bcrypt');
const { pool, withTransaction } = require('../src/config/db');

const EMAIL = 'demo@tokoai.id';
const PASSWORD = process.env.SEED_PASSWORD || 'demo12345';

const KATEGORI = [['Batik', '#C4740F'], ['Aksesoris', '#6B3F63'], ['Tenun', '#5C7F52'], ['Kerajinan', '#B0552B']];

// [nama, kategori, harga, stok akhir, bobot laku, deskripsi]
const PRODUK = [
  ['Batik Tulis Mega Mendung', 'Batik', 450000, 12, 5, 'Kain batik tulis motif Mega Mendung, katun primissima 2 x 1,15 m, pewarna alami.'],
  ['Tas Rajut Handmade', 'Aksesoris', 185000, 5, 3, 'Tas rajut benang katun, dirajut tangan, ukuran 30 x 25 cm, tali bahu panjang.'],
  ['Kemeja Batik Pria', 'Batik', 275000, 28, 5, 'Kemeja batik cap lengan pendek, katun, tersedia ukuran M-XXL.'],
  ['Anting Perak Bali', 'Aksesoris', 95000, 40, 2, 'Anting perak 925 buatan pengrajin Celuk, Bali.'],
  ['Sarung Tenun Lombok', 'Tenun', 320000, 8, 3, 'Sarung tenun ikat tangan khas Lombok, motif subahnale.'],
  ['Dompet Kulit Asli', 'Aksesoris', 150000, 3, 3, 'Dompet lipat kulit sapi asli, jahit tangan, 6 slot kartu.'],
  ['Selendang Batik Cap', 'Batik', 125000, 22, 4, 'Selendang batik cap bahan sutra ATBM, 200 x 50 cm.'],
  ['Sandal Anyaman Pandan', 'Kerajinan', 85000, 15, 2, 'Sandal anyaman daun pandan, sol karet, nyaman untuk harian.'],
  ['Gelang Manik Etnik', 'Aksesoris', 45000, 60, 3, 'Gelang manik kaca motif etnik Kalimantan, satu ukuran.'],
  ['Blouse Tenun Modern', 'Tenun', 210000, 0, 2, 'Blouse potongan modern dengan aksen kain tenun.'],
];

const PELANGGAN = ['Sari Wulandari', 'Budi Santoso', 'Rina Marlina', 'Ahmad Fauzi', 'Dewi Lestari', 'Eko Prasetyo',
  'Fitri Handayani', 'Galih Nugroho', 'Hana Pertiwi', 'Indra Kurniawan', 'Joko Susilo', 'Kartika Sari', 'Lukman Hakim', 'Maya Anggraini'];

// PRNG deterministik supaya data demo selalu sama.
let seed = 20261125;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pilih = (arr) => arr[Math.floor(rand() * arr.length)];
function pilihBerbobot(items) {
  const total = items.reduce((s, it) => s + it.bobot, 0);
  let r = rand() * total;
  for (const it of items) { if ((r -= it.bobot) <= 0) return it; }
  return items[items.length - 1];
}

(async () => {
  const hash = await bcrypt.hash(PASSWORD, 12);
  await withTransaction(async (c) => {
    await c.query('DELETE FROM users WHERE email = $1', [EMAIL]);
    const { rows: [u] } = await c.query(
      'INSERT INTO users (nama, email, password_hash, email_terverifikasi_at) VALUES ($1,$2,$3, now()) RETURNING id', ['Kriya Nusantara', EMAIL, hash]);
    const { rows: [t] } = await c.query(
      `INSERT INTO toko (user_id, nama, kategori_usaha, kota, deskripsi, ambang_stok, premium_sampai, premium_sumber)
       VALUES ($1,'Kriya Nusantara','Batik & Kerajinan','Yogyakarta',
               'Toko batik & kerajinan tangan asli Yogyakarta, dikelola langsung oleh pengrajin lokal sejak 2019.', 5,
               now() + interval '10 years', 'demo')
       RETURNING id`, [u.id]);
    const tokoId = t.id;

    for (const [n, d, k, a] of [
      ['Transfer BCA', '1234567890 a.n. Kriya Nusantara (contoh)', 'Kirim bukti transfer lewat WhatsApp', true],
      ['QRIS', '', 'Semua e-wallet & m-banking', true],
      ['COD (Bayar di Tempat)', 'Bayar tunai ke kurir', 'Khusus wilayah Yogyakarta', false]]) {
      await c.query('INSERT INTO metode_pembayaran (toko_id, nama, detail, keterangan, aktif) VALUES ($1,$2,$3,$4,$5)', [tokoId, n, d, k, a]);
    }
    await c.query("UPDATE toko SET kurir = 'JNE, J&T, SiCepat, Gosend', ongkir_default = 15000 WHERE id = $1", [tokoId]);

    const katId = {};
    for (const [nama, warna] of KATEGORI) {
      const { rows: [k] } = await c.query('INSERT INTO kategori (toko_id, nama, warna) VALUES ($1,$2,$3) RETURNING id', [tokoId, nama, warna]);
      katId[nama] = k.id;
    }

    const produk = [];
    for (const [i, [nama, kat, harga, stok, bobot, desk]] of PRODUK.entries()) {
      const { rows: [p] } = await c.query(
        `INSERT INTO produk (toko_id, kategori_id, nama, harga, stok, deskripsi, created_at)
         VALUES ($1,$2,$3,$4,$5,$6, now() - make_interval(days => $7)) RETURNING id`,
        [tokoId, katId[kat], nama, harga, stok, desk, 40 - i]);
      produk.push({ id: p.id, nama, harga, bobot });
    }

    // Pesanan 28 hari terakhir. Akhir pekan lebih ramai, dan 14 hari terakhir sedikit lebih ramai dari sebelumnya.
    let kode = 1000;
    for (let hariLalu = 27; hariLalu >= 0; hariLalu--) {
      const tgl = new Date(Date.now() - hariLalu * 86400000);
      const dow = tgl.getDay();
      const akhirPekan = dow === 0 || dow === 6;
      let jumlah = Math.floor(rand() * 2) + (akhirPekan ? 3 : 1) + (hariLalu < 14 ? 1 : 0);
      for (let n = 0; n < jumlah; n++) {
        const items = new Map();
        const jenis = rand() < 0.25 ? 2 : 1;
        for (let j = 0; j < jenis; j++) {
          const p = pilihBerbobot(produk);
          items.set(p, (items.get(p) || 0) + (rand() < 0.2 ? 2 : 1));
        }
        let status = 'selesai';
        if (rand() < 0.06) status = 'batal';
        else if (hariLalu === 0) status = n < 2 ? 'baru' : 'diproses';
        else if (hariLalu === 1) status = pilih(['diproses', 'dikirim']);
        else if (hariLalu <= 3) status = pilih(['dikirim', 'selesai']);

        const total = [...items].reduce((s, [p, q]) => s + p.harga * q, 0);
        const jam = 8 + Math.floor(rand() * 13);
        const waktu = new Date(tgl);
        waktu.setHours(jam, Math.floor(rand() * 60), 0, 0);
        if (waktu > new Date()) waktu.setTime(Date.now() - Math.floor(rand() * 3) * 3600000 - 600000);

        kode += 1;
        const nama = pilih(PELANGGAN);
        const { rows: [ps] } = await c.query(
          `INSERT INTO pesanan (toko_id, kode, nama_pelanggan, kontak, total, status, created_at,
                                ongkir, metode_bayar, status_bayar, dibayar_at, kurir, resi)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [tokoId, `TK-${kode}`, nama, '08' + String(Math.floor(rand() * 1e10)).padStart(10, '0'), total, status, waktu,
           [9000, 12000, 15000, 18000, 22000][Math.floor(rand() * 5)], rand() < 0.7 ? 'Transfer BCA' : 'QRIS',
           status === 'baru' || status === 'batal' ? 'belum' : 'lunas', status === 'baru' || status === 'batal' ? null : waktu,
           ['dikirim', 'selesai'].includes(status) ? pilih(['JNE', 'J&T', 'SiCepat']) : null,
           ['dikirim', 'selesai'].includes(status) ? 'JP' + String(Math.floor(rand() * 1e10)).padStart(10, '0') : null]);
        for (const [p, q] of items) {
          await c.query(
            `INSERT INTO pesanan_item (pesanan_id, produk_id, nama_produk, harga, qty, subtotal) VALUES ($1,$2,$3,$4,$5,$6)`,
            [ps.id, p.id, p.nama, p.harga, q, p.harga * q]);
        }
      }
    }

    const aktivitas = [
      ['🏷️', 'Produk "Blouse Tenun Modern" kehabisan stok', 26 * 60],
      ['⚠️', 'Stok Dompet Kulit Asli tersisa 3 unit', 5 * 60],
      ['📦', 'Pesanan dikirim via JNE', 120],
      ['🛒', 'Pesanan baru masuk dari Instagram', 12],
    ];
    for (const [ikon, teks, menitLalu] of aktivitas) {
      await c.query(`INSERT INTO aktivitas (toko_id, ikon, teks, created_at) VALUES ($1,$2,$3, now() - make_interval(mins => $4))`,
        [tokoId, ikon, teks, menitLalu]);
    }
  });
  console.log(`Data demo siap. Login: ${EMAIL} / (nilai SEED_PASSWORD)`);
  await pool.end();
})().catch(async (err) => {
  console.error('Seed gagal:', err.message);
  await pool.end();
  process.exit(1);
});
