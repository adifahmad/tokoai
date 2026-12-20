// Bayar Premium lewat aplikasi: toko upload bukti bayar, admin konfirmasi sekali klik.
// Konfirmasi = aktifkan Premium + catat pembayaran (komisi partner ikut terhitung).
const { query } = require('../config/db');
const { jenisGambar, MAKS_BYTE } = require('./qrisService');
const paketService = require('./paketService');
const partnerService = require('./partnerService');
const cfg = require('../config/paket');

const KUNCI_QRIS = 'qris_langganan';

function pilihan(hari) {
  const p = cfg.pilihanBayar.find((x) => x.hari === Number(hari));
  return p ? { ...p, jumlah: cfg.hargaBulanan * p.bulan } : null;
}

function daftarPilihan() {
  return cfg.pilihanBayar.map((p) => ({ ...p, jumlah: cfg.hargaBulanan * p.bulan }));
}

function cekGambar(buf) {
  const mime = jenisGambar(buf);
  if (!mime) return { error: 'File harus berupa gambar PNG atau JPG.' };
  if (buf.length > MAKS_BYTE) return { error: 'Gambar terlalu besar (maks. 1 MB).' };
  return { mime };
}

// ---------- QRIS TokoAI (untuk membayar langganan) ----------
async function simpanQris(buf) {
  const c = cekGambar(buf);
  if (c.error) return c;
  await query(
    `INSERT INTO pengaturan_gambar (kunci, gambar, mime) VALUES ($1, $2, $3)
     ON CONFLICT (kunci) DO UPDATE SET gambar = EXCLUDED.gambar, mime = EXCLUDED.mime, diubah_at = now()`,
    [KUNCI_QRIS, buf, c.mime]
  );
  return { ok: true };
}

async function hapusQris() {
  await query('DELETE FROM pengaturan_gambar WHERE kunci = $1', [KUNCI_QRIS]);
}

async function infoQris() {
  const { rows } = await query('SELECT diubah_at FROM pengaturan_gambar WHERE kunci = $1', [KUNCI_QRIS]);
  return rows[0] || null;
}

async function ambilQris() {
  const { rows } = await query('SELECT gambar, mime FROM pengaturan_gambar WHERE kunci = $1', [KUNCI_QRIS]);
  return rows[0] || null;
}

// ---------- Sisi toko ----------
async function buatPermintaan(tokoId, hari, buf) {
  const p = pilihan(hari);
  if (!p) return { error: 'Pilih lama langganan dulu.' };
  const c = cekGambar(buf);
  if (c.error) return c;
  try {
    const { rows } = await query(
      `INSERT INTO permintaan_bayar (toko_id, hari, jumlah, bukti, mime) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tokoId, p.hari, p.jumlah, buf, c.mime]
    );
    return { ok: true, id: rows[0].id };
  } catch (err) {
    if (err.code === '23505') return { error: 'Bukti bayarmu sebelumnya masih menunggu konfirmasi.' };
    throw err;
  }
}

// Permintaan terakhir toko (menunggu, atau ditolak dalam 7 hari terakhir supaya alasannya terlihat).
async function statusToko(tokoId) {
  const { rows } = await query(
    `SELECT id, hari, jumlah, status, alasan, created_at, diproses_at FROM permintaan_bayar
      WHERE toko_id = $1 AND (status = 'menunggu' OR (status = 'ditolak' AND diproses_at > now() - interval '7 days'))
      ORDER BY created_at DESC LIMIT 1`,
    [tokoId]
  );
  return rows[0] || null;
}

async function batalkan(tokoId) {
  const { rowCount } = await query(
    `UPDATE permintaan_bayar SET status = 'dibatalkan', bukti = NULL, diproses_at = now()
      WHERE toko_id = $1 AND status = 'menunggu'`,
    [tokoId]
  );
  return rowCount > 0;
}

// ---------- Sisi admin ----------
async function jumlahMenunggu() {
  const { rows } = await query(`SELECT COUNT(*)::int AS n FROM permintaan_bayar WHERE status = 'menunggu'`);
  return rows[0].n;
}

async function daftarMenunggu() {
  const { rows } = await query(
    `SELECT b.id, b.hari, b.jumlah, b.created_at, t.id AS toko_id, t.nama AS toko, u.email, u.nama AS pemilik,
            (SELECT kode FROM partner p WHERE p.id = t.partner_id) AS partner_kode
       FROM permintaan_bayar b JOIN toko t ON t.id = b.toko_id JOIN users u ON u.id = t.user_id
      WHERE b.status = 'menunggu' ORDER BY b.created_at`
  );
  return rows;
}

async function riwayat(limit = 20) {
  const { rows } = await query(
    `SELECT b.id, b.hari, b.jumlah, b.status, b.alasan, b.oleh, b.diproses_at, t.nama AS toko
       FROM permintaan_bayar b JOIN toko t ON t.id = b.toko_id
      WHERE b.status IN ('dikonfirmasi', 'ditolak') ORDER BY b.diproses_at DESC LIMIT $1`,
    [limit]
  );
  return rows;
}

async function ambilBukti(id) {
  const { rows } = await query('SELECT bukti, mime FROM permintaan_bayar WHERE id = $1 AND bukti IS NOT NULL', [id]);
  return rows[0] || null;
}

// Klaim permintaan dulu (status berubah sekali saja), baru aktifkan Premium dan catat pembayaran.
async function konfirmasi(id, oleh) {
  const { rows: [b] } = await query(
    `UPDATE permintaan_bayar SET status = 'dikonfirmasi', oleh = $2, diproses_at = now()
      WHERE id = $1 AND status = 'menunggu' RETURNING *`,
    [id, oleh]
  );
  if (!b) return null;
  try {
    const catatan = `Bukti bayar #${b.id}`;
    const toko = await paketService.aktifkanPremium(b.toko_id, b.hari, oleh, catatan);
    const bayar = await partnerService.catatPembayaran({ tokoId: b.toko_id, jumlah: b.jumlah, hari: b.hari, oleh, catatan });
    await query('UPDATE permintaan_bayar SET pembayaran_id = $2 WHERE id = $1', [b.id, bayar.id]);
    return { ...b, toko, bayar };
  } catch (err) {
    await query(`UPDATE permintaan_bayar SET status = 'menunggu', oleh = NULL, diproses_at = NULL WHERE id = $1`, [b.id]);
    throw err;
  }
}

async function tolak(id, alasan, oleh) {
  const { rows } = await query(
    `UPDATE permintaan_bayar SET status = 'ditolak', alasan = $2, oleh = $3, diproses_at = now()
      WHERE id = $1 AND status = 'menunggu'
      RETURNING (SELECT nama FROM toko WHERE id = toko_id) AS toko`,
    [id, alasan, oleh]
  );
  return rows[0] || null;
}

module.exports = {
  pilihan, daftarPilihan,
  simpanQris, hapusQris, infoQris, ambilQris,
  buatPermintaan, statusToko, batalkan,
  jumlahMenunggu, daftarMenunggu, riwayat, ambilBukti, konfirmasi, tolak,
};
