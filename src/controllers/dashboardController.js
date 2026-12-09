const analitik = require('../services/analitikService');
const aktivitas = require('../services/aktivitasService');
const pesananService = require('../services/pesananService');
const { batangHarian } = require('../utils/grafik');

function salamWaktu() {
  const jam = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jakarta' }));
  if (jam < 11) return 'Selamat pagi';
  if (jam < 15) return 'Selamat siang';
  if (jam < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function kalimatRingkas(pesananBaru, perluRestock) {
  const bagian = [];
  if (pesananBaru) bagian.push(`${pesananBaru} pesanan baru menunggu diproses`);
  if (perluRestock) bagian.push(`${perluRestock} produk perlu restock`);
  if (!bagian.length) return 'Tidak ada yang mendesak hari ini. Semua pesanan sudah diproses dan stok aman.';
  return `Ada ${bagian.join(' dan ')}.`;
}

exports.beranda = async (req, res) => {
  const tokoId = req.toko.id;
  const [ringkasan, terlaris, prediksi, harian, semuaPesanan] = await Promise.all([
    analitik.ringkasan(tokoId, 14),
    analitik.produkTerlaris(tokoId, 14, 5),
    analitik.prediksiStok(tokoId),
    analitik.omzetHarian(tokoId, 14),
    pesananService.list(tokoId, null),
  ]);
  const perhatian = prediksi.filter((p) => p.level !== 'aman').slice(0, 4);

  res.render('dashboard/beranda', {
    title: 'Beranda', section: 'dashboard', sub: 'beranda',
    ringkasan, terlaris, perhatian,
    grafik: batangHarian(harian),
    pesananTerbaru: semuaPesanan.slice(0, 5),
    STATUS_LABEL: pesananService.STATUS_LABEL,
    salam: salamWaktu(),
    tanggalHariIni: new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }),
    kalimat: kalimatRingkas(ringkasan.pesanan_baru, perhatian.length),
    rataPesanan: ringkasan.jumlah_pesanan ? ringkasan.omzet / ringkasan.jumlah_pesanan : 0,
  });
};

exports.aktivitas = async (req, res) => {
  const list = await aktivitas.terbaru(req.toko.id, 30);
  res.render('dashboard/aktivitas', { title: 'Aktivitas Terbaru', section: 'dashboard', sub: 'aktivitas', list });
};
