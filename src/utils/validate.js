// Validasi input form yang ringan. Mengembalikan { data, errors }.
function teks(v, { wajib = false, maks = 200, label = 'Field' } = {}, errors) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (wajib && !s) errors.push(`${label} wajib diisi.`);
  if (s.length > maks) errors.push(`${label} maksimal ${maks} karakter.`);
  return s;
}

function angka(v, { wajib = false, min = 0, maks = Number.MAX_SAFE_INTEGER, label = 'Field', def = 0 } = {}, errors) {
  if (v === undefined || v === null || String(v).trim() === '') {
    if (wajib) errors.push(`${label} wajib diisi.`);
    return def;
  }
  const n = Number(String(v).replace(/[^\d-]/g, ''));
  if (!Number.isInteger(n) || n < min || n > maks) {
    errors.push(`${label} harus angka bulat antara ${min.toLocaleString('id-ID')} dan ${maks.toLocaleString('id-ID')}.`);
    return def;
  }
  return n;
}

const asArray = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

function produk(body) {
  const errors = [];
  const data = {
    nama: teks(body.nama, { wajib: true, maks: 160, label: 'Nama produk' }, errors),
    kategori_id: angka(body.kategori_id, { min: 0, label: 'Kategori', def: null }, errors) || null,
    harga: angka(body.harga, { wajib: true, min: 0, maks: 1_000_000_000, label: 'Harga' }, errors),
    stok: angka(body.stok, { min: 0, maks: 1_000_000, label: 'Stok' }, errors),
    deskripsi: teks(body.deskripsi, { maks: 2000, label: 'Deskripsi' }, errors) || null,
  };
  return { data, errors };
}

module.exports = { teks, angka, asArray, produk };
