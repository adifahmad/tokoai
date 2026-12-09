// Semua angka dihitung dari data transaksi nyata (pesanan non-batal), bukan nilai acak.
const { query } = require('../config/db');

const VALID = `p.status <> 'batal'`;

async function ringkasan(tokoId, hari = 14) {
  const { rows: [r] } = await query(
    `WITH t AS (SELECT ambang_stok FROM toko WHERE id = $1)
     SELECT
       COALESCE(SUM(p.total) FILTER (WHERE p.created_at >= now() - make_interval(days => $2)), 0)::bigint AS omzet,
       COALESCE(SUM(p.total) FILTER (WHERE p.created_at <  now() - make_interval(days => $2)
                                       AND p.created_at >= now() - make_interval(days => $2 * 2)), 0)::bigint AS omzet_sebelum,
       (SELECT COUNT(*) FROM pesanan WHERE toko_id = $1 AND status = 'baru')::int AS pesanan_baru,
       (SELECT COUNT(*) FROM produk, t WHERE toko_id = $1 AND stok <= t.ambang_stok)::int AS stok_menipis,
       (SELECT COALESCE(SUM(i.qty), 0) FROM pesanan_item i JOIN pesanan p2 ON p2.id = i.pesanan_id
         WHERE p2.toko_id = $1 AND p2.status <> 'batal' AND p2.created_at >= now() - make_interval(days => $2))::int AS terjual,
       COUNT(*) FILTER (WHERE p.created_at >= now() - make_interval(days => $2))::int AS jumlah_pesanan
     FROM pesanan p WHERE p.toko_id = $1 AND ${VALID}`,
    [tokoId, hari]
  );
  const omzet = Number(r.omzet);
  const sebelum = Number(r.omzet_sebelum);
  return {
    ...r,
    omzet,
    omzet_sebelum: sebelum,
    perubahan: sebelum > 0 ? ((omzet - sebelum) / sebelum) * 100 : null,
    hari,
  };
}

async function produkTerlaris(tokoId, hari = 14, limit = 4) {
  const { rows } = await query(
    `SELECT i.nama_produk AS nama, SUM(i.subtotal)::bigint AS omzet, SUM(i.qty)::int AS qty
       FROM pesanan_item i JOIN pesanan p ON p.id = i.pesanan_id
      WHERE p.toko_id = $1 AND ${VALID} AND p.created_at >= now() - make_interval(days => $2)
      GROUP BY i.nama_produk ORDER BY omzet DESC LIMIT $3`,
    [tokoId, hari, limit]
  );
  return rows.map((r) => ({ ...r, omzet: Number(r.omzet) }));
}

/**
 * Prediksi sederhana & bisa dijelaskan: kecepatan jual = unit terjual 14 hari / 14.
 * Estimasi habis = stok / kecepatan. Tanpa penjualan, estimasi tidak bisa dihitung (null).
 */
async function prediksiStok(tokoId, hari = 14) {
  const { rows } = await query(
    `SELECT pr.id, pr.nama, pr.stok, t.ambang_stok,
            COALESCE(SUM(i.qty) FILTER (WHERE p.id IS NOT NULL), 0)::int AS terjual
       FROM produk pr
       JOIN toko t ON t.id = pr.toko_id
       LEFT JOIN pesanan_item i ON i.produk_id = pr.id
       LEFT JOIN pesanan p ON p.id = i.pesanan_id AND ${VALID} AND p.created_at >= now() - make_interval(days => $2)
      WHERE pr.toko_id = $1
      GROUP BY pr.id, t.ambang_stok`,
    [tokoId, hari]
  );
  return rows
    .map((r) => {
      const kecepatan = r.terjual / hari;
      const estimasi = r.stok === 0 ? 0 : kecepatan > 0 ? r.stok / kecepatan : null;
      let rekomendasi = 'Aman';
      let level = 'aman';
      if (r.stok === 0) { rekomendasi = 'Restock segera'; level = 'habis'; }
      else if (estimasi !== null && estimasi <= 3) { rekomendasi = 'Restock minggu ini'; level = 'kritis'; }
      else if (estimasi !== null && estimasi <= 7) { rekomendasi = 'Pantau'; level = 'waspada'; }
      else if (r.stok <= r.ambang_stok) { rekomendasi = 'Stok di bawah ambang'; level = 'waspada'; }
      return { ...r, kecepatan, estimasi, rekomendasi, level };
    })
    .sort((a, b) => (a.estimasi ?? Infinity) - (b.estimasi ?? Infinity) || a.stok - b.stok);
}

