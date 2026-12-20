const { query } = require('../config/db');
const cfg = require('../config/paket');

class PaketError extends Error {
  constructor(msg) { super(msg); this.status = 403; this.expose = true; this.upgrade = true; }
}

const tanggalWIB = "(now() AT TIME ZONE 'Asia/Jakarta')::date";

function status(toko) {
  const sampai = toko.premium_sampai ? new Date(toko.premium_sampai) : null;
  const premium = Boolean(sampai && sampai > new Date());
  const sisaHari = premium ? Math.ceil((sampai - Date.now()) / 86400000) : 0;
  return {
    premium,
    kode: premium ? 'premium' : 'gratis',
    nama: premium ? 'Premium' : 'Gratis',
    sumber: premium ? toko.premium_sumber : null,
    masaCoba: premium && toko.premium_sumber === 'coba',
    sampai: premium ? sampai : null,
    sisaHari,
    batas: cfg.BATAS[premium ? 'premium' : 'gratis'],
  };
}

async function pakaiHariIni(tokoId, jenis) {
  const { rows } = await query(
    `SELECT jumlah FROM ai_pemakaian WHERE toko_id = $1 AND tanggal = ${tanggalWIB} AND jenis = $2`,
    [tokoId, jenis]
  );
  return rows[0] ? rows[0].jumlah : 0;
}

async function catatPakai(tokoId, jenis) {
  await query(
    `INSERT INTO ai_pemakaian (toko_id, tanggal, jenis, jumlah) VALUES ($1, ${tanggalWIB}, $2, 1)
     ON CONFLICT (toko_id, tanggal, jenis) DO UPDATE SET jumlah = ai_pemakaian.jumlah + 1`,
    [tokoId, jenis]
  );
}

// Dipanggil sebelum chat ke AI. Pemakaian dicatat setelah AI berhasil menjawab.
async function cekKuotaChat(toko) {
  const st = status(toko);
  const terpakai = await pakaiHariIni(toko.id, 'chat');
  if (terpakai >= st.batas.chatPerHari) {
    throw new PaketError(st.premium
      ? `Batas wajar ${st.batas.chatPerHari} pertanyaan hari ini sudah tercapai. Coba lagi besok.`
      : `Kuota ${st.batas.chatPerHari} pertanyaan AI per hari untuk paket Gratis sudah habis. Upgrade ke Premium untuk bertanya tanpa batas.`);
  }
}

async function cekKuotaEkstrak(toko) {
  const st = status(toko);
  const terpakai = await pakaiHariIni(toko.id, 'ekstrak');
  if (terpakai >= st.batas.ekstrakPerHari) {
    throw new PaketError(st.premium
      ? `Batas wajar ${st.batas.ekstrakPerHari} isi otomatis hari ini sudah tercapai. Coba lagi besok.`
      : `Kuota ${st.batas.ekstrakPerHari} isi otomatis per hari untuk paket Gratis sudah habis. Upgrade ke Premium untuk kuota lebih besar.`);
  }
}

function wajibPremium(toko, fitur) {
  if (!status(toko).premium) throw new PaketError(`${fitur} hanya tersedia di paket Premium.`);
}

// Sisa produk yang masih boleh ditambah. null = tanpa batas.
async function sisaSlotProduk(toko) {
  const st = status(toko);
  if (st.batas.maksProduk === null) return null;
  const { rows: [r] } = await query('SELECT COUNT(*)::int AS n FROM produk WHERE toko_id = $1', [toko.id]);
  return Math.max(0, st.batas.maksProduk - r.n);
}

async function cekBatasProduk(toko) {
  const st = status(toko);
  if (st.batas.maksProduk === null) return;
  const { rows: [r] } = await query('SELECT COUNT(*)::int AS n FROM produk WHERE toko_id = $1', [toko.id]);
  if (r.n >= st.batas.maksProduk) {
    throw new PaketError(`Paket Gratis maksimal ${st.batas.maksProduk} produk. Upgrade ke Premium untuk menambah produk tanpa batas.`);
  }
}

async function ringkasPemakaian(toko) {
  const [chat, ekstrak, produk] = await Promise.all([
    pakaiHariIni(toko.id, 'chat'),
    pakaiHariIni(toko.id, 'ekstrak'),
    query('SELECT COUNT(*)::int AS n FROM produk WHERE toko_id = $1', [toko.id]).then((r) => r.rows[0].n),
  ]);
  return { chat, ekstrak, produk };
}

// ---------- Admin ----------
function isAdmin(user) {
  return Boolean(user && cfg.emailAdmin.includes(String(user.email).toLowerCase()));
}

async function daftarToko() {
  const { rows } = await query(
    `SELECT t.id, t.nama, t.kota, t.premium_sampai, t.premium_sumber, t.created_at,
            u.nama AS pemilik, u.email, u.email_terverifikasi_at,
            (SELECT kode FROM partner pr WHERE pr.id = t.partner_id) AS partner_kode,
            (SELECT COUNT(*) FROM produk p WHERE p.toko_id = t.id)::int AS produk,
            (SELECT COUNT(*) FROM pesanan p WHERE p.toko_id = t.id)::int AS pesanan,
            COALESCE((SELECT jumlah FROM ai_pemakaian a WHERE a.toko_id = t.id AND a.tanggal = ${tanggalWIB} AND a.jenis = 'chat'), 0) AS chat_hari_ini
       FROM toko t JOIN users u ON u.id = t.user_id
      ORDER BY t.created_at DESC`
  );
  return rows;
}

// Perpanjang dari tanggal berakhir yang masih aktif, atau dari sekarang kalau sudah lewat.
async function aktifkanPremium(tokoId, hari, oleh, catatan) {
  const { rows } = await query(
    `UPDATE toko SET premium_sampai = GREATEST(COALESCE(premium_sampai, now()), now()) + make_interval(days => $2),
                     premium_sumber = 'bayar'
      WHERE id = $1 RETURNING nama, premium_sampai`,
    [tokoId, hari]
  );
  if (!rows[0]) return null;
  await query('INSERT INTO langganan_log (toko_id, aksi, hari, catatan, oleh) VALUES ($1, $2, $3, $4, $5)',
    [tokoId, 'aktifkan', hari, catatan || null, oleh]);
  return rows[0];
}

async function cabutPremium(tokoId, oleh) {
  const { rows } = await query(
    `UPDATE toko SET premium_sampai = NULL, premium_sumber = NULL WHERE id = $1 RETURNING nama`, [tokoId]);
  if (!rows[0]) return null;
  await query('INSERT INTO langganan_log (toko_id, aksi, oleh) VALUES ($1, $2, $3)', [tokoId, 'cabut', oleh]);
  return rows[0];
}

async function riwayat(limit = 20) {
  const { rows } = await query(
    `SELECT l.*, t.nama AS toko FROM langganan_log l JOIN toko t ON t.id = l.toko_id ORDER BY l.created_at DESC LIMIT $1`,
    [limit]
  );
  return rows;
}

module.exports = {
  PaketError, status, pakaiHariIni, catatPakai, cekKuotaChat, cekKuotaEkstrak, wajibPremium, cekBatasProduk, sisaSlotProduk, ringkasPemakaian,
  isAdmin, daftarToko, aktifkanPremium, cabutPremium, riwayat, cfg,
};
