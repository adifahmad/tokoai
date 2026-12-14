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
  {
    type: 'function',
    function: {
      name: 'ringkasan_hari_ini',
      description: 'Kondisi toko HARI INI (WIB): pesanan & omzet hari ini dibanding kemarin dan rata-rata 7 hari, produk yang terjual hari ini beserta sisa stoknya, pesanan yang perlu diproses/dikirim, dan tagihan belum dibayar. Pakai untuk pertanyaan "hari ini", "gimana toko hari ini", "rekap hari ini".',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'tren_produk',
      description: 'Tren penjualan & pergerakan stok per produk: unit terjual periode ini dibanding periode sebelumnya yang sama panjang (hari=1 berarti hari ini vs kemarin, hari=7 berarti 7 hari terakhir vs 7 hari sebelumnya). Mengembalikan produk yang naik, turun, mulai laku, berhenti laku, beserta sisa stok. Pakai untuk "tren", "produk yang lagi naik", "stok yang paling cepat berkurang".',
      parameters: {
        type: 'object',
        properties: { hari: { type: 'integer', description: 'Panjang periode, 1-30. Default 7.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'penjualan_harian',
      description: 'Omzet dan jumlah pesanan per tanggal untuk N hari terakhir, hari dengan omzet tertinggi/terendah, serta pola hari dalam seminggu (hari apa paling ramai). Pakai untuk grafik/tren omzet harian atau "hari apa paling laku".',
      parameters: {
        type: 'object',
        properties: { hari: { type: 'integer', description: 'Jumlah hari, 3-31. Default 14.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'status_pembayaran',
      description: 'Pesanan yang belum dibayar (jumlah, total tagihan termasuk ongkir, dan daftar yang paling lama menunggu) serta pembayaran lunas 7 hari terakhir. Pakai untuk "siapa yang belum bayar", "piutang", "tagihan".',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pelanggan_teratas',
      description: 'Pelanggan dengan total belanja tertinggi dalam N hari, plus jumlah pelanggan baru vs pelanggan yang order lagi (repeat order).',
      parameters: {
        type: 'object',
        properties: {
          hari: { type: 'integer', description: 'Jumlah hari, 1-90. Default 30.' },
          jumlah: { type: 'integer', description: 'Berapa pelanggan, maks 10' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'penjualan_per_kategori',
      description: 'Omzet dan unit terjual per kategori produk dalam N hari terakhir.',
      parameters: {
        type: 'object',
        properties: { hari: { type: 'integer', description: 'Jumlah hari, 1-90. Default 14.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'produk_tidak_laku',
      description: 'Produk yang masih ada stoknya tapi tidak terjual sama sekali dalam N hari terakhir, diurutkan dari nilai stok (stok x harga) terbesar. Pakai untuk "barang yang numpuk", "produk yang nggak laku", "modal yang mengendap".',
      parameters: {
        type: 'object',
        properties: { hari: { type: 'integer', description: 'Jumlah hari, 7-90. Default 30.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'detail_pesanan',
      description: 'Rincian satu pesanan berdasarkan kodenya (mis. TK-1078): produk, jumlah, status, pembayaran, kurir, resi, catatan.',
      parameters: {
        type: 'object',
        properties: { kode: { type: 'string', description: 'Kode pesanan, mis. "TK-1078" atau "1078"' } },
        required: ['kode'],
      },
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

  async ringkasan_hari_ini(tokoId) {
    const [{ rows: [r] }, { rows: terjual }, perStatus, { rows: [b] }] = await Promise.all([
      query(
        `WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS h),
              x AS (SELECT p.total, (p.created_at AT TIME ZONE 'Asia/Jakarta')::date AS tgl
                      FROM pesanan p WHERE p.toko_id = $1 AND p.status <> 'batal'
                       AND p.created_at >= now() - interval '10 days')
         SELECT COUNT(x.tgl) FILTER (WHERE x.tgl = d.h)::int AS pesanan_hari_ini,
                COALESCE(SUM(x.total) FILTER (WHERE x.tgl = d.h), 0)::bigint AS omzet_hari_ini,
                COUNT(x.tgl) FILTER (WHERE x.tgl = d.h - 1)::int AS pesanan_kemarin,
                COALESCE(SUM(x.total) FILTER (WHERE x.tgl = d.h - 1), 0)::bigint AS omzet_kemarin,
                ROUND(COALESCE(SUM(x.total) FILTER (WHERE x.tgl BETWEEN d.h - 7 AND d.h - 1), 0) / 7.0)::bigint AS rata_7_hari
           FROM d LEFT JOIN x ON true GROUP BY d.h`,
        [tokoId]
      ),
      query(
        `SELECT pr.nama, SUM(i.qty)::int AS terjual, pr.stok AS sisa_stok
           FROM pesanan_item i JOIN pesanan p ON p.id = i.pesanan_id JOIN produk pr ON pr.id = i.produk_id
          WHERE p.toko_id = $1 AND p.status <> 'batal'
            AND (p.created_at AT TIME ZONE 'Asia/Jakarta')::date = (now() AT TIME ZONE 'Asia/Jakarta')::date
          GROUP BY pr.id ORDER BY terjual DESC, pr.nama LIMIT 10`,
        [tokoId]
      ),
      pesanan.hitungPerStatus(tokoId),
      query(
        `SELECT COUNT(*)::int AS n, COALESCE(SUM(total + ongkir), 0)::bigint AS tagihan
           FROM pesanan WHERE toko_id = $1 AND status_bayar = 'belum' AND status <> 'batal'`,
        [tokoId]
      ),
    ]);
    return {
      jam_sekarang_wib: new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }),
      catatan: 'Hari ini belum selesai, jadi angka hari ini wajar lebih kecil dari satu hari penuh.',
      pesanan_hari_ini: r.pesanan_hari_ini,
      omzet_hari_ini: Number(r.omzet_hari_ini),
      pesanan_kemarin: r.pesanan_kemarin,
      omzet_kemarin: Number(r.omzet_kemarin),
      rata_omzet_harian_7_hari: Number(r.rata_7_hari),
      produk_terjual_hari_ini: terjual,
      perlu_diproses: perStatus.baru,
      perlu_dikirim: perStatus.diproses,
      belum_dibayar: { jumlah_pesanan: b.n, total_tagihan: Number(b.tagihan) },
    };
  },

  async tren_produk(tokoId, { hari }) {
    const h = clampInt(hari, 1, 30, 7);
    // Periode berdasarkan tanggal kalender WIB: hari=1 -> hari ini vs kemarin.
    const { rows } = await query(
      `WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS h),
            p AS (SELECT id, (created_at AT TIME ZONE 'Asia/Jakarta')::date AS tgl FROM pesanan
                   WHERE toko_id = $1 AND status <> 'batal' AND created_at >= now() - make_interval(days => $2 * 2 + 1)),
            jual AS (
              SELECT i.produk_id,
                     COALESCE(SUM(i.qty) FILTER (WHERE p.tgl > d.h - $2), 0)::int AS sekarang,
                     COALESCE(SUM(i.qty) FILTER (WHERE p.tgl <= d.h - $2 AND p.tgl > d.h - $2 * 2), 0)::int AS sebelumnya
                FROM pesanan_item i JOIN p ON p.id = i.pesanan_id CROSS JOIN d
               GROUP BY i.produk_id)
       SELECT pr.nama, pr.stok AS sisa_stok, COALESCE(j.sekarang, 0) AS periode_ini, COALESCE(j.sebelumnya, 0) AS periode_sebelumnya
         FROM produk pr LEFT JOIN jual j ON j.produk_id = pr.id
        WHERE pr.toko_id = $1`,
      [tokoId, h]
    );
    const data = rows.map((r) => ({
      ...r,
      selisih: r.periode_ini - r.periode_sebelumnya,
      perubahan_persen: r.periode_sebelumnya > 0
        ? Math.round(((r.periode_ini - r.periode_sebelumnya) / r.periode_sebelumnya) * 100) : null,
    }));
    const lima = (arr) => arr.slice(0, 5);
    return {
      periode: h === 1 ? 'hari ini vs kemarin' : `${h} hari terakhir vs ${h} hari sebelumnya`,
      catatan: 'Stok hanya berkurang lewat pesanan yang tercatat. Riwayat restock tidak disimpan.',
      total_unit_periode_ini: data.reduce((s, r) => s + r.periode_ini, 0),
      total_unit_periode_sebelumnya: data.reduce((s, r) => s + r.periode_sebelumnya, 0),
      naik: lima(data.filter((r) => r.selisih > 0 && r.periode_sebelumnya > 0).sort((a, b) => b.selisih - a.selisih)),
      turun: lima(data.filter((r) => r.selisih < 0 && r.periode_ini > 0).sort((a, b) => a.selisih - b.selisih)),
      mulai_laku: lima(data.filter((r) => r.periode_sebelumnya === 0 && r.periode_ini > 0).sort((a, b) => b.periode_ini - a.periode_ini)),
      berhenti_laku: lima(data.filter((r) => r.periode_sebelumnya > 0 && r.periode_ini === 0).sort((a, b) => b.periode_sebelumnya - a.periode_sebelumnya)),
      stok_paling_banyak_keluar: lima(data.filter((r) => r.periode_ini > 0).sort((a, b) => b.periode_ini - a.periode_ini))
        .map(({ nama, periode_ini, sisa_stok }) => ({ nama, unit_keluar: periode_ini, sisa_stok })),
    };
  },

  async penjualan_harian(tokoId, { hari }) {
    const h = clampInt(hari, 3, 31, 14);
    const [harian, pola] = await Promise.all([analitik.omzetHarian(tokoId, h), analitik.polaHarian(tokoId, 28)]);
    const urut = [...harian].sort((a, b) => b.omzet - a.omzet);
    const total = harian.reduce((s, x) => s + x.omzet, 0);
    return {
      periode_hari: h,
      per_tanggal: harian,
      total_omzet: total,
      rata_omzet_per_hari: Math.round(total / h),
      hari_tanpa_penjualan: harian.filter((x) => x.pesanan === 0).length,
      tertinggi: urut[0] || null,
      terendah: urut[urut.length - 1] || null,
      pola_hari_dalam_seminggu_28_hari: pola,
    };
  },

  async status_pembayaran(tokoId) {
    const [{ rows: [r] }, { rows: lama }] = await Promise.all([
      query(
        `SELECT COUNT(*) FILTER (WHERE status_bayar = 'belum' AND status <> 'batal')::int AS belum,
                COALESCE(SUM(total + ongkir) FILTER (WHERE status_bayar = 'belum' AND status <> 'batal'), 0)::bigint AS tagihan,
                COUNT(*) FILTER (WHERE status_bayar = 'lunas' AND dibayar_at >= now() - interval '7 days')::int AS lunas,
                COALESCE(SUM(total + ongkir) FILTER (WHERE status_bayar = 'lunas' AND dibayar_at >= now() - interval '7 days'), 0)::bigint AS masuk
           FROM pesanan WHERE toko_id = $1`,
        [tokoId]
      ),
      query(
        `SELECT '#' || kode AS kode, nama_pelanggan AS pelanggan, (total + ongkir)::bigint AS tagihan, status,
                ((now() AT TIME ZONE 'Asia/Jakarta')::date - (created_at AT TIME ZONE 'Asia/Jakarta')::date) AS menunggu_hari
           FROM pesanan WHERE toko_id = $1 AND status_bayar = 'belum' AND status <> 'batal'
          ORDER BY created_at LIMIT 5`,
        [tokoId]
      ),
    ]);
    return {
      catatan: 'Status lunas ditandai manual oleh penjual.',
      belum_dibayar: { jumlah_pesanan: r.belum, total_tagihan: Number(r.tagihan) },
      paling_lama_menunggu: lama.map((x) => ({ ...x, tagihan: Number(x.tagihan) })),
      lunas_7_hari: { jumlah_pesanan: r.lunas, uang_masuk: Number(r.masuk) },
    };
  },

  async pelanggan_teratas(tokoId, { hari, jumlah }) {
    const h = clampInt(hari, 1, 90, 30);
    const [{ rows }, { rows: [rep] }] = await Promise.all([
      query(
        `SELECT MIN(nama_pelanggan) AS nama, COUNT(*)::int AS pesanan, SUM(total)::bigint AS total_belanja,
                to_char(MAX(created_at) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS terakhir_order
           FROM pesanan WHERE toko_id = $1 AND status <> 'batal' AND created_at >= now() - make_interval(days => $2)
          GROUP BY lower(trim(nama_pelanggan)) ORDER BY total_belanja DESC LIMIT $3`,
        [tokoId, h, clampInt(jumlah, 1, 10, 5)]
      ),
      query(
        `WITH semua AS (
           SELECT lower(trim(nama_pelanggan)) AS k, MIN(created_at) AS pertama,
                  COUNT(*) FILTER (WHERE created_at >= now() - make_interval(days => $2)) AS di_periode
             FROM pesanan WHERE toko_id = $1 AND status <> 'batal' GROUP BY 1)
         SELECT COUNT(*) FILTER (WHERE di_periode > 0)::int AS pelanggan_aktif,
                COUNT(*) FILTER (WHERE di_periode > 0 AND pertama >= now() - make_interval(days => $2))::int AS pelanggan_baru,
                COUNT(*) FILTER (WHERE di_periode > 0 AND pertama < now() - make_interval(days => $2))::int AS pelanggan_lama_order_lagi,
                COUNT(*) FILTER (WHERE di_periode > 1)::int AS order_lebih_dari_sekali
           FROM semua`,
        [tokoId, h]
      ),
    ]);
    return {
      periode_hari: h,
      catatan: 'Pelanggan dikenali dari nama yang dicatat; nama yang ditulis berbeda dihitung sebagai orang berbeda.',
      teratas: rows.map((x) => ({ ...x, total_belanja: Number(x.total_belanja) })),
      ...rep,
    };
  },

  async penjualan_per_kategori(tokoId, { hari }) {
    const h = clampInt(hari, 1, 90, 14);
    const rows = await analitik.perKategori(tokoId, h);
    return {
      periode_hari: h,
      kategori: rows.map(({ kategori, omzet, qty, jumlah_produk }) => ({ kategori, omzet, unit_terjual: qty, jumlah_produk })),
    };
  },

  async produk_tidak_laku(tokoId, { hari }) {
    const h = clampInt(hari, 7, 90, 30);
    const { rows } = await query(
      `SELECT pr.nama, pr.stok, pr.harga::bigint AS harga, (pr.stok * pr.harga)::bigint AS nilai_stok,
              to_char(MAX(p.created_at) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS terakhir_terjual
         FROM produk pr
         LEFT JOIN pesanan_item i ON i.produk_id = pr.id
         LEFT JOIN pesanan p ON p.id = i.pesanan_id AND p.status <> 'batal'
        WHERE pr.toko_id = $1 AND pr.stok > 0
        GROUP BY pr.id
       HAVING MAX(p.created_at) IS NULL OR MAX(p.created_at) < now() - make_interval(days => $2)
        ORDER BY nilai_stok DESC LIMIT 10`,
      [tokoId, h]
    );
    const produk = rows.map((r) => ({
      ...r, harga: Number(r.harga), nilai_stok: Number(r.nilai_stok), terakhir_terjual: r.terakhir_terjual || 'belum pernah',
    }));
    return { periode_hari: h, jumlah: produk.length, total_nilai_stok: produk.reduce((s, x) => s + x.nilai_stok, 0), produk };
  },

  async detail_pesanan(tokoId, { kode }) {
    const angka = String(kode || '').match(/\d+/);
    if (!angka) return { error: 'Kode pesanan tidak valid.' };
    const { rows: [p] } = await query(
      `SELECT id, kode, nama_pelanggan, total, ongkir, status, status_bayar, metode_bayar, kurir, resi, catatan,
              to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS waktu
         FROM pesanan WHERE toko_id = $1 AND kode = $2`,
      [tokoId, 'TK-' + angka[0]]
    );
    if (!p) return { ditemukan: false, kode_dicari: 'TK-' + angka[0] };
    const { rows: items } = await query(
      'SELECT nama_produk AS produk, qty, harga::bigint AS harga, subtotal::bigint AS subtotal FROM pesanan_item WHERE pesanan_id = $1 ORDER BY id',
      [p.id]
    );
    return {
      ditemukan: true,
      kode: '#' + p.kode, pelanggan: p.nama_pelanggan, waktu: p.waktu,
      status: pesanan.STATUS_LABEL[p.status], pembayaran: p.status_bayar === 'lunas' ? 'Lunas' : 'Belum bayar',
      metode_bayar: p.metode_bayar, kurir: p.kurir, resi: p.resi, catatan: p.catatan,
      items: items.map((x) => ({ ...x, harga: Number(x.harga), subtotal: Number(x.subtotal) })),
      subtotal: Number(p.total), ongkir: Number(p.ongkir), total_bayar: Number(p.total) + Number(p.ongkir),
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
