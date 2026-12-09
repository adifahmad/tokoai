// Menyusun geometri grafik batang (SVG) di server, supaya template EJS tetap bersih
// dan grafik tampil tanpa library JavaScript.
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

// Langkah sumbu yang "bulat": 1, 2, 2.5, 5 × 10^n
function langkahRapi(maks, jumlahGaris = 3) {
  if (maks <= 0) return 100000;
  const kasar = maks / jumlahGaris;
  const pangkat = 10 ** Math.floor(Math.log10(kasar));
  const pilihan = [1, 2, 2.5, 5, 10].map((k) => k * pangkat);
  return pilihan.find((k) => k >= kasar);
}

function labelRupiah(n) {
  if (n === 0) return '0';
  if (n >= 1e6) return (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + 'jt';
  return Math.round(n / 1e3).toLocaleString('id-ID') + 'rb';
}

// Batang dengan sudut atas membulat dan dasar rata di garis nol.
function jalurBatang(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

function batangHarian(data, { lebar = 640, tinggi = 268 } = {}) {
  const kiri = 48, kanan = 8, atas = 12, bawah = 40;
  const plotW = lebar - kiri - kanan;
  const plotH = tinggi - atas - bawah;
  const maksData = Math.max(0, ...data.map((d) => d.omzet));
  const langkah = langkahRapi(maksData);
  const maksSumbu = Math.max(langkah, Math.ceil(maksData / langkah) * langkah);
  const pita = plotW / data.length;
  const lebarBatang = Math.min(28, pita * 0.62);

  const garis = [];
  for (let v = 0; v <= maksSumbu; v += langkah) {
    garis.push({ y: +(atas + plotH - (v / maksSumbu) * plotH).toFixed(1), label: labelRupiah(v) });
  }

  const batang = data.map((d, i) => {
    const tgl = new Date(d.tgl + 'T00:00:00');
    const h = (d.omzet / maksSumbu) * plotH;
    const x = kiri + i * pita + (pita - lebarBatang) / 2;
    const y = atas + plotH - h;
    const hariIni = i === data.length - 1;
    return {
      ...d,
      hariIni,
      akhirPekan: tgl.getDay() === 0 || tgl.getDay() === 6,
      path: jalurBatang(+x.toFixed(1), +y.toFixed(1), +lebarBatang.toFixed(1), +h.toFixed(1)),
      xTengah: +(kiri + i * pita + pita / 2).toFixed(1),
      xPita: +(kiri + i * pita).toFixed(1),
      lebarPita: +pita.toFixed(1),
      labelHari: hariIni ? 'Hari ini' : HARI[tgl.getDay()],
      labelTgl: `${tgl.getDate()} ${BULAN[tgl.getMonth()]}`,
      labelPanjang: tgl.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' }),
    };
  });

  return { lebar, tinggi, kiri, kanan, atas, plotH, garis, batang, dasarY: atas + plotH };
}

module.exports = { batangHarian, labelRupiah };
