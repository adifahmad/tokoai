const createError = require('http-errors');
const partnerService = require('../services/partnerService');
const paketService = require('../services/paketService');
const urlAplikasi = require('../utils/urlAplikasi');
const wa = require('../utils/whatsapp');
const { teks } = require('../utils/validate');
const emailService = require('../services/emailService');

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
    aktivasi: base ? `${base}/partner/${p.token}` : `/partner/${p.token}`,
    masuk: base ? `${base}/partner/masuk` : '/partner/masuk',
  };
}

// ---------- Admin ----------
exports.index = async (req, res) => {
  const [daftar, pembayaran, jumlahMenunggu] = await Promise.all([partnerService.daftar(), partnerService.pembayaranTerbaru(20), require('../services/langgananService').jumlahMenunggu()]);
  const rows = daftar.map((p) => {
    const link = tautan(req, p);
    return {
      ...p, link,
      periode: p.periode.map((r) => ({ ...r, nama: namaBulan(r.periode) })),
      belumCair: p.total_hak - p.sudah_cair,
      sudahAktivasi: Boolean(p.password_hash),
      waLink: wa.link(p.no_wa, p.password_hash
        ? `Halo ${p.nama}, ini link referral TokoAI kamu:\n${link.referral}\n\nDashboard partner (rekap komisi & materi promosi):\n${link.masuk}`
        : `Halo ${p.nama}, selamat bergabung jadi Partner TokoAI 🙌\n\nBuka link ini untuk membuat password dashboard partner kamu (rekap komisi & materi promosi):\n${link.aktivasi}\n\nLink ini khusus untukmu dan hanya bisa dipakai sekali, jangan dibagikan ya.\n\nLink referral kamu untuk diajak ke calon pengguna:\n${link.referral}`),
    };
  });
  res.render('admin/partner', {
    title: 'Partner', section: 'admin', sub: 'partner', daftar: rows, pembayaran, jumlahMenunggu,
    skema: paketService.cfg.partner, wajibVerif: wajibVerif(),
    ringkas: {
      partner: rows.filter((p) => p.aktif).length,
      pendaftar: rows.filter((p) => p.status === 'menunggu' && (p.email_verif_at || !wajibVerif())).length,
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

exports.putuskan = async (req, res) => {
  const terima = req.body.keputusan === 'terima';
  const p = await partnerService.putuskan(Number(req.params.id), terima);
  if (!p) { req.flash('error', 'Pendaftar ini sudah diproses atau tidak ditemukan.'); return res.redirect('/admin/partner'); }
  if (terima) {
    const terkirim = await kirimEmailDisetujui(req, p);
    req.flash('ok', `${p.nama} diterima sebagai partner dengan kode ${p.kode}. ` + (terkirim
      ? `Email pemberitahuan sudah dikirim ke ${p.email}.`
      : `Email pemberitahuan GAGAL terkirim, kabari ${p.nama} manual bahwa akunnya sudah aktif.`));
  } else {
    req.flash('ok', `Pendaftaran ${p.nama} ditolak.`);
  }
  res.redirect('/admin/partner');
};

exports.gantiLink = async (req, res) => {
  const p = await partnerService.gantiToken(Number(req.params.id));
  if (!p) req.flash('error', 'Partner tidak ditemukan.');
  else req.flash('ok', `Akses ${p.nama} direset. Password lama dan link lama tidak berlaku. Kirim link aktivasi yang baru ke ${p.nama}.`);
  res.redirect('/admin/partner');
};

// ---------- Dashboard partner ----------
const bcryptMin = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const materiCfg = require('../config/materi');
const paketCfg = require('../config/paket');

function simpanSesiPartner(req, p) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.partner = { id: p.id, nama: p.nama, email: p.email };
      req.session.save((e) => (e ? reject(e) : resolve()));
    });
  });
}

const waAdmin = (teks) => wa.link(paketCfg.waAdmin, teks);

exports.wajibPartner = (req, res, next) => {
  if (!req.session.partner) return res.redirect('/partner/masuk');
  next();
};

