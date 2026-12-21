// Aturan paket. Ubah angka di sini (atau lewat environment variable) tanpa menyentuh kode lain.
const angka = (v, def) => (Number.isFinite(Number(v)) && v !== '' && v !== undefined ? Number(v) : def);

const BATAS = {
  gratis: {
    nama: 'Gratis',
    maksProduk: angka(process.env.GRATIS_MAKS_PRODUK, 30),
    chatPerHari: angka(process.env.GRATIS_CHAT_PER_HARI, 5),
    ekstrakPerHari: angka(process.env.GRATIS_EKSTRAK_PER_HARI, 5),
    trenWebPerHari: angka(process.env.GRATIS_TREN_WEB_PER_HARI, 0), // cari tren di internet: khusus Premium
    insight: false,
    caption: false,
  },
  premium: {
    nama: 'Premium',
    maksProduk: null, // tanpa batas
    // Batas wajar untuk menahan biaya token kalau ada penyalahgunaan.
    chatPerHari: angka(process.env.PREMIUM_CHAT_PER_HARI, 100),
    ekstrakPerHari: angka(process.env.PREMIUM_EKSTRAK_PER_HARI, 200),
    // Pencarian web berbayar per pencarian di Groq, jadi dibatasi lebih ketat.
    trenWebPerHari: angka(process.env.PREMIUM_TREN_WEB_PER_HARI, 10),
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
  // Pilihan lama langganan yang bisa dibayar toko lewat aplikasi.
  pilihanBayar: [
    { hari: 30, bulan: 1, label: '1 bulan' },
    { hari: 90, bulan: 3, label: '3 bulan' },
    { hari: 365, bulan: 12, label: '12 bulan' },
  ],
  // Nomor WhatsApp admin untuk konfirmasi pembayaran, format internasional tanpa +, mis. 6281234567890
  waAdmin: (process.env.WA_ADMIN || '').replace(/\D/g, ''),
  // Wajib verifikasi email sebelum bisa masuk (toko & partner). Hanya berlaku kalau SMTP aktif.
  wajibVerifikasiEmail: process.env.WAJIB_VERIFIKASI_EMAIL !== 'false',
  // Program partner (skema Perintis). Angka untuk partner baru; partner lama memakai angka saat ia didaftarkan.
  partner: {
    bonusAwal: angka(process.env.PARTNER_BONUS_AWAL, 15000),
    persenKomisi: angka(process.env.PARTNER_PERSEN_KOMISI, 30),
    // Total bonus awal yang boleh dibayarkan untuk semua partner. 0 = tanpa batas.
    anggaranBonus: angka(process.env.PARTNER_ANGGARAN_BONUS, 500000),
    // Jumlah partner dengan skema Perintis (informasi di form daftar).
    kuotaPerintis: angka(process.env.PARTNER_KUOTA_PERINTIS, 20),
  },
  // Email yang boleh membuka halaman admin, dipisah koma.
  emailAdmin: (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
};
