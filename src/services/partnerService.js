// Program partner: kode referral, pencatatan pembayaran langganan, dan komisi.
const { query, withTransaction } = require('../config/db');
const cfg = require('../config/paket');

const periodeWIB = (kolom) => `to_char(${kolom} AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM')`;
const periodeSekarang = periodeWIB('now()');

// Kode referral: huruf besar dan angka saja, 3–20 karakter.
function normalKode(s) {
  const k = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  return k.length >= 3 ? k : '';
}

async function cariAktif(kode) {
  const k = normalKode(kode);
  if (!k) return null;
  const { rows } = await query('SELECT id, kode, nama FROM partner WHERE kode = $1 AND aktif', [k]);
  return rows[0] || null;
}

// Kode otomatis dari nama depan partner (RINA, RINA2, RINA3, ...).
async function kodeUnik(dasar) {
  let akar = normalKode(String(dasar || '').split(/\s+/)[0]).slice(0, 12);
  if (!akar) akar = 'TOKO';
  if (akar.length < 3) akar = (akar + 'TOKO').slice(0, 4);
  const { rows } = await query('SELECT kode FROM partner WHERE kode LIKE $1', [akar + '%']);
  const dipakai = new Set(rows.map((r) => r.kode));
  if (!dipakai.has(akar)) return akar;
  for (let i = 2; ; i++) if (!dipakai.has(akar + i)) return akar + i;
}

async function buat({ nama, noWa, kode }) {
  const k = kode ? normalKode(kode) : await kodeUnik(nama);
  if (!k) throw Object.assign(new Error('Kode referral minimal 3 huruf atau angka.'), { status: 422 });
  try {
    const { rows } = await query(
      `INSERT INTO partner (kode, nama, no_wa, bonus_awal, persen_komisi) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [k, nama, noWa || null, cfg.partner.bonusAwal, cfg.partner.persenKomisi]
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') throw Object.assign(new Error(`Kode ${k} sudah dipakai partner lain.`), { status: 409 });
    throw err;
  }
}

async function setAktif(id, aktif) {
  const { rows } = await query('UPDATE partner SET aktif = $2 WHERE id = $1 RETURNING nama, kode', [id, aktif]);
  return rows[0] || null;
}

// Catat pembayaran langganan sebuah toko dan hitung hak partnernya.
// Bonus awal hanya untuk pembayaran pertama toko itu dan selama anggaran bonus masih ada.
async function catatPembayaran({ tokoId, jumlah, hari, oleh, catatan }) {
  return withTransaction(async (c) => {
    const { rows: [t] } = await c.query(
      `SELECT t.id, t.partner_id, p.aktif, p.bonus_awal, p.persen_komisi
         FROM toko t LEFT JOIN partner p ON p.id = t.partner_id
        WHERE t.id = $1 FOR UPDATE OF t`,
      [tokoId]
    );
    if (!t) return null;
    let partnerId = null; let bonus = 0; let komisi = 0;
    if (t.partner_id && t.aktif) {
      partnerId = t.partner_id;
      komisi = Math.round((jumlah * t.persen_komisi) / 100);
      const { rows: [r] } = await c.query(
        `SELECT EXISTS (SELECT 1 FROM pembayaran_langganan WHERE toko_id = $1) AS pernah,
                (SELECT COALESCE(SUM(bonus), 0) FROM pembayaran_langganan)::int AS terpakai`,
        [tokoId]
      );
      const anggaran = cfg.partner.anggaranBonus;
      if (!r.pernah && (anggaran <= 0 || r.terpakai + t.bonus_awal <= anggaran)) bonus = t.bonus_awal;
    }
    const { rows: [b] } = await c.query(
      `INSERT INTO pembayaran_langganan (toko_id, jumlah, hari, partner_id, bonus, komisi, catatan, oleh)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [tokoId, jumlah, hari, partnerId, bonus, komisi, catatan || null, oleh]
    );
    return b;
  });
}

