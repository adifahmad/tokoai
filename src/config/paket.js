// Aturan paket. Ubah angka di sini (atau lewat environment variable) tanpa menyentuh kode lain.
const angka = (v, def) => (Number.isFinite(Number(v)) && v !== '' && v !== undefined ? Number(v) : def);

const BATAS = {
  gratis: {
    nama: 'Gratis',
    maksProduk: angka(process.env.GRATIS_MAKS_PRODUK, 30),
    chatPerHari: angka(process.env.GRATIS_CHAT_PER_HARI, 5),
    ekstrakPerHari: angka(process.env.GRATIS_EKSTRAK_PER_HARI, 5),
    insight: false,
    caption: false,
  },
  premium: {
    nama: 'Premium',
    maksProduk: null, // tanpa batas
    // Batas wajar untuk menahan biaya token kalau ada penyalahgunaan.
    chatPerHari: angka(process.env.PREMIUM_CHAT_PER_HARI, 100),
    ekstrakPerHari: angka(process.env.PREMIUM_EKSTRAK_PER_HARI, 200),
    insight: true,
    caption: true,
  },
};

module.exports = {
  BATAS,
  hargaBulanan: angka(process.env.HARGA_PREMIUM, 49000),
  hariMasaCoba: angka(process.env.HARI_MASA_COBA, 14),
  // Instruksi pembayaran yang tampil di halaman paket, mis. "QRIS atau transfer BCA 1234567890 a.n. Ahmad K. Adifta"
  infoPembayaran: process.env.INFO_PEMBAYARAN || '',
  // Nomor WhatsApp admin untuk konfirmasi pembayaran, format internasional tanpa +, mis. 6281234567890
  waAdmin: (process.env.WA_ADMIN || '').replace(/\D/g, ''),
  // Email yang boleh membuka halaman admin, dipisah koma.
  emailAdmin: (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
};
