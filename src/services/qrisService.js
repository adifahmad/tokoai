// Gambar QRIS statis milik toko, untuk ditampilkan di nota pembeli.
const { query } = require('../config/db');

const MAKS_BYTE = 1024 * 1024; // 1 MB, setelah dikompres di browser

// Kenali format dari isi file (magic bytes), bukan dari header yang dikirim browser.
function jenisGambar(buf) {
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

async function simpan(tokoId, buf) {
  const mime = jenisGambar(buf);
  if (!mime) return { error: 'File harus berupa gambar PNG atau JPG.' };
  if (buf.length > MAKS_BYTE) return { error: 'Gambar terlalu besar (maks. 1 MB).' };
  await query(
    `INSERT INTO toko_qris (toko_id, gambar, mime) VALUES ($1,$2,$3)
     ON CONFLICT (toko_id) DO UPDATE SET gambar = EXCLUDED.gambar, mime = EXCLUDED.mime, diubah_at = now()`,
    [tokoId, buf, mime]
  );
  return { ok: true };
}

async function hapus(tokoId) {
  await query('DELETE FROM toko_qris WHERE toko_id = $1', [tokoId]);
}

// Info tanpa gambarnya: dipakai untuk tahu ada/tidak dan versi (cache).
async function info(tokoId) {
  const { rows: [r] } = await query('SELECT diubah_at FROM toko_qris WHERE toko_id = $1', [tokoId]);
  return r ? { versi: new Date(r.diubah_at).getTime() } : null;
}

async function ambil(tokoId) {
  const { rows: [r] } = await query('SELECT gambar, mime FROM toko_qris WHERE toko_id = $1', [tokoId]);
  return r || null;
}

module.exports = { simpan, hapus, info, ambil, jenisGambar, MAKS_BYTE };
