// Teks pesan WhatsApp untuk pembeli. Dikirim lewat link wa.me, jadi penjual tetap
// melihat & bisa mengubah pesannya sebelum menekan kirim.
const wa = require('./whatsapp');
const { rupiah } = require('./format');

function caraBayar(pesanan, metode) {
  const dipilih = pesanan.metode_bayar ? metode.filter((m) => m.nama === pesanan.metode_bayar) : [];
  const daftar = dipilih.length ? dipilih : metode;
  return daftar.map((m) => `- ${m.nama}${m.detail ? ': ' + m.detail : ''}`).join('\n');
}

function tagihan(toko, p, metode, linkNota) {
  const ongkir = Number(p.ongkir || 0);
  const baris = [
    `Halo Kak ${p.nama_pelanggan}, terima kasih sudah order di ${toko.nama} 🙏`,
    '',
    `Pesanan #${p.kode}`,
    p.produk,
    `Subtotal: ${rupiah(p.total)}`,
  ];
  if (ongkir) baris.push(`Ongkir${p.kurir ? ' (' + p.kurir + ')' : ''}: ${rupiah(ongkir)}`);
  baris.push(`*Total bayar: ${rupiah(Number(p.total) + ongkir)}*`);
  const cara = caraBayar(p, metode);
  if (cara) baris.push('', 'Pembayaran:', cara);
  baris.push('', `Nota lengkap: ${linkNota}`);
  return wa.link(p.kontak, baris.join('\n'));
}

function resi(toko, p, linkNota) {
  if (!p.resi) return null;
  return wa.link(p.kontak, [
    `Halo Kak ${p.nama_pelanggan}, pesanan #${p.kode} dari ${toko.nama} sudah dikirim 📦`,
    '',
    `Kurir: ${p.kurir || '-'}`,
    `No. resi: ${p.resi}`,
    '',
    `Nota: ${linkNota}`,
  ].join('\n'));
}

module.exports = { tagihan, resi, caraBayar };
