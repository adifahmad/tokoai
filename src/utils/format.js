function rupiah(n) {
  return 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
}

// Rp18.400.000 -> Rp18,4jt (untuk KPI ringkas)
function rupiahRingkas(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return 'Rp' + (v / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + 'M';
  if (v >= 1e6) return 'Rp' + (v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + 'jt';
  if (v >= 1e3) return 'Rp' + (v / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + 'rb';
  return rupiah(v);
}

function tanggal(d) {
  return new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
}

function waktuRelatif(d) {
  const detik = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (detik < 60) return 'baru saja';
  const menit = Math.floor(detik / 60);
  if (menit < 60) return `${menit} menit lalu`;
  const jam = Math.floor(menit / 60);
  if (jam < 24) return `${jam} jam lalu`;
  return `${Math.floor(jam / 24)} hari lalu`;
}

module.exports = { rupiah, rupiahRingkas, tanggal, waktuRelatif };