// Link aktivasi (sekali pakai): partner membuat email & password.
exports.showAktivasi = async (req, res) => {
  const p = await partnerService.byToken(req.params.token);
  res.set('X-Robots-Tag', 'noindex, nofollow');
  if (!p || p.password_hash) {
    return res.status(p ? 200 : 404).render('partner/aktivasi', { title: 'Aktivasi partner', valid: false, sudah: Boolean(p), errors: [], old: {} });
  }
  res.render('partner/aktivasi', { title: 'Aktivasi partner', valid: true, partner: p, token: req.params.token, errors: [], old: { email: p.email || '' } });
};

exports.aktivasi = async (req, res) => {
  const p = await partnerService.byToken(req.params.token);
  if (!p || p.password_hash) return res.redirect('/partner/' + req.params.token);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 160);
  const password = String(req.body.password || '');
  const errors = [];
  if (!EMAIL_RE.test(email)) errors.push('Format email tidak valid.');
  if (password.length < bcryptMin) errors.push('Password minimal 8 karakter.');
  if (password !== String(req.body.konfirmasi || '')) errors.push('Ulangi password belum sama.');
  const tampil = (status, errs) => res.status(status).render('partner/aktivasi', {
    title: 'Aktivasi partner', valid: true, partner: p, token: req.params.token, errors: errs, old: { email },
  });
  if (errors.length) return tampil(422, errors);
  try {
    const hasil = await partnerService.aktivasi(req.params.token, email, password);
    if (!hasil) return res.redirect('/partner/' + req.params.token);
    await simpanSesiPartner(req, hasil);
    req.flash('ok', `Selamat datang, ${hasil.nama}! Mulai dengan membagikan link referralmu.`);
    res.redirect('/partner');
  } catch (err) {
    if (err.status === 409) return tampil(409, [err.message]);
    throw err;
  }
};

const wajibVerif = () => paketCfg.wajibVerifikasiEmail && emailService.isEnabled();

async function kirimVerifikasiPartner(req, p) {
  const base = urlAplikasi(req);
  if (!emailService.isEnabled() || !base) return false;
  const link = `${base}/partner/verifikasi/${p.token}`;
  try {
    await emailService.kirim({
      ke: p.email,
      judul: 'Verifikasi email pendaftaran Partner TokoAI',
      teks: `Halo ${p.nama},\n\nKlik link ini untuk memverifikasi email pendaftaran Partner TokoAI-mu:\n${link}\n\nSetelah terverifikasi, pendaftaranmu ditinjau admin (biasanya 1x24 jam).\nKalau kamu tidak merasa mendaftar, abaikan email ini.\n\nTokoAI`,
    });
    return true;
  } catch (err) {
    console.error('[partner] gagal kirim verifikasi:', err.message);
    return false;
  }
}

// Email ke partner saat pendaftarannya disetujui. Ditunggu (await) supaya tidak terpotong
// di serverless (Vercel) yang membekukan fungsi setelah respons dikirim.
async function kirimEmailDisetujui(req, p) {
  if (!emailService.isEnabled() || !p.email) return false;
  const base = urlAplikasi(req) || '';
  const s = paketCfg.partner;
  try {
    await emailService.kirim({
      ke: p.email,
      judul: 'Akun Partner TokoAI kamu sudah aktif',
      teks: [
        `Halo ${p.nama},`,
        '',
        'Selamat, pendaftaranmu sebagai Partner Perintis TokoAI sudah disetujui dan akunmu sudah aktif.',
        '',
        `Kode referral : ${p.kode}`,
        `Link referral : ${base}/r/${p.kode}`,
        '',
        `Masuk ke dashboard partner: ${base}/partner/masuk`,
        '(pakai email dan password yang kamu buat waktu mendaftar)',
        '',
        'Di dashboard ada link referral, materi promosi siap pakai, rekap toko, dan komisimu.',
        '',
        'Ringkasan skema:',
        `- Bonus Rp${s.bonusAwal.toLocaleString('id-ID')} untuk tiap toko yang membayar pertama kali`,
        `- Komisi ${s.persenKomisi}% dari setiap pembayaran toko, selama toko itu masih berlangganan`,
        '',
        'Selamat berjualan!',
        'TokoAI',
      ].join('\n'),
    });
    return true;
  } catch (err) {
    console.error('[partner] gagal kirim email persetujuan:', err.message);
    return false;
  }
}

