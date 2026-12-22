// Smoke test end-to-end terhadap server yang sedang berjalan.
// Pakai: BASE_URL=http://localhost:3000 npm run test:smoke  (setelah db:init + db:seed)
require('dotenv').config({ quiet: true });
const assert = require('assert/strict');

const BASE = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const PASSWORD = process.env.SEED_PASSWORD || 'demo12345';

function klien() {
  let cookie = '';
  async function req(path, { method = 'GET', form, json, raw, headers = {} } = {}) {
    const h = { ...headers, cookie };
    let body = raw;
    if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (json) { h['content-type'] = 'application/json'; body = JSON.stringify(json); }
    const res = await fetch(BASE + path, { method, headers: h, body, redirect: 'manual' });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), text: await res.text(), headers: res.headers };
  }
  async function token(path = '/login') {
    const r = await req(path);
    const m = r.text.match(/name="(?:_csrf|csrf-token)" (?:value|content)="([a-f0-9]+)"/);
    assert.ok(m, 'token CSRF tidak ditemukan di ' + path);
    return m[1];
  }
  return { req, token };
}

const hasil = [];
async function uji(nama, fn) {
  try { await fn(); hasil.push(['✔', nama]); } catch (e) { hasil.push(['✘', nama + ' → ' + e.message]); }
}

// Tes alur wajib verifikasi email. Jalankan dengan server yang SMTP-nya aktif (mis. SMTP sink lokal):
//   MAIL_LOG=/tmp/smtpsink/mail.jsonl BASE_URL=http://localhost:3100 node scripts/smoke-verifikasi.js
const fs = require('fs');
const { pool } = require('../src/config/db');
const MAIL_LOG = process.env.MAIL_LOG || '/tmp/smtpsink/mail.jsonl';
async function tungguEmail(ke, pola) {
  for (let i = 0; i < 40; i++) {
    const baris = fs.existsSync(MAIL_LOG) ? fs.readFileSync(MAIL_LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    const m = baris.reverse().find((x) => x.to.includes(ke) && pola.test(x.text || ''));
    if (m) return m;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('email tidak masuk ke ' + ke);
}

(async () => {
  const t0 = Date.now();
  const emailT = `toko-verif-${t0}@contoh.com`;
  const emailP = `partner-verif-${t0}@contoh.com`;
  const k = klien();

  await uji('daftar toko tidak langsung masuk, harus cek email', async () => {
    const t = await k.token('/register');
    const r = await k.req('/register', { method: 'POST', form: { _csrf: t, nama: 'Verif', namaToko: 'Toko Verif', email: emailT, password: 'rahasia123' } });
    assert.equal(r.status, 200); assert.match(r.text, /cek emailmu/i);
    assert.equal((await k.req('/produk')).status, 302, 'belum boleh masuk');
  });

  await uji('login sebelum verifikasi ditahan', async () => {
    const t = await k.token('/login');
    const r = await k.req('/login', { method: 'POST', form: { _csrf: t, email: emailT, password: 'rahasia123' } });
    assert.equal(r.status, 403); assert.match(r.text, /Verifikasi emailmu dulu/);
  });

  await uji('kirim ulang link tidak membocorkan email terdaftar', async () => {
    const t = await k.token('/login');
    const a = await k.req('/verifikasi-email/kirim-ulang-publik', { method: 'POST', form: { _csrf: t, email: 'tidak-ada-' + t0 + '@contoh.com' } });
    const b = await k.req('/verifikasi-email/kirim-ulang-publik', { method: 'POST', form: { _csrf: t, email: emailT } });
    assert.equal(a.status, b.status);
    assert.match(a.text, /Kalau email ini terdaftar/); assert.match(b.text, /Kalau email ini terdaftar/);
  });

  await uji('klik link verifikasi lalu login berhasil', async () => {
    const m = await tungguEmail(emailT, /verifikasi-email\//);
    const link = m.text.match(/https?:\/\/\S+\/verifikasi-email\/[a-f0-9]{64}/)[0];
    const v = await k.req(new URL(link).pathname);
    assert.equal(v.status, 200);
    const t = await k.token('/login');
    const r = await k.req('/login', { method: 'POST', form: { _csrf: t, email: emailT, password: 'rahasia123' } });
    assert.equal(r.status, 302);
    assert.equal((await k.req('/produk')).status, 200);
  });

  const kp = klien();
  await uji('daftar partner harus verifikasi email sebelum ditinjau', async () => {
    const t = await kp.token('/partner/daftar');
    const r = await kp.req('/partner/daftar', { method: 'POST', form: { _csrf: t, nama: 'Partner Verif', email: emailP, password: 'rahasia123', jaringan: 'grup WA', setuju: '1' } });
    assert.match(r.text, /Cek emailmu dulu/);
    const t2 = await kp.token('/partner/masuk');
    const masuk = await kp.req('/partner/masuk', { method: 'POST', form: { _csrf: t2, email: emailP, password: 'rahasia123' } });
    assert.equal(masuk.status, 403); assert.match(masuk.text, /belum diverifikasi/);
    const m = await tungguEmail(emailP, /partner\/verifikasi\//);
    const link = m.text.match(/https?:\/\/\S+\/partner\/verifikasi\/[a-f0-9]{32}/)[0];
    const v = await kp.req(new URL(link).pathname);
    assert.equal(v.status, 200); assert.match(v.text, /ditinjau admin/);
    const ulang = await kp.req(new URL(link).pathname);
    assert.equal(ulang.status, 410, 'link sekali pakai');
    const t3 = await kp.token('/partner/masuk');
    const masuk2 = await kp.req('/partner/masuk', { method: 'POST', form: { _csrf: t3, email: emailP, password: 'rahasia123' } });
    assert.equal(masuk2.status, 403); assert.match(masuk2.text, /menunggu persetujuan/);
  });

  await uji('admin menerima partner → partner dapat email akun aktif lalu bisa login', async () => {
    const ka = klien();
    const t = await ka.token('/login');
    const l = await ka.req('/login', { method: 'POST', form: { _csrf: t, email: 'demo@tokoai.id', password: PASSWORD } });
    assert.equal(l.status, 302, 'admin login');
    const { rows } = await pool.query('SELECT id, kode FROM partner WHERE email = $1', [emailP]);
    const ta = await ka.token('/admin/partner');
    const r = await ka.req(`/admin/partner/${rows[0].id}/putuskan`, { method: 'POST', form: { _csrf: ta, keputusan: 'terima' } });
    assert.equal(r.status, 302);
    const flash = await ka.req('/admin/partner');
    assert.match(flash.text, /Email pemberitahuan sudah dikirim/);
    const m = await tungguEmail(emailP, /sudah aktif/);
    assert.match(m.text, new RegExp('Kode referral : ' + rows[0].kode));
    assert.match(m.text, /\/partner\/masuk/);
    const t3 = await kp.token('/partner/masuk');
    const masuk = await kp.req('/partner/masuk', { method: 'POST', form: { _csrf: t3, email: emailP, password: 'rahasia123' } });
    assert.equal(masuk.status, 302, 'partner bisa login setelah disetujui');
  });

  await pool.query('DELETE FROM users WHERE email = $1', [emailT]);
  await pool.query('DELETE FROM partner WHERE email = $1', [emailP]);
  for (const [s, n] of hasil) console.log(s, n);
  console.log(`${hasil.filter((h) => h[0] === '✔').length}/${hasil.length} lulus`);
  await pool.end();
  process.exit(hasil.some((h) => h[0] === '✘') ? 1 : 0);
})();