// Unit terjual 7 hari terakhir dibanding 7 hari sebelumnya, per produk.
async function tren(tokoId) {
  const { rows } = await query(
    `SELECT pr.nama,
            COALESCE(SUM(i.qty) FILTER (WHERE p.created_at >= now() - interval '7 days'), 0)::int AS minggu_ini,
            COALESCE(SUM(i.qty) FILTER (WHERE p.created_at <  now() - interval '7 days'
                                          AND p.created_at >= now() - interval '14 days'), 0)::int AS minggu_lalu
       FROM produk pr
       LEFT JOIN pesanan_item i ON i.produk_id = pr.id
       LEFT JOIN pesanan p ON p.id = i.pesanan_id AND ${VALID}
      WHERE pr.toko_id = $1
      GROUP BY pr.id ORDER BY minggu_ini DESC, pr.nama`,
    [tokoId]
  );
  return rows.map((r) => ({
    ...r,
    perubahan: r.minggu_lalu > 0 ? ((r.minggu_ini - r.minggu_lalu) / r.minggu_lalu) * 100 : null,
  }));
}

// Omzet per hari dalam seminggu (zona waktu WIB), untuk bahan insight AI.
async function polaHarian(tokoId, hari = 28) {
  const { rows } = await query(
    `SELECT EXTRACT(ISODOW FROM p.created_at AT TIME ZONE 'Asia/Jakarta')::int AS dow,
            SUM(p.total)::bigint AS omzet, COUNT(*)::int AS pesanan
       FROM pesanan p WHERE p.toko_id = $1 AND ${VALID} AND p.created_at >= now() - make_interval(days => $2)
      GROUP BY dow ORDER BY dow`,
    [tokoId, hari]
  );
  const nama = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  return rows.map((r) => ({ hari: nama[r.dow], omzet: Number(r.omzet), pesanan: r.pesanan }));
}

async function perKategori(tokoId, hari = 14) {
  const { rows } = await query(
    `WITH jual AS (
       SELECT i.produk_id, SUM(i.subtotal) AS omzet, SUM(i.qty) AS qty
         FROM pesanan_item i JOIN pesanan p ON p.id = i.pesanan_id
        WHERE p.toko_id = $1 AND ${VALID} AND p.created_at >= now() - make_interval(days => $2)
        GROUP BY i.produk_id)
     SELECT COALESCE(k.nama, 'Tanpa kategori') AS kategori,
            COALESCE(SUM(j.omzet), 0)::bigint AS omzet, COALESCE(SUM(j.qty), 0)::int AS qty,
            ROUND(AVG(pr.harga))::bigint AS harga_rata, COUNT(pr.id)::int AS jumlah_produk
       FROM produk pr
       LEFT JOIN kategori k ON k.id = pr.kategori_id
       LEFT JOIN jual j ON j.produk_id = pr.id
      WHERE pr.toko_id = $1
      GROUP BY k.nama ORDER BY omzet DESC`,
    [tokoId, hari]
  );
  return rows.map((r) => ({ ...r, omzet: Number(r.omzet), harga_rata: Number(r.harga_rata) }));
}

// Omzet & jumlah pesanan per hari kalender (WIB), termasuk hari tanpa penjualan.
async function omzetHarian(tokoId, hari = 14) {
  const { rows } = await query(
    `WITH hari AS (
       SELECT generate_series((now() AT TIME ZONE 'Asia/Jakarta')::date - ($2::int - 1),
                              (now() AT TIME ZONE 'Asia/Jakarta')::date, interval '1 day')::date AS tgl)
     SELECT to_char(h.tgl, 'YYYY-MM-DD') AS tgl,
            COALESCE(SUM(p.total), 0)::bigint AS omzet, COUNT(p.id)::int AS pesanan
       FROM hari h
       LEFT JOIN pesanan p ON p.toko_id = $1 AND ${VALID}
                          AND (p.created_at AT TIME ZONE 'Asia/Jakarta')::date = h.tgl
      GROUP BY h.tgl ORDER BY h.tgl`,
    [tokoId, hari]
  );
  return rows.map((r) => ({ ...r, omzet: Number(r.omzet) }));
}

module.exports = { omzetHarian, ringkasan, produkTerlaris, prediksiStok, tren, polaHarian, perKategori };
