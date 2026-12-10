// Membaca daftar produk yang ditempel dari Excel / Google Sheets / CSV tanpa AI.
// Kolom yang dikenali: nama, harga, stok, kategori (urutan bebas jika ada baris judul).
// Kalau teksnya bukan tabel (mis. katalog WhatsApp), kembalikan null supaya AI yang membaca.

const JUDUL = {
  nama: /^(nama|produk|nama produk|nama barang|barang|item)$/i,
  harga: /^(harga|harga jual|price|rp|harga \(rp\))$/i,
  stok: /^(stok|stock|qty|jumlah|stok awal)$/i,
  kategori: /^(kategori|category|jenis|kelompok)$/i,
};

// "Rp25.000", "25.000", "25000", "25rb", "25k", "1,5jt", "1.5 juta" -> angka rupiah
function bacaHarga(v) {
  let s = String(v || '').toLowerCase().replace(/rp\.?|idr|\s/g, '');
  if (!s) return null;
  let kali = 1;
  const satuan = s.match(/(rb|ribu|k|jt|juta)$/);
  if (satuan) {
    kali = /^(rb|ribu|k)$/.test(satuan[1]) ? 1000 : 1000000;
    s = s.slice(0, -satuan[1].length).replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * kali) : null;
  }
  // Format Indonesia: titik = ribuan, koma = desimal (sen diabaikan).
  s = s.replace(/,\d{1,2}$/, '').replace(/[.,]/g, '');
  if (!/^\d+$/.test(s)) return null;
  return Number(s);
}

function bacaStok(v) {
  const s = String(v || '').replace(/[^\d]/g, '');
  return s ? Math.min(1000000, Number(s)) : 0;
}

function pisahBaris(baris, pemisah) {
  if (pemisah !== ',') return baris.split(pemisah).map((c) => c.trim());
  // CSV sederhana dengan dukungan tanda kutip ("Kaos, Hitam",25000)
  const out = []; let cur = ''; let kutip = false;
  for (const ch of baris) {
    if (ch === '"') kutip = !kutip;
    else if (ch === ',' && !kutip) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function baca(teks) {
  const baris = String(teks || '').split(/\r?\n/).map((b) => b.trim()).filter(Boolean);
  if (!baris.length) return null;

  const pemisah = ['\t', ';', ','].find((p) => baris.filter((b) => b.includes(p)).length >= Math.ceil(baris.length * 0.8));
  if (!pemisah) return null;

  let kolom = { nama: 0, harga: 1, stok: 2, kategori: 3 };
  let mulai = 0;
  const judul = pisahBaris(baris[0], pemisah);
  const cocok = {};
  judul.forEach((j, i) => {
    for (const [k, re] of Object.entries(JUDUL)) if (cocok[k] === undefined && re.test(j)) cocok[k] = i;
  });
  if (cocok.nama !== undefined && cocok.harga !== undefined) {
    kolom = { nama: cocok.nama, harga: cocok.harga, stok: cocok.stok ?? -1, kategori: cocok.kategori ?? -1 };
    mulai = 1;
  } else if (bacaHarga(judul[1]) === null) {
    mulai = 1; // baris judul dengan nama kolom lain: lewati
  }

  const hasil = [];
  let gagal = 0;
  for (const b of baris.slice(mulai)) {
    const c = pisahBaris(b, pemisah);
    const nama = (c[kolom.nama] || '').replace(/^"|"$/g, '').trim();
    const harga = bacaHarga(c[kolom.harga]);
    if (!nama || harga === null) { gagal++; continue; }
    hasil.push({
      nama,
      harga,
      stok: kolom.stok >= 0 ? bacaStok(c[kolom.stok]) : 0,
      kategori: kolom.kategori >= 0 ? (c[kolom.kategori] || '').trim() : '',
    });
  }
  // Kalau sebagian besar baris tidak terbaca, anggap bukan tabel.
  if (!hasil.length || gagal > hasil.length) return null;
  return hasil;
}

module.exports = { baca, bacaHarga };
