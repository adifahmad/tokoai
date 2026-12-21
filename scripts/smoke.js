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

(async () => {
  const a = klien();
  let csrf;

  await uji('halaman terlindungi redirect ke /login', async () => {
    const r = await a.req('/produk');
    assert.equal(r.status, 302); assert.equal(r.location, '/login');
  });

  await uji('POST tanpa token CSRF ditolak (403)', async () => {
    const r = await a.req('/login', { method: 'POST', form: { email: 'demo@tokoai.id', password: PASSWORD } });
    assert.equal(r.status, 403);
  });

  await uji('login salah ditolak', async () => {
    csrf = await a.token();
    const r = await a.req('/login', { method: 'POST', form: { _csrf: csrf, email: 'demo@tokoai.id', password: 'salah123' } });
    assert.equal(r.status, 401);
  });

  await uji('login akun demo berhasil', async () => {
    csrf = await a.token();
    const r = await a.req('/login', { method: 'POST', form: { _csrf: csrf, email: 'demo@tokoai.id', password: PASSWORD } });
    assert.equal(r.status, 302); assert.equal(r.location, '/');
    csrf = await a.token('/'); // ID sesi berganti setelah login, token ikut baru
  });

  for (const p of ['/', '/aktivitas', '/produk', '/produk?filter=menipis', '/produk/kategori', '/pesanan', '/pesanan?status=baru',
    '/analitik', '/analitik/prediksi', '/analitik/tren', '/pengaturan', '/pengaturan/pembayaran', '/pengaturan/pengiriman']) {
    await uji(`GET ${p} → 200`, async () => {
      const r = await a.req(p);
      assert.equal(r.status, 200, r.text.slice(0, 200));
      assert.ok(!/NaN|undefined/.test(r.text.replace(/<script[\s\S]*?<\/script>/g, '')), 'ada NaN/undefined di halaman');
    });
  }

  let produkId;
  await uji('tambah produk', async () => {
    const r = await a.req('/produk', { method: 'POST', form: { _csrf: csrf, nama: 'Produk Uji Smoke', harga: '100000', stok: '4', kategori_id: '' } });
    assert.equal(r.status, 302);
    const page = await a.req('/produk?cari=Smoke');
    const m = page.text.match(/&#34;id&#34;:(\d+),&#34;nama&#34;:&#34;Produk Uji Smoke/);
    assert.ok(m, 'produk baru tidak muncul'); produkId = m[1];
  });

  await uji('validasi: harga kosong ditolak', async () => {
    await a.req('/produk', { method: 'POST', form: { _csrf: csrf, nama: 'Tanpa Harga', harga: '' } });
    const page = await a.req('/produk?cari=Tanpa%20Harga');
    assert.ok(!page.text.includes('Tanpa Harga</div>'));
  });

  let pesananId;
  await uji('buat pesanan mengurangi stok', async () => {
    const r = await a.req('/pesanan', { method: 'POST', form: { _csrf: csrf, nama_pelanggan: 'Pelanggan Uji', produk_id: produkId, qty: '3' } });
    assert.equal(r.status, 302);
    const page = await a.req('/produk?cari=Smoke');
    assert.match(page.text, /Sisa 1</);
    const list = await a.req('/pesanan?status=baru');
    const m = list.text.match(/Pelanggan Uji[\s\S]*?data-kelola="\{&#34;id&#34;:(\d+)/);
    assert.ok(m, 'pesanan tidak muncul'); pesananId = m[1];
  });

  await uji('pesanan melebihi stok ditolak', async () => {
    await a.req('/pesanan', { method: 'POST', form: { _csrf: csrf, nama_pelanggan: 'Rakus', produk_id: produkId, qty: '5' } });
    const page = await a.req('/pesanan');
    assert.ok(!page.text.includes('Rakus'));
  });

  await uji('transisi status tidak valid ditolak (baru → selesai)', async () => {
    await a.req(`/pesanan/${pesananId}/status`, { method: 'POST', form: { _csrf: csrf, status: 'selesai' } });
    const page = await a.req('/pesanan?status=selesai');
    assert.ok(!page.text.includes('Pelanggan Uji'));
  });

  await uji('batalkan pesanan mengembalikan stok', async () => {
    await a.req(`/pesanan/${pesananId}/status`, { method: 'POST', form: { _csrf: csrf, status: 'batal' } });
    const page = await a.req('/produk?cari=Smoke');
    assert.match(page.text, /Sisa 4</);
  });

  await uji('export CSV', async () => {
    const r = await a.req('/pesanan/export');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/csv/);
    assert.match(r.text, /Order ID/);
  });

  await uji('API chat tanpa token CSRF ditolak', async () => {
    const r = await a.req('/api/chat', { method: 'POST', json: { pesan: 'halo' } });
    assert.equal(r.status, 403);
  });

  await uji('API chat menjawab (atau 503 jika GROQ_API_KEY kosong)', async () => {
    const r = await a.req('/api/chat', { method: 'POST', json: { pesan: 'stok apa yang menipis?' }, headers: { 'x-csrf-token': csrf } });
    if (process.env.GROQ_API_KEY) { assert.equal(r.status, 200); assert.ok(JSON.parse(r.text).balasan); }
    else assert.equal(r.status, 503);
  });

  // Isolasi antar toko: user lain tidak boleh mengubah/menghapus produk toko demo.
  await uji('isolasi data antar toko', async () => {
    const b = klien();
    const t = await b.token('/register');
    const email = `uji${Date.now()}@contoh.id`;
    const r = await b.req('/register', { method: 'POST', form: { _csrf: t, nama: 'Penguji', namaToko: 'Toko Penguji', email, password: 'rahasia123' } });
    assert.equal(r.status, 302);
    const t2 = await b.token('/produk');
    await b.req(`/produk/${produkId}`, { method: 'POST', form: { _csrf: t2, nama: 'DIBAJAK', harga: '1', stok: '0' } });
    await b.req(`/produk/${produkId}/hapus`, { method: 'POST', form: { _csrf: t2 } });
    const own = await b.req('/produk');
    assert.ok(!own.text.includes('Produk Uji Smoke'), 'produk toko lain terlihat');
    const page = await a.req('/produk?cari=Smoke');
    assert.ok(page.text.includes('Produk Uji Smoke') && !page.text.includes('DIBAJAK'), 'produk toko demo berubah');
  });

  await uji('isi otomatis dari chat: validasi & tanpa key AI', async () => {
    const pendek = await a.req('/api/pesanan/ekstrak', { method: 'POST', json: { teks: 'hi' }, headers: { 'x-csrf-token': csrf } });
    assert.equal(pendek.status, 400);
    const r = await a.req('/api/pesanan/ekstrak', { method: 'POST', json: { teks: 'pesan batik 2 a.n. Rina' }, headers: { 'x-csrf-token': csrf } });
    if (process.env.GROQ_API_KEY) assert.equal(r.status, 200);
    else assert.equal(r.status, 503);
  });

  await uji('catatan/alamat pesanan tersimpan', async () => {
    const pid = (await (async () => { const pg = await a.req('/pesanan'); return pg.text.match(/<option value="(\d+)" data-harga/)[1]; })());
    await a.req('/pesanan', { method: 'POST', form: { _csrf: csrf, nama_pelanggan: 'Uji Catatan', produk_id: pid, qty: '1', catatan: 'Jl. Uji No. 7' } });
    const page = await a.req('/pesanan?status=baru');
    assert.match(page.text, /Jl\. Uji No\. 7/);
    const id = page.text.match(/action="\/pesanan\/(\d+)\/status"[\s\S]*?Uji Catatan|Uji Catatan[\s\S]*?action="\/pesanan\/(\d+)\/status"/);
    if (id) await a.req(`/pesanan/${id[1] || id[2]}/status`, { method: 'POST', form: { _csrf: csrf, status: 'batal' } });
  });

  // ---------- Pembayaran & pengiriman ----------
  const { pool: db } = require('../src/config/db');
  let pesananBayar;
  await uji('pengaturan: tambah, ubah, hapus metode pembayaran', async () => {
    await a.req('/pengaturan/pembayaran/tambah', { method: 'POST', form: { _csrf: csrf, nama: 'DANA Uji', detail: '0812000111 a.n. Uji', keterangan: '' } });
    let page = await a.req('/pengaturan/pembayaran');
    assert.match(page.text, /DANA Uji/);
    const blok = page.text.split('class="metode-item').find((x) => x.includes('value="DANA Uji"'));
    const id = blok.match(/name="id" value="(\d+)"/)[1];
    await a.req(`/pengaturan/pembayaran/${id}/hapus`, { method: 'POST', form: { _csrf: csrf } });
    page = await a.req('/pengaturan/pembayaran');
    assert.ok(!page.text.includes('DANA Uji'));
  });

  await uji('nomor WA toko divalidasi', async () => {
    const t = await a.token('/pengaturan');
    await a.req('/pengaturan', { method: 'POST', form: { _csrf: t, nama: 'Kriya Nusantara', ambang_stok: '5', no_wa: 'abc' } });
    let { rows: [r] } = await db.query("SELECT no_wa FROM toko t JOIN users u ON u.id=t.user_id WHERE u.email='demo@tokoai.id'");
    assert.notEqual(r.no_wa, 'abc');
    await a.req('/pengaturan', { method: 'POST', form: { _csrf: t, nama: 'Kriya Nusantara', kategori_usaha: 'Batik & Kerajinan', kota: 'Yogyakarta', ambang_stok: '5', no_wa: '0812-3456-7890' } });
    ({ rows: [r] } = await db.query("SELECT no_wa FROM toko t JOIN users u ON u.id=t.user_id WHERE u.email='demo@tokoai.id'"));
    assert.equal(r.no_wa, '6281234567890');
  });

  await uji('pesanan menyimpan ongkir, kurir & metode bayar', async () => {
    const pg = await a.req('/pesanan');
    const pid = pg.text.match(/<option value="(\d+)" data-harga="(\d+)"/);
    const metodeId = pg.text.match(/name="metode_bayar">[\s\S]*?<option value="(\d+)">/)[1];
    await a.req('/pesanan', { method: 'POST', form: { _csrf: csrf, nama_pelanggan: 'Uji Bayar', kontak: '081299988877', produk_id: pid[1], qty: '1', ongkir: '12000', kurir: 'JNE', metode_bayar: metodeId } });
    const { rows: [o] } = await db.query("SELECT * FROM pesanan WHERE nama_pelanggan='Uji Bayar' ORDER BY id DESC LIMIT 1");
    assert.equal(Number(o.ongkir), 12000); assert.equal(o.kurir, 'JNE'); assert.ok(o.metode_bayar);
    assert.equal(o.status_bayar, 'belum'); assert.match(o.token, /^[a-f0-9]{32}$/);
    pesananBayar = o;
    const list = await a.req('/pesanan?bayar=belum');
    assert.match(list.text, /Uji Bayar/); assert.match(list.text, /wa\.me\/6281299988877/);
  });

  await uji('metode bayar milik toko lain ditolak', async () => {
    const pg = await a.req('/pesanan');
    const pid = pg.text.match(/<option value="(\d+)" data-harga/)[1];
    const { rows: [m] } = await db.query("SELECT m.id FROM metode_pembayaran m JOIN toko t ON t.id=m.toko_id JOIN users u ON u.id=t.user_id WHERE u.email <> 'demo@tokoai.id' LIMIT 1");
    await a.req('/pesanan', { method: 'POST', form: { _csrf: csrf, nama_pelanggan: 'Uji Metode Asing', produk_id: pid, qty: '1', metode_bayar: String(m.id) } });
    const { rows } = await db.query("SELECT id FROM pesanan WHERE nama_pelanggan='Uji Metode Asing'");
    assert.equal(rows.length, 0);
  });

  await uji('nota publik terbuka tanpa login, token salah 404', async () => {
    const tamu = klien();
    const r = await tamu.req(`/nota/${pesananBayar.token}`);
    assert.equal(r.status, 200);
    assert.match(r.text, /Menunggu pembayaran/); assert.match(r.text, /Total bayar/);
    assert.match(r.text, /wa\.me\/6281234567890/);
    const salah = await tamu.req('/nota/' + '0'.repeat(32));
    assert.equal(salah.status, 404);
  });

  await uji('toko lain tidak bisa menandai lunas / mengisi resi', async () => {
    const b = klien();
    const tr = await b.token('/register');
    await b.req('/register', { method: 'POST', form: { _csrf: tr, nama: 'Penyusup', namaToko: 'Toko Penyusup', email: `susup${Date.now()}@contoh.id`, password: 'rahasia123' } });
    const t2 = await b.token('/pesanan');
    await b.req(`/pesanan/${pesananBayar.id}/bayar`, { method: 'POST', form: { _csrf: t2, lunas: '1' } });
    await b.req(`/pesanan/${pesananBayar.id}/resi`, { method: 'POST', form: { _csrf: t2, resi: 'BAJAK' } });
    const { rows: [o] } = await db.query('SELECT status_bayar, resi FROM pesanan WHERE id=$1', [pesananBayar.id]);
    assert.equal(o.status_bayar, 'belum'); assert.equal(o.resi, null);
  });

  await uji('QRIS: tolak file palsu, simpan PNG, tampil di nota publik', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const palsu = await a.req('/api/pengaturan/qris', { method: 'POST', raw: Buffer.from('<script>alert(1)</script>'), headers: { 'content-type': 'image/png', 'x-csrf-token': csrf } });
    assert.equal(palsu.status, 400);
    const tanpaCsrf = await a.req('/api/pengaturan/qris', { method: 'POST', raw: png, headers: { 'content-type': 'image/png' } });
    assert.equal(tanpaCsrf.status, 403);
    const ok = await a.req('/api/pengaturan/qris', { method: 'POST', raw: png, headers: { 'content-type': 'image/png', 'x-csrf-token': csrf } });
    assert.equal(ok.status, 200);
    const g = await a.req('/pengaturan/qris');
    assert.equal(g.status, 200); assert.equal(g.headers.get('content-type'), 'image/png');
    // pesanan dengan metode QRIS -> gambar muncul di nota
    const { rows: [m] } = await db.query("SELECT m.id FROM metode_pembayaran m JOIN toko t ON t.id=m.toko_id JOIN users u ON u.id=t.user_id WHERE u.email='demo@tokoai.id' AND m.nama ILIKE '%qris%' AND m.aktif");
    const pid = (await a.req('/pesanan')).text.match(/<option value="(\d+)" data-harga/)[1];
    await a.req('/pesanan', { method: 'POST', form: { _csrf: csrf, nama_pelanggan: 'Uji QRIS', produk_id: pid, qty: '1', metode_bayar: String(m.id) } });
    const { rows: [o] } = await db.query("SELECT id, token FROM pesanan WHERE nama_pelanggan='Uji QRIS' ORDER BY id DESC LIMIT 1");
    const tamu = klien();
    const nota = await tamu.req(`/nota/${o.token}`);
    assert.match(nota.text, new RegExp(`/nota/${o.token}/qris`));
    const img = await tamu.req(`/nota/${o.token}/qris`);
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
    await a.req('/pengaturan/qris/hapus', { method: 'POST', form: { _csrf: csrf } });
    assert.equal((await tamu.req(`/nota/${o.token}/qris`)).status, 404);
    await a.req(`/pesanan/${o.id}/status`, { method: 'POST', form: { _csrf: csrf, status: 'batal' } });
    await db.query("DELETE FROM pesanan WHERE nama_pelanggan='Uji QRIS'");
  });

  await uji('tandai lunas, kirim dengan resi, nota ikut berubah', async () => {
    await a.req(`/pesanan/${pesananBayar.id}/bayar`, { method: 'POST', form: { _csrf: csrf, lunas: '1' } });
    await a.req(`/pesanan/${pesananBayar.id}/status`, { method: 'POST', form: { _csrf: csrf, status: 'diproses' } });
    await a.req(`/pesanan/${pesananBayar.id}/status`, { method: 'POST', form: { _csrf: csrf, status: 'dikirim', kurir: 'SiCepat', resi: 'SC123456' } });
    const { rows: [o] } = await db.query('SELECT status, status_bayar, kurir, resi FROM pesanan WHERE id=$1', [pesananBayar.id]);
    assert.deepEqual([o.status, o.status_bayar, o.kurir, o.resi], ['dikirim', 'lunas', 'SiCepat', 'SC123456']);
    const nota = await klien().req(`/nota/${pesananBayar.token}`);
    assert.match(nota.text, /Lunas/); assert.match(nota.text, /SC123456/);
    const list = await a.req('/pesanan?status=dikirim');
    assert.match(list.text, /waResi&#34;:&#34;https:\/\/wa\.me\//);
    await db.query("DELETE FROM pesanan WHERE nama_pelanggan='Uji Bayar'");
  });

  await uji('tool AI baru jalan & tidak bocor ke toko lain', async () => {
    const tools = require('../src/services/ai/tools');
    const { rows: [demo] } = await db.query("SELECT t.id FROM toko t JOIN users u ON u.id=t.user_id WHERE u.email='demo@tokoai.id'");
    const { rows: [lain] } = await db.query("SELECT t.id FROM toko t JOIN users u ON u.id=t.user_id WHERE u.email <> 'demo@tokoai.id' LIMIT 1");
    const { rows: [ps] } = await db.query('SELECT kode FROM pesanan WHERE toko_id=$1 ORDER BY id DESC LIMIT 1', [demo.id]);
    for (const [nama, args] of [['ringkasan_hari_ini', '{}'], ['tren_produk', '{"hari":1}'], ['tren_produk', '{"hari":"abc"}'],
      ['penjualan_harian', '{"hari":500}'], ['status_pembayaran', '{}'], ['pelanggan_teratas', '{}'],
      ['penjualan_per_kategori', '{}'], ['produk_tidak_laku', '{}']]) {
      const r = await tools.jalankan(demo.id, nama, args);
      assert.ok(r && !r.error, `${nama} gagal`);
    }
    const sendiri = await tools.jalankan(demo.id, 'detail_pesanan', JSON.stringify({ kode: ps.kode }));
    assert.equal(sendiri.ditemukan, true);
    const bocor = await tools.jalankan(lain.id, 'detail_pesanan', JSON.stringify({ kode: ps.kode }));
    assert.ok(!bocor.ditemukan || bocor.pelanggan !== sendiri.pelanggan || bocor.subtotal !== sendiri.subtotal);
    const { rows: [punyaLain] } = await db.query('SELECT 1 FROM pesanan WHERE toko_id=$1 AND kode=$2', [lain.id, ps.kode]);
    if (!punyaLain) assert.equal(bocor.ditemukan, false);
  });

  // ---------- Lupa password ----------
  await uji('lupa password: jawaban sama untuk email terdaftar & tidak', async () => {
    const tamu = klien();
    const login = await tamu.req('/login');
    assert.match(login.text, /href="\/lupa-password"/);
    const t1 = await tamu.token('/lupa-password');
    const ada = await tamu.req('/lupa-password', { method: 'POST', form: { _csrf: t1, email: 'demo@tokoai.id' } });
    const t2 = await tamu.token('/lupa-password');
    const tidak = await tamu.req('/lupa-password', { method: 'POST', form: { _csrf: t2, email: 'tidakada@contoh.id' } });
    const isi = (x) => x.text.replace(/demo@tokoai\.id|tidakada@contoh\.id|name="_csrf" value="[a-f0-9]+"|content="[a-f0-9]{30,}"/g, '');
    assert.equal(ada.status, 200); assert.equal(tidak.status, 200);
    assert.equal(isi(ada), isi(tidak));
  });

  await uji('reset password: sekali pakai, kedaluwarsa ditolak, sesi lama keluar', async () => {
    const reset = require('../src/services/resetPasswordService');
    const email = `reset${Date.now()}@contoh.id`;
    const lama = klien();
    const tr = await lama.token('/register');
    await lama.req('/register', { method: 'POST', form: { _csrf: tr, nama: 'Uji Reset', namaToko: 'Toko Reset', email, password: 'passwordlama1' } });
    assert.equal((await lama.req('/produk')).status, 200);
    const { rows: [u] } = await db.query('SELECT id FROM users WHERE email=$1', [email]);

    const salah = await klien().req('/reset-password/' + '0'.repeat(64));
    assert.match(salah.text, /tidak berlaku/);

    // kedaluwarsa
    const exp = await reset.buatToken(u.id, 'email');
    await db.query("UPDATE reset_password SET kedaluwarsa = now() - interval '1 minute' WHERE user_id=$1", [u.id]);
    assert.match((await klien().req('/reset-password/' + exp.token)).text, /tidak berlaku/);

    const { token } = await reset.buatToken(u.id, 'email');
    const tamu = klien();
    const form = await tamu.req('/reset-password/' + token);
    assert.match(form.text, /Buat password baru/);
    const tk = await tamu.token('/reset-password/' + token);
    const beda = await tamu.req('/reset-password/' + token, { method: 'POST', form: { _csrf: tk, password: 'passwordbaru1', konfirmasi: 'lain12345' } });
    assert.equal(beda.status, 422);
    const ok = await tamu.req('/reset-password/' + token, { method: 'POST', form: { _csrf: tk, password: 'passwordbaru1', konfirmasi: 'passwordbaru1' } });
    assert.equal(ok.status, 302); assert.match(ok.headers.get('location'), /\/login\?reset=1/);
    // link tidak bisa dipakai lagi
    const ulang = await tamu.req('/reset-password/' + token, { method: 'POST', form: { _csrf: tk, password: 'passwordketiga1', konfirmasi: 'passwordketiga1' } });
    assert.equal(ulang.status, 410);
    // sesi lama di perangkat lain ikut keluar
    assert.equal((await lama.req('/produk')).status, 302);
    // password lama ditolak, password baru diterima
    const k = klien();
    let tl = await k.token('/login');
    assert.equal((await k.req('/login', { method: 'POST', form: { _csrf: tl, email, password: 'passwordlama1' } })).status, 401);
    tl = await k.token('/login');
    assert.equal((await k.req('/login', { method: 'POST', form: { _csrf: tl, email, password: 'passwordbaru1' } })).status, 302);
    // database hanya menyimpan hash token
    const { rows } = await db.query('SELECT token_hash FROM reset_password WHERE user_id=$1', [u.id]);
    assert.ok(rows.every((r) => r.token_hash !== token));
  });

  await uji('verifikasi email: sekali pakai, token salah ditolak, kirim ulang butuh CSRF', async () => {
    const ver = require('../src/services/verifikasiEmailService');
    const email = `verif${Date.now()}@contoh.id`;
    const k = klien();
    const tr = await k.token('/register');
    await k.req('/register', { method: 'POST', form: { _csrf: tr, nama: 'Uji Verif', namaToko: 'Toko Verif', email, password: 'rahasia1234' } });
    const { rows: [u] } = await db.query('SELECT id, email_terverifikasi_at FROM users WHERE email=$1', [email]);
    assert.equal(u.email_terverifikasi_at, null);
    assert.equal((await klien().req('/verifikasi-email/' + 'f'.repeat(64))).status, 410);
    const token = await ver.buatToken(u.id);
    const ok = await klien().req('/verifikasi-email/' + token);
    assert.equal(ok.status, 200); assert.match(ok.text, /Email terverifikasi/);
    assert.equal((await klien().req('/verifikasi-email/' + token)).status, 410);
    const { rows: [u2] } = await db.query('SELECT email_terverifikasi_at FROM users WHERE id=$1', [u.id]);
    assert.ok(u2.email_terverifikasi_at);
    const tanpa = await k.req('/verifikasi-email/kirim-ulang', { method: 'POST', form: {} });
    assert.equal(tanpa.status, 403);
  });

  // ---------- Paket Gratis / Premium ----------
  const { pool } = require('../src/config/db');
  const c = klien();
  const emailC = `paket${Date.now()}@contoh.id`;
  let tokoC;
  await uji('toko baru dapat masa coba Premium', async () => {
    const t = await c.token('/register');
    const r = await c.req('/register', { method: 'POST', form: { _csrf: t, nama: 'Uji Paket', namaToko: 'Toko Paket', email: emailC, password: 'rahasia123' } });
    assert.equal(r.status, 302);
    const page = await c.req('/pengaturan/paket');
    assert.match(page.text, /masa coba/i);
    tokoC = (await pool.query('SELECT t.id FROM toko t JOIN users u ON u.id = t.user_id WHERE u.email = $1', [emailC])).rows[0].id;
  });

  await uji('setelah masa coba habis, toko jadi Gratis', async () => {
    await pool.query("UPDATE toko SET premium_sampai = now() - interval '1 day' WHERE id = $1", [tokoC]);
    const page = await c.req('/pengaturan/paket');
    assert.match(page.text, /<h3>Gratis<\/h3>/);
  });

  let csrfC;
  await uji('kuota AI paket Gratis ditegakkan', async () => {
    csrfC = await c.token('/pengaturan/paket');
    await pool.query(
      `INSERT INTO ai_pemakaian (toko_id, tanggal, jenis, jumlah) VALUES ($1, (now() AT TIME ZONE 'Asia/Jakarta')::date, 'chat', 5)
       ON CONFLICT (toko_id, tanggal, jenis) DO UPDATE SET jumlah = 5`, [tokoC]);
    const r = await c.req('/api/chat', { method: 'POST', json: { pesan: 'halo' }, headers: { 'x-csrf-token': csrfC } });
    assert.equal(r.status, 403);
    assert.equal(JSON.parse(r.text).upgrade, true);
  });

  await uji('caption AI terkunci di paket Gratis', async () => {
    await c.req('/produk', { method: 'POST', form: { _csrf: csrfC, nama: 'Produk Paket', harga: '10000', stok: '1' } });
    const pid = (await pool.query('SELECT id FROM produk WHERE toko_id = $1 LIMIT 1', [tokoC])).rows[0].id;
    const r = await c.req(`/api/produk/${pid}/caption`, { method: 'POST', json: {}, headers: { 'x-csrf-token': csrfC } });
    assert.equal(r.status, 403);
  });

  // ---------- Tambah banyak produk ----------
  const jsonC = (path, body) => c.req(path, { method: 'POST', json: body, headers: { 'x-csrf-token': csrfC } });
  await uji('halaman tambah banyak & template CSV tersedia', async () => {
    const page = await c.req('/produk/impor');
    assert.equal(page.status, 200); assert.match(page.text, /Tambah Banyak Produk/);
    const csv = await c.req('/produk/template.csv');
    assert.equal(csv.status, 200); assert.match(csv.headers.get('content-type'), /text\/csv/);
  });

  await uji('tempel tabel terbaca tanpa AI, nama dobel ditandai', async () => {
    const r = await jsonC('/api/produk/baca', { teks: 'Nama\tHarga\tStok\tKategori\nKaos Impor\tRp75.000\t20\tPakaian Impor\nProduk Paket\t10000\t1\t' });
    assert.equal(r.status, 200);
    const d = JSON.parse(r.text);
    assert.equal(d.sumber, 'tabel'); assert.equal(d.produk.length, 2);
    assert.deepEqual([d.produk[0].harga, d.produk[0].sudahAda, d.produk[1].sudahAda], [75000, false, true]);
  });

  await uji('teks bebas tanpa key AI dijawab dengan arahan format', async () => {
    const r = await jsonC('/api/produk/baca', { teks: 'kaos polos hitam 75rb ready 20' });
    if (process.env.GROQ_API_KEY) assert.ok([200, 403].includes(r.status) || r.status === 422);
    else { assert.equal(r.status, 422); assert.match(JSON.parse(r.text).error, /format tabel/); }
  });

  await uji('simpan banyak: validasi, kategori baru, milik toko sendiri', async () => {
    const salah = await jsonC('/api/produk/simpan-banyak', { produk: [{ nama: 'Tanpa Harga', harga: null }] });
    assert.equal(salah.status, 400);
    const r = await jsonC('/api/produk/simpan-banyak', { produk: [
      { nama: 'Kaos Impor', harga: 75000, stok: 20, kategori: 'Pakaian Impor' },
      { nama: 'Topi Impor', harga: 30000, stok: 5, kategori: 'pakaian impor' },
    ] });
    assert.equal(r.status, 200); assert.equal(JSON.parse(r.text).jumlah, 2);
    const { rows } = await pool.query(
      `SELECT p.nama, k.nama AS kat FROM produk p JOIN kategori k ON k.id = p.kategori_id WHERE p.toko_id = $1 AND p.nama LIKE '%Impor' ORDER BY p.nama`, [tokoC]);
    assert.equal(rows.length, 2); assert.equal(rows[0].kat, rows[1].kat); // satu kategori, tidak dobel
  });

  await uji('simpan banyak menolak melebihi sisa slot Gratis', async () => {
    const banyak = Array.from({ length: 40 }, (_, i) => ({ nama: 'Massal ' + i, harga: 1000, stok: 1 }));
    const r = await jsonC('/api/produk/simpan-banyak', { produk: banyak });
    assert.equal(r.status, 403); assert.equal(JSON.parse(r.text).upgrade, true);
    const { rows: [n] } = await pool.query(`SELECT COUNT(*)::int AS n FROM produk WHERE toko_id = $1 AND nama LIKE 'Massal %'`, [tokoC]);
    assert.equal(n.n, 0);
    await pool.query(`DELETE FROM produk WHERE toko_id = $1 AND nama LIKE '%Impor'`, [tokoC]);
  });

  await uji('batas 30 produk paket Gratis', async () => {
    await pool.query(`INSERT INTO produk (toko_id, nama, harga, stok) SELECT $1, 'Isi ' || g, 1000, 1 FROM generate_series(1, 29) g`, [tokoC]);
    const r = await c.req('/produk', { method: 'POST', form: { _csrf: csrfC, nama: 'Produk ke-31', harga: '1000', stok: '1' } });
    assert.equal(r.location, '/pengaturan/paket');
    const n = (await pool.query('SELECT COUNT(*)::int AS n FROM produk WHERE toko_id = $1', [tokoC])).rows[0].n;
    assert.equal(n, 30);
  });

  await uji('halaman admin tertutup untuk pengguna biasa', async () => {
    const r = await c.req('/admin');
    assert.equal(r.status, 404);
  });

  if ((process.env.ADMIN_EMAILS || '').toLowerCase().includes('demo@tokoai.id')) {
    await uji('admin mengaktifkan Premium, kuota ikut naik', async () => {
      const page = await a.req('/admin');
      assert.equal(page.status, 200);
      const r = await a.req(`/admin/toko/${tokoC}/premium`, { method: 'POST', form: { _csrf: csrf, hari: '30' } });
      assert.equal(r.status, 302);
      const paket = await c.req('/pengaturan/paket');
      assert.match(paket.text, /<h3>Premium<\/h3>/);
      const chat = await c.req('/api/chat', { method: 'POST', json: { pesan: 'halo' }, headers: { 'x-csrf-token': csrfC } });
      assert.notEqual(chat.status, 403);
    });

    // ---------- Program partner ----------
    await pool.query(`DELETE FROM partner WHERE nama = 'Partner Smoke'`);
    const emailR = 'smoke-ref-' + Date.now() + '@contoh.com';
    let partnerR, tokoR;
    await uji('admin menambah partner dengan kode referral', async () => {
      const r = await a.req('/admin/partner', { method: 'POST', form: { _csrf: csrf, nama: 'Partner Smoke', no_wa: '081200000000' } });
      assert.equal(r.status, 302);
      const { rows: [p] } = await pool.query(`SELECT * FROM partner WHERE nama = 'Partner Smoke'`);
      assert.ok(p, 'partner tidak tersimpan'); partnerR = p;
      assert.match(p.kode, /^[A-HJKMNP-Z2-9]{6}$/);
      assert.equal(p.bonus_awal, 15000); assert.equal(p.persen_komisi, 30);
      const page = await a.req('/admin/partner');
      assert.equal(page.status, 200); assert.ok(page.text.includes('/r/' + p.kode));
    });

    await uji('link referral mengisi kode di form daftar', async () => {
      const d = klien();
      const r = await d.req('/r/' + partnerR.kode.toLowerCase());
      assert.equal(r.status, 302); assert.equal(r.location, '/register?ref=' + partnerR.kode);
      const page = await d.req(r.location);
      assert.ok(page.text.includes(`name="ref" value="${partnerR.kode}"`));
    });

    await uji('kode referral salah ditolak saat daftar', async () => {
      const d = klien();
      const t = await d.token('/register');
      const r = await d.req('/register', { method: 'POST', form: { _csrf: t, nama: 'X', namaToko: 'Y', email: 'x' + emailR, password: 'rahasia123', ref: 'TIDAKADA' } });
      assert.equal(r.status, 422); assert.match(r.text, /Kode referral tidak ditemukan/);
    });

    await uji('daftar lewat kode referral tercatat ke partner', async () => {
      const d = klien();
      const t = await d.token('/register?ref=' + partnerR.kode);
      const r = await d.req('/register', { method: 'POST', form: { _csrf: t, nama: 'Pemilik Ref', namaToko: 'Toko Ref Smoke', email: emailR, password: 'rahasia123', ref: partnerR.kode } });
      assert.equal(r.status, 302);
      const { rows: [t2] } = await pool.query('SELECT t.id, t.partner_id FROM toko t JOIN users u ON u.id = t.user_id WHERE u.email = $1', [emailR]);
      assert.equal(t2.partner_id, partnerR.id); tokoR = t2.id;
    });

    await uji('pembayaran pertama dapat bonus + komisi, berikutnya komisi saja', async () => {
      await a.req(`/admin/toko/${tokoR}/premium`, { method: 'POST', form: { _csrf: csrf, hari: '30', jumlah: '12.000' } });
      await a.req(`/admin/toko/${tokoR}/premium`, { method: 'POST', form: { _csrf: csrf, hari: '30', jumlah: '12000' } });
      await a.req(`/admin/toko/${tokoR}/premium`, { method: 'POST', form: { _csrf: csrf, hari: '30', jumlah: '0' } });
      const { rows } = await pool.query('SELECT jumlah, bonus, komisi, partner_id FROM pembayaran_langganan WHERE toko_id = $1 ORDER BY id', [tokoR]);
      assert.equal(rows.length, 2, 'Premium gratis (0) tidak boleh dicatat sebagai pembayaran');
      assert.deepEqual(rows.map((b) => [b.jumlah, b.bonus, b.komisi, b.partner_id]), [[12000, 15000, 3600, partnerR.id], [12000, 0, 3600, partnerR.id]]);
    });

    const emailP = 'partner-' + Date.now() + '@contoh.com';
    await uji('partner aktivasi lewat link, lalu dashboard tampil tanpa data pribadi', async () => {
      const d = klien();
      const form = await d.req('/partner/' + partnerR.token);
      assert.equal(form.status, 200); assert.match(form.text, /Aktifkan akun partner/);
      const t = await d.token('/partner/' + partnerR.token);
      const beda = await d.req('/partner/' + partnerR.token, { method: 'POST', form: { _csrf: t, email: emailP, password: 'rahasia123', konfirmasi: 'beda12345' } });
      assert.equal(beda.status, 422);
      const r = await d.req('/partner/' + partnerR.token, { method: 'POST', form: { _csrf: t, email: emailP, password: 'rahasia123', konfirmasi: 'rahasia123' } });
      assert.equal(r.status, 302); assert.equal(r.location, '/partner');
      const dash = await d.req('/partner');
      assert.equal(dash.status, 200);
      assert.match(dash.text, /Toko Ref Smoke/); assert.match(dash.text, /Rp22\.200/);
      assert.ok(!dash.text.includes(emailR), 'email pemilik toko tidak boleh tampil');
      const materi = await d.req('/partner/materi');
      assert.equal(materi.status, 200);
      assert.ok(materi.text.includes('/r/' + partnerR.kode), 'caption harus berisi link referral partner');
      // link aktivasi sekali pakai
      assert.match((await klien().req('/partner/' + partnerR.token)).text, /tidak berlaku/);
    });

    await uji('dashboard partner wajib login; login partner salah ditolak', async () => {
      const d = klien();
      const r = await d.req('/partner');
      assert.equal(r.status, 302); assert.equal(r.location, '/partner/masuk');
      const t = await d.token('/partner/masuk');
      const salah = await d.req('/partner/masuk', { method: 'POST', form: { _csrf: t, email: emailP, password: 'salah1234' } });
      assert.equal(salah.status, 401);
      const t2 = await d.token('/partner/masuk');
      const ok = await d.req('/partner/masuk', { method: 'POST', form: { _csrf: t2, email: emailP, password: 'rahasia123' } });
      assert.equal(ok.status, 302); assert.equal(ok.location, '/partner');
      // akun toko biasa tidak bisa login sebagai partner
      assert.equal((await d.req('/admin')).status, 302);
    });

    await uji('reset akses: password lama mati, link aktivasi baru jalan', async () => {
      const r = await a.req(`/admin/partner/${partnerR.id}/ganti-link`, { method: 'POST', form: { _csrf: csrf } });
      assert.equal(r.status, 302);
      const { rows: [p] } = await pool.query('SELECT token, password_hash FROM partner WHERE id = $1', [partnerR.id]);
      assert.equal(p.password_hash, null);
      const d = klien();
      const t = await d.token('/partner/masuk');
      assert.equal((await d.req('/partner/masuk', { method: 'POST', form: { _csrf: t, email: emailP, password: 'rahasia123' } })).status, 401);
      assert.match((await d.req('/partner/' + p.token)).text, /Aktifkan akun partner/);
    });

    await uji('komisi bulan berjalan tidak bisa ditandai dibayar, bulan lalu bisa', async () => {
      const periodeIni = (await pool.query(`SELECT to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS p`)).rows[0].p;
      const tolak = await a.req(`/admin/partner/${partnerR.id}/cairkan`, { method: 'POST', form: { _csrf: csrf, periode: periodeIni } });
      assert.equal(tolak.status, 302);
      assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM pencairan_komisi WHERE partner_id = $1', [partnerR.id])).rows[0].n, 0);
      await pool.query(`UPDATE pembayaran_langganan SET dibayar_at = dibayar_at - interval '40 days' WHERE toko_id = $1`, [tokoR]);
      const lalu = (await pool.query(`SELECT to_char((now() - interval '40 days') AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS p`)).rows[0].p;
      await a.req(`/admin/partner/${partnerR.id}/cairkan`, { method: 'POST', form: { _csrf: csrf, periode: lalu } });
      const { rows: [c] } = await pool.query('SELECT jumlah FROM pencairan_komisi WHERE partner_id = $1 AND periode = $2', [partnerR.id, lalu]);
      assert.equal(c && c.jumlah, 22200);
    });

    await uji('partner nonaktif: kode tidak bisa dipakai lagi', async () => {
      await a.req(`/admin/partner/${partnerR.id}/aktif`, { method: 'POST', form: { _csrf: csrf, aktif: '0' } });
      const d = klien();
      const t = await d.token('/register');
      const r = await d.req('/register', { method: 'POST', form: { _csrf: t, nama: 'X', namaToko: 'Y', email: 'y' + emailR, password: 'rahasia123', ref: partnerR.kode } });
      assert.equal(r.status, 422);
    });

    // ---------- Pendaftaran partner mandiri ----------
    const emailD = 'daftar-partner-' + Date.now() + '@contoh.com';
    await uji('calon partner daftar sendiri, belum bisa login sebelum disetujui', async () => {
      const d = klien();
      const page = await d.req('/partner/daftar');
      assert.equal(page.status, 200); assert.match(page.text, /perjanjian-partner\.pdf/);
      const t = await d.token('/partner/daftar');
      const tanpaSetuju = await d.req('/partner/daftar', { method: 'POST', form: { _csrf: t, nama: 'Dina Partner', email: emailD, password: 'rahasia123', jaringan: 'Grup WA reseller 100 orang' } });
      assert.equal(tanpaSetuju.status, 422);
      const ok = await d.req('/partner/daftar', { method: 'POST', form: { _csrf: t, nama: 'Dina Partner', email: emailD, password: 'rahasia123', jaringan: 'Grup WA reseller 100 orang', setuju: '1' } });
      assert.equal(ok.status, 200); assert.match(ok.text, /Pendaftaran terkirim/);
      const { rows: [p] } = await pool.query('SELECT status, aktif, setuju_at, kode FROM partner WHERE email = $1', [emailD]);
      assert.equal(p.status, 'menunggu'); assert.equal(p.aktif, false); assert.ok(p.setuju_at);
      const t2 = await d.token('/partner/masuk');
      const masuk = await d.req('/partner/masuk', { method: 'POST', form: { _csrf: t2, email: emailD, password: 'rahasia123' } });
      assert.equal(masuk.status, 403); assert.match(masuk.text, /menunggu persetujuan/);
      const kodeBelumAktif = await klien().req('/r/' + p.kode);
      assert.equal(kodeBelumAktif.status, 302);
    });

    await uji('admin menerima pendaftar, partner bisa login dan kodenya aktif', async () => {
      const { rows: [p] } = await pool.query('SELECT id, kode FROM partner WHERE email = $1', [emailD]);
      assert.match((await a.req('/admin/partner')).text, /Pendaftar baru, menunggu persetujuan/);
      await a.req(`/admin/partner/${p.id}/putuskan`, { method: 'POST', form: { _csrf: csrf, keputusan: 'terima' } });
      const { rows: [q] } = await pool.query('SELECT status, aktif FROM partner WHERE id = $1', [p.id]);
      assert.equal(q.status, 'aktif'); assert.equal(q.aktif, true);
      const d = klien();
      const t = await d.token('/partner/masuk');
      const masuk = await d.req('/partner/masuk', { method: 'POST', form: { _csrf: t, email: emailD, password: 'rahasia123' } });
      assert.equal(masuk.status, 302); assert.equal(masuk.location, '/partner');
      const dobel = await klien();
      const t4 = await dobel.token('/partner/daftar');
      const sama = await dobel.req('/partner/daftar', { method: 'POST', form: { _csrf: t4, nama: 'X', email: emailD, password: 'rahasia123', jaringan: 'x', setuju: '1' } });
      assert.equal(sama.status, 409);
    });
    await pool.query('DELETE FROM partner WHERE email = $1', [emailD]);

    // ---------- Bayar Premium lewat aplikasi ----------
    const emailB = 'smoke-bayar-' + Date.now() + '@contoh.com';
    const pngB = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const bk = klien();
    let tokoB, csrfB;
    await uji('toko upload bukti bayar, jumlah dihitung dari lama langganan', async () => {
      const t = await bk.token('/register');
      await bk.req('/register', { method: 'POST', form: { _csrf: t, nama: 'Pemilik Bayar', namaToko: 'Toko Bayar Smoke', email: emailB, password: 'rahasia123' } });
      tokoB = (await pool.query('SELECT t.id FROM toko t JOIN users u ON u.id = t.user_id WHERE u.email = $1', [emailB])).rows[0].id;
      csrfB = await bk.token('/pengaturan/paket');
      const page = await bk.req('/pengaturan/paket');
      assert.match(page.text, /Upload foto bukti bayar/);
      const salah = await bk.req('/api/langganan/bukti?hari=7', { method: 'POST', raw: pngB, headers: { 'content-type': 'image/png', 'x-csrf-token': csrfB } });
      assert.equal(salah.status, 400);
      const ok = await bk.req('/api/langganan/bukti?hari=90', { method: 'POST', raw: pngB, headers: { 'content-type': 'image/png', 'x-csrf-token': csrfB } });
      assert.equal(ok.status, 200);
      const dobel = await bk.req('/api/langganan/bukti?hari=30', { method: 'POST', raw: pngB, headers: { 'content-type': 'image/png', 'x-csrf-token': csrfB } });
      assert.equal(dobel.status, 400, 'tidak boleh dua permintaan menunggu');
      const { rows: [b] } = await pool.query(`SELECT * FROM permintaan_bayar WHERE toko_id = $1 AND status = 'menunggu'`, [tokoB]);
      const harga = require('../src/config/paket').hargaBulanan;
      assert.equal(b.hari, 90); assert.equal(b.jumlah, harga * 3);
      assert.match((await bk.req('/pengaturan/paket')).text, /Bukti bayar sedang dicek/);
    });

    await uji('bukti bayar hanya bisa dilihat admin', async () => {
      const { rows: [b] } = await pool.query(`SELECT id FROM permintaan_bayar WHERE toko_id = $1 AND status = 'menunggu'`, [tokoB]);
      const r = await a.req(`/admin/bayar/${b.id}/bukti`);
      assert.equal(r.status, 200);
      const bukan = await bk.req(`/admin/bayar/${b.id}/bukti`);
      assert.notEqual(bukan.status, 200);
      assert.match((await a.req('/admin/bayar')).text, /Toko Bayar Smoke/);
    });

    await uji('tolak: alasan tampil ke toko, lalu bisa upload ulang', async () => {
      const { rows: [b] } = await pool.query(`SELECT id FROM permintaan_bayar WHERE toko_id = $1 AND status = 'menunggu'`, [tokoB]);
      await a.req(`/admin/bayar/${b.id}/tolak`, { method: 'POST', form: { _csrf: csrf, alasan: 'Nominal tidak sesuai' } });
      assert.match((await bk.req('/pengaturan/paket')).text, /Nominal tidak sesuai/);
      const ulang = await bk.req('/api/langganan/bukti?hari=30', { method: 'POST', raw: pngB, headers: { 'content-type': 'image/png', 'x-csrf-token': csrfB } });
      assert.equal(ulang.status, 200);
    });

    await uji('konfirmasi: Premium aktif dan pembayaran tercatat sekali saja', async () => {
      const { rows: [b] } = await pool.query(`SELECT id, jumlah FROM permintaan_bayar WHERE toko_id = $1 AND status = 'menunggu'`, [tokoB]);
      await a.req(`/admin/bayar/${b.id}/konfirmasi`, { method: 'POST', form: { _csrf: csrf } });
      await a.req(`/admin/bayar/${b.id}/konfirmasi`, { method: 'POST', form: { _csrf: csrf } });
      const { rows: [t] } = await pool.query('SELECT premium_sumber FROM toko WHERE id = $1', [tokoB]);
      assert.equal(t.premium_sumber, 'bayar');
      const { rows } = await pool.query('SELECT jumlah FROM pembayaran_langganan WHERE toko_id = $1', [tokoB]);
      assert.deepEqual(rows.map((r) => r.jumlah), [b.jumlah]);
      const { rows: [s] } = await pool.query('SELECT status, pembayaran_id FROM permintaan_bayar WHERE id = $1', [b.id]);
      assert.equal(s.status, 'dikonfirmasi'); assert.ok(s.pembayaran_id);
    });

    await uji('toko bisa membatalkan permintaan yang menunggu', async () => {
      await bk.req('/api/langganan/bukti?hari=30', { method: 'POST', raw: pngB, headers: { 'content-type': 'image/png', 'x-csrf-token': csrfB } });
      const r = await bk.req('/langganan/batal', { method: 'POST', form: { _csrf: csrfB } });
      assert.equal(r.status, 302);
      const { rows: [n] } = await pool.query(`SELECT COUNT(*)::int AS n FROM permintaan_bayar WHERE toko_id = $1 AND status = 'menunggu'`, [tokoB]);
      assert.equal(n.n, 0);
    });
    await pool.query('DELETE FROM users WHERE email = $1', [emailB]);

    await pool.query('DELETE FROM users WHERE email = $1', [emailR]);
    await pool.query(`DELETE FROM partner WHERE nama = 'Partner Smoke'`);
  }

  await pool.query('DELETE FROM users WHERE email = $1', [emailC]);

  await uji('hapus produk uji', async () => {
    await a.req(`/produk/${produkId}/hapus`, { method: 'POST', form: { _csrf: csrf } });
    const page = await a.req('/produk?cari=Smoke');
    assert.ok(!page.text.includes('Produk Uji Smoke</div>'));
  });

  for (const [s, n] of hasil) console.log(s, n);
  const gagal = hasil.filter((h) => h[0] === '✘').length;
  console.log(`\n${hasil.length - gagal}/${hasil.length} lulus`);
  process.exit(gagal ? 1 : 0);
})();