async function kabariAdmin(req, p, jaringan) {
  if (!emailService.isEnabled() || !paketCfg.emailAdmin.length) return;
  const base = urlAplikasi(req) || '';
  await emailService.kirim({
    ke: paketCfg.emailAdmin.join(','),
    judul: `Pendaftar partner baru: ${p.nama}`,
    teks: `${p.nama} (${p.email}) mendaftar sebagai partner.\nJaringan: ${jaringan || '-'}\n\nTinjau di ${base}/admin/partner`,
  }).catch((err) => console.error('[partner] gagal kirim email ke admin:', err.message));
}

// Pendaftaran partner mandiri (publik).
async function infoDaftar() {
  const terisi = await partnerService.jumlahPerintis();
  return { kuota: paketCfg.partner.kuotaPerintis, sisa: Math.max(0, paketCfg.partner.kuotaPerintis - terisi), skema: paketCfg.partner };
}

exports.showDaftar = async (req, res) => {
  if (req.session.partner) return res.redirect('/partner');
  res.render('partner/daftar', { title: 'Daftar partner', errors: [], old: {}, info: await infoDaftar(), selesai: false });
};

exports.daftar = async (req, res) => {
  const errors = [];
  const old = {
    nama: teks(req.body.nama, { wajib: true, maks: 120, label: 'Nama lengkap' }, errors),
    email: String(req.body.email || '').trim().toLowerCase().slice(0, 160),
    noWa: String(req.body.no_wa || '').replace(/[^\d+]/g, '').slice(0, 20),
    jaringan: teks(req.body.jaringan, { wajib: true, maks: 300, label: 'Jaringan pelapak' }, errors),
  };
  const password = String(req.body.password || '');
  if (!EMAIL_RE.test(old.email)) errors.push('Format email tidak valid.');
  if (password.length < bcryptMin) errors.push('Password minimal 8 karakter.');
  if (req.body.setuju !== '1') errors.push('Centang persetujuan perjanjian partner dulu.');
  const tampil = async (status, errs) => res.status(status).render('partner/daftar', { title: 'Daftar partner', errors: errs, old, info: await infoDaftar(), selesai: false });
  if (errors.length) return tampil(422, errors);
  try {
    const p = await partnerService.daftarMandiri({ ...old, password });
    if (wajibVerif()) {
      const terkirim = await kirimVerifikasiPartner(req, p);
      return res.render('partner/daftar', { title: 'Daftar partner', errors: [], old: { email: p.email }, info: await infoDaftar(), selesai: 'verifikasi', terkirim });
    }
    await kabariAdmin(req, p, old.jaringan);
    res.render('partner/daftar', { title: 'Daftar partner', errors: [], old: {}, info: await infoDaftar(), selesai: true });
  } catch (err) {
    if (err.status === 409) return tampil(409, [err.message]);
    throw err;
  }
};

exports.verifikasi = async (req, res) => {
  const p = await partnerService.verifikasiEmail(req.params.token);
  if (p) await kabariAdmin(req, p, p.jaringan);
  res.status(p ? 200 : 410).render('partner/verifikasi', { title: 'Verifikasi email partner', berhasil: Boolean(p), aktif: Boolean(p && p.status === 'aktif') });
};

exports.kirimUlangVerifikasi = async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 160);
  const p = EMAIL_RE.test(email) ? await partnerService.belumVerifByEmail(email) : null;
  if (p) await kirimVerifikasiPartner(req, p);
  res.render('partner/daftar', {
    title: 'Daftar partner', errors: [], old: { email }, info: await infoDaftar(), selesai: 'verifikasi', terkirim: true,
    pesan: 'Kalau email ini terdaftar dan belum terverifikasi, link baru sudah dikirim. Cek kotak masuk dan folder Spam.',
  });
};

