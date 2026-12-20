const createError = require('http-errors');
const partnerService = require('../services/partnerService');
const paketService = require('../services/paketService');
const urlAplikasi = require('../utils/urlAplikasi');
const wa = require('../utils/whatsapp');
const { teks } = require('../utils/validate');

const namaBulan = (periode) => {
  const [y, m] = periode.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

function statusToko(t) {
  const st = paketService.status(t);
  if (st.premium && st.sumber === 'bayar') return { label: 'Berlangganan', kelas: 'aktif' };
  if (st.masaCoba) return { label: 'Masa coba', kelas: 'coba' };
  return { label: t.kali_bayar ? 'Berhenti' : 'Belum berlangganan', kelas: 'mati' };
}

function tautan(req, p) {
  const base = urlAplikasi(req);
  return {
    referral: base ? `${base}/r/${p.kode}` : `/r/${p.kode}`,
    laporan: base ? `${base}/partner/${p.token}` : `/partner/${p.token}`,
  };
}

// ---------- Admin ----------
exports.index = async (req, res) => {
  const [daftar, pembayaran] = await Promise.all([partnerService.daftar(), partnerService.pembayaranTerbaru(20)]);
  const rows = daftar.map((p) => {
    const link = tautan(req, p);
    return {
      ...p, link,
      periode: p.periode.map((r) => ({ ...r, nama: namaBulan(r.periode) })),
      belumCair: p.total_hak - p.sudah_cair,
      waLink: wa.link(p.no_wa, `Halo ${p.nama}, ini link referral TokoAI kamu:\n${link.referral}\n\nRekap toko & komisimu bisa dilihat di:\n${link.laporan}\n\nLink rekap ini khusus untukmu, jangan dibagikan ke orang lain ya.`),
    };
  });
  res.render('admin/partner', {
    title: 'Partner', section: 'admin', sub: 'partner', daftar: rows, pembayaran,
    skema: paketService.cfg.partner,
    ringkas: {
      partner: rows.filter((p) => p.aktif).length,
      toko: rows.reduce((a, p) => a + p.toko_total, 0),
      belumCair: rows.reduce((a, p) => a + p.belumCair, 0),
    },
  });
};

exports.tambah = async (req, res) => {
  const errors = [];
  const nama = teks(req.body.nama, { wajib: true, maks: 120, label: 'Nama partner' }, errors);
  const noWa = String(req.body.no_wa || '').trim().slice(0, 30);
  if (errors.length) { req.flash('error', errors.join(' ')); return res.redirect('/admin/partner'); }
  const p = await partnerService.buat({ nama, noWa });
  req.flash('ok', `Partner ${p.nama} ditambahkan dengan kode ${p.kode}.`);
  res.redirect('/admin/partner');
};

exports.ubahAktif = async (req, res) => {
  const aktif = req.body.aktif === '1';
  const p = await partnerService.setAktif(Number(req.params.id), aktif);
  if (!p) req.flash('error', 'Partner tidak ditemukan.');
  else req.flash('ok', aktif ? `Kode ${p.kode} aktif lagi.` : `Kode ${p.kode} dinonaktifkan. Pembayaran baru tidak lagi menghasilkan komisi untuk ${p.nama}.`);
  res.redirect('/admin/partner');
};

exports.cairkan = async (req, res) => {
  const p = await partnerService.byId(Number(req.params.id));
  if (!p) { req.flash('error', 'Partner tidak ditemukan.'); return res.redirect('/admin/partner'); }
  const periode = String(req.body.periode || '');
  const hasil = await partnerService.cairkan(p.id, periode, req.session.user.email);
  if (hasil) req.flash('ok', `Komisi ${p.nama} bulan ${namaBulan(periode)} (Rp${hasil.jumlah.toLocaleString('id-ID')}) ditandai sudah dibayar.`);
  else req.flash('error', 'Tidak bisa ditandai: bulannya belum selesai, sudah ditandai, atau tidak ada komisi.');
  res.redirect('/admin/partner');
};

exports.gantiLink = async (req, res) => {
  const p = await partnerService.gantiToken(Number(req.params.id));
  if (!p) req.flash('error', 'Partner tidak ditemukan.');
  else req.flash('ok', `Link rekap ${p.nama} sudah diganti. Link lama tidak bisa dibuka lagi. Kirim link yang baru ke ${p.nama}.`);
  res.redirect('/admin/partner');
};

// ---------- Laporan untuk partner (publik, lewat token rahasia) ----------
exports.laporan = async (req, res, next) => {
  const p = await partnerService.byToken(req.params.token);
  if (!p) return next(createError(404, 'Halaman tidak ditemukan.'));
  const [toko, periode] = await Promise.all([partnerService.tokoPartner(p.id), partnerService.rekap(p.id)]);
  const totalHak = periode.reduce((a, r) => a + r.total, 0);
  const sudahCair = periode.reduce((a, r) => a + (r.dicairkan || 0), 0);
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.set('Cache-Control', 'no-store');
  res.render('partner-laporan', {
    title: 'Rekap partner',
    partner: p,
    link: tautan(req, p).referral,
    toko: toko.map((t) => ({ ...t, status: statusToko(t) })),
    periode: periode.map((r) => ({ ...r, nama: namaBulan(r.periode) })),
    ringkas: {
      toko: toko.length,
      berlangganan: toko.filter((t) => statusToko(t).kelas === 'aktif').length,
      totalHak, sudahCair, belumCair: totalHak - sudahCair,
    },
  });
};
