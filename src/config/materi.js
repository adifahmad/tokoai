// Materi promosi untuk dashboard partner.
// Tambah/ganti materi: taruh file di public/materi/, lalu tambahkan entri di sini.
// {link} di caption/pesan otomatis diganti link referral milik partner.
// berlakuSampai (YYYY-MM-DD, WIB): materi otomatis disembunyikan setelah tanggal itu.

module.exports = {
  materi: [
    {
      judul: 'Video demo TokoAI',
      keterangan: 'Reels 22 detik: tempel chat jadi pesanan, tanya AI, kirim tagihan WA. Cocok untuk Reels, TikTok, atau Status WA.',
      file: [{ url: '/materi/video-demo-tokoai.mp4', nama: 'video-demo-tokoai.mp4', poster: '/materi/video-demo-tokoai.jpg', jenis: 'video' }],
      caption:
`Chat pembeli numpuk, pesanan kelewat, stok tiba-tiba habis? 😵

Pakai TokoAI:
✅ Tempel chat WA, pesanan langsung tercatat
✅ Tanya AI: "Gimana kondisi toko hari ini?"
✅ Peringatan stok menipis sebelum kehabisan
✅ Kirim tagihan & nota ke pembeli lewat WhatsApp

Coba gratis 30 hari 👉 {link}`,
    },
    {
      judul: 'Tutorial bikin akun (carousel 7 slide)',
      keterangan: 'Upload sebagai satu postingan carousel, urut dari slide 1 sampai 7.',
      file: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ url: `/materi/tutorial-daftar-${i}.jpg`, nama: `tutorial-daftar-${i}.jpg`, jenis: 'gambar' })),
      caption:
`Bikin akun TokoAI cuma 5 langkah, kurang dari 3 menit 👆
Geser untuk lihat caranya.

Setelah itu, chat pembeli tinggal ditempel dan pesanan langsung tercatat. Stok juga ikut terpantau.

Coba gratis 30 hari: {link}`,
    },
    {
      judul: 'Harga promo Rp12.000/bulan',
      keterangan: 'Versi Story Instagram (pasang stiker link ke link referralmu) dan versi Status WA (link di caption).',
      berlakuSampai: '2026-12-31',
      file: [
        { url: '/materi/story-harga-ig.jpg', nama: 'story-harga-ig.jpg', jenis: 'gambar' },
        { url: '/materi/status-wa-harga.jpg', nama: 'status-wa-harga.jpg', jenis: 'gambar' },
      ],
      caption:
`Catat pesanan dari chat WA otomatis, cuma Rp12.000/bulan (berlaku sampai 31 Desember 2026). Coba gratis 30 hari 👇
{link}`,
    },
  ],

  // Pesan siap kirim ke calon pengguna (WA pribadi / grup).
  pesan: [
    {
      judul: 'Ajak teman yang jualan',
      teks:
`Halo kak, aku lagi pakai/rekomendasiin TokoAI, aplikasi buat catat pesanan & stok toko online.

Chat order dari pembeli tinggal ditempel, langsung jadi pesanan rapi. Stok berkurang otomatis, tagihan & nota bisa dikirim ke pembeli lewat WA.

Gratis dicoba 30 hari, daftar di sini ya: {link}`,
    },
    {
      judul: 'Untuk grup reseller / komunitas',
      teks:
`Buat teman-teman yang jualan lewat WA/IG dan masih catat pesanan manual 🙋

Ada TokoAI: tempel chat pembeli → pesanan otomatis tercatat, stok terpantau, tagihan tinggal kirim. Ada asisten AI yang bisa ditanya "produk apa yang mau habis?".

Coba gratis 30 hari: {link}
Kalau bingung cara pakainya, japri aku aja.`,
    },
  ],
};