// Hak partner per bulan, plus status pencairannya.
async function rekap(partnerId) {
  const { rows } = await query(
    `SELECT r.periode, r.bonus, r.komisi, r.bonus + r.komisi AS total, r.pembayaran,
            c.jumlah AS dicairkan, c.dibayar_at,
            r.periode < ${periodeSekarang} AS selesai
       FROM (SELECT ${periodeWIB('dibayar_at')} AS periode,
                    SUM(bonus)::int AS bonus, SUM(komisi)::int AS komisi, COUNT(*)::int AS pembayaran
               FROM pembayaran_langganan WHERE partner_id = $1 GROUP BY 1) r
       LEFT JOIN pencairan_komisi c ON c.partner_id = $1 AND c.periode = r.periode
      ORDER BY r.periode DESC`,
    [partnerId]
  );
  return rows;
}

async function daftar() {
  const { rows } = await query(
    `SELECT p.*,
            (SELECT COUNT(*) FROM toko t WHERE t.partner_id = p.id)::int AS toko_total,
            (SELECT COUNT(*) FROM toko t WHERE t.partner_id = p.id AND t.premium_sumber = 'bayar' AND t.premium_sampai > now())::int AS toko_aktif,
            (SELECT COALESCE(SUM(bonus + komisi), 0) FROM pembayaran_langganan b WHERE b.partner_id = p.id)::int AS total_hak,
            (SELECT COALESCE(SUM(jumlah), 0) FROM pencairan_komisi c WHERE c.partner_id = p.id)::int AS sudah_cair,
            (SELECT COALESCE(SUM(bonus + komisi), 0) FROM pembayaran_langganan b
              WHERE b.partner_id = p.id AND ${periodeWIB('b.dibayar_at')} = ${periodeSekarang})::int AS bulan_ini
       FROM partner p ORDER BY p.created_at DESC`
  );
  return Promise.all(rows.map(async (p) => ({ ...p, periode: await rekap(p.id) })));
}

async function tokoPartner(partnerId) {
  const { rows } = await query(
    `SELECT t.nama, t.created_at, t.premium_sampai, t.premium_sumber,
            COALESCE(SUM(b.jumlah), 0)::int AS dibayar, COALESCE(SUM(b.bonus + b.komisi), 0)::int AS hak,
            COUNT(b.id)::int AS kali_bayar
       FROM toko t LEFT JOIN pembayaran_langganan b ON b.toko_id = t.id AND b.partner_id = $1
      WHERE t.partner_id = $1
      GROUP BY t.id ORDER BY t.created_at DESC`,
    [partnerId]
  );
  return rows;
}

async function pembayaranTerbaru(limit = 20) {
  const { rows } = await query(
    `SELECT b.*, t.nama AS toko, p.kode AS partner_kode
       FROM pembayaran_langganan b JOIN toko t ON t.id = b.toko_id LEFT JOIN partner p ON p.id = b.partner_id
      ORDER BY b.dibayar_at DESC LIMIT $1`,
    [limit]
  );
  return rows;
}

// Tandai komisi satu bulan sudah ditransfer. Hanya untuk bulan yang sudah selesai.
async function cairkan(partnerId, periode, oleh) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periode)) return null;
  const { rows } = await query(
    `INSERT INTO pencairan_komisi (partner_id, periode, jumlah, oleh)
     SELECT $1::int, $2::text, SUM(bonus + komisi), $3::text FROM pembayaran_langganan
      WHERE partner_id = $1::int AND ${periodeWIB('dibayar_at')} = $2::text AND $2::text < ${periodeSekarang}
     HAVING SUM(bonus + komisi) > 0
     ON CONFLICT (partner_id, periode) DO NOTHING
     RETURNING jumlah`,
    [partnerId, periode, oleh]
  );
  return rows[0] || null;
}

async function byToken(token) {
  const { rows } = await query('SELECT * FROM partner WHERE token = $1', [token]);
  return rows[0] || null;
}

async function byId(id) {
  const { rows } = await query('SELECT * FROM partner WHERE id = $1', [id]);
  return rows[0] || null;
}

module.exports = {
  normalKode, cariAktif, buat, setAktif, catatPembayaran, rekap, daftar, tokoPartner, pembayaranTerbaru, cairkan, byToken, byId,
};
