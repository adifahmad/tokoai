// Link wa.me (gratis, tanpa API). Nomor diubah ke format internasional 62xxx.
function nomor(v) {
  let s = String(v || '').replace(/[^\d]/g, '');
  if (s.startsWith('0')) s = '62' + s.slice(1);
  else if (s.startsWith('8')) s = '62' + s;
  return /^62\d{8,13}$/.test(s) ? s : null;
}

function link(no, teks) {
  const n = nomor(no);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(teks)}` : null;
}

module.exports = { nomor, link };