exports.showMasuk = (req, res) => {
  if (req.session.partner) return res.redirect('/partner');
  res.render('partner/masuk', { title: 'Masuk partner', error: null, email: '', waAdmin: waAdmin('Halo admin TokoAI, saya partner dan lupa password dashboard partner.') });
};

exports.masuk = async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const p = email && password ? await partnerService.login(email, password) : null;
  if (p && !p.terverifikasi && wajibVerif()) {
    return res.status(403).render('partner/daftar', {
      title: 'Daftar partner', errors: [], old: { email: p.email }, info: await infoDaftar(), selesai: 'verifikasi', terkirim: true,
      pesan: 'Email ini belum diverifikasi. Klik link di email kami, atau kirim ulang link di bawah.',
    });
  }
  if (p && p.status !== 'aktif') {
    return res.status(403).render('partner/masuk', {
      title: 'Masuk partner', email,
      error: p.status === 'menunggu' ? 'Pendaftaranmu masih menunggu persetujuan admin. Kami kabari lewat email setelah disetujui.' : 'Pendaftaran partnermu belum disetujui.',
      waAdmin: waAdmin('Halo admin TokoAI, saya sudah daftar partner dan ingin menanyakan statusnya.'),
    });
  }
  if (!p) {
    return res.status(401).render('partner/masuk', {
      title: 'Masuk partner', error: 'Email atau password salah.', email,
      waAdmin: waAdmin('Halo admin TokoAI, saya partner dan lupa password dashboard partner.'),
    });
  }
  await simpanSesiPartner(req, p);
  res.redirect('/partner');
};

exports.keluar = (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('tokoai.sid');
    res.redirect('/partner/masuk');
  });
};

async function dataPartner(req) {
  const p = await partnerService.byId(req.session.partner.id);
  if (!p) return null;
  return { p, link: tautan(req, p).referral };
}

exports.dashboard = async (req, res, next) => {
  const d = await dataPartner(req);
  if (!d) { delete req.session.partner; return res.redirect('/partner/masuk'); }
  const { p, link } = d;
  const [toko, periode] = await Promise.all([partnerService.tokoPartner(p.id), partnerService.rekap(p.id)]);
  const totalHak = periode.reduce((a, r) => a + r.total, 0);
  const sudahCair = periode.reduce((a, r) => a + (r.dicairkan || 0), 0);
  res.set('Cache-Control', 'no-store');
  res.render('partner/dashboard', {
    title: 'Dashboard partner', tab: 'ringkasan', partner: p, link,
    waBagikan: `https://wa.me/?text=${encodeURIComponent(materiCfg.pesan[0].teks.replace(/\{link\}/g, link))}`,
    toko: toko.map((t) => ({ ...t, status: statusToko(t) })),
    periode: periode.map((r) => ({ ...r, nama: namaBulan(r.periode) })),
    ringkas: {
      toko: toko.length,
      berlangganan: toko.filter((t) => statusToko(t).kelas === 'aktif').length,
      totalHak, sudahCair, belumCair: totalHak - sudahCair,
    },
  });
};

exports.materi = async (req, res) => {
  const d = await dataPartner(req);
  if (!d) { delete req.session.partner; return res.redirect('/partner/masuk'); }
  const { p, link } = d;
  const hariIni = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  const isi = (t) => String(t || '').replace(/\{link\}/g, link);
  res.set('Cache-Control', 'no-store');
  res.render('partner/materi', {
    title: 'Materi promosi', tab: 'materi', partner: p, link,
    materi: materiCfg.materi
      .filter((m) => !m.berlakuSampai || m.berlakuSampai >= hariIni)
      .map((m, i) => ({ ...m, id: 'm' + i, caption: isi(m.caption) })),
    pesan: materiCfg.pesan.map((m, i) => {
      const teks = isi(m.teks);
      return { ...m, id: 'p' + i, teks, wa: `https://wa.me/?text=${encodeURIComponent(teks)}` };
    }),
  });
};
