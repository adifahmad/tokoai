// Interaksi sisi klien TokoAI. Tidak ada handler inline (CSP memblokirnya), semua lewat addEventListener.
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const csrf = $('meta[name="csrf-token"]')?.content || '';
  const rupiah = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');

  // ---------- Toast ----------
  let toastTimer;
  function toast(pesan) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = pesan;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }
  const { flashTipe, flashPesan } = document.body.dataset;
  if (flashPesan) toast((flashTipe === 'error' ? '⚠️ ' : '✅ ') + flashPesan);

  // ---------- Modal ----------
  function openModal(id) { $('#' + id)?.classList.add('open'); }
  function closeModal(el) { el.closest('.modal-overlay')?.classList.remove('open'); }
  $$('[data-open]').forEach((b) => b.addEventListener('click', () => openModal(b.dataset.open)));
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b)));
  $$('.modal-overlay').forEach((o) => o.addEventListener('click', (e) => { if (e.target === o) o.classList.remove('open'); }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') $$('.modal-overlay.open').forEach((o) => o.classList.remove('open'));
  });

  // Tombol submit dinonaktifkan saat form dikirim (mencegah dobel submit).
  $$('form:not(#chat-form)').forEach((f) => f.addEventListener('submit', () => {
    const btn = f.querySelector('button[type="submit"]');
    if (!btn) return;
    setTimeout(() => {
      btn.disabled = true;
      if (f.dataset.loading) btn.textContent = f.dataset.loading;
    }, 0);
  }));

  async function postJson(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Permintaan gagal.');
      err.upgrade = Boolean(data.upgrade);
      throw err;
    }
    return data;
  }

  // Form yang butuh konfirmasi (mis. cabut Premium di halaman admin).
  $$('form[data-konfirmasi]').forEach((f) => f.addEventListener('submit', (e) => {
    if (!confirm(f.dataset.konfirmasi)) e.preventDefault();
  }));

  // Salin isi input (mis. link reset password di halaman admin).
  $$('[data-salin-dari]').forEach((b) => b.addEventListener('click', async () => {
    const input = document.getElementById(b.dataset.salinDari);
    try { await navigator.clipboard.writeText(input.value); b.textContent = 'Tersalin'; }
    catch { input.select(); b.textContent = 'Tekan Ctrl+C'; }
  }));

  // Tombol hapus di dalam form (formaction) yang butuh konfirmasi.
  $$('[data-konfirmasi-tombol]').forEach((b) => b.addEventListener('click', (e) => {
    if (!confirm(b.dataset.konfirmasiTombol)) e.preventDefault();
  }));

  // ---------- Katalog: tambah / edit produk ----------
  const formProduk = $('#form-produk');
  if (formProduk) {
    const isi = (p) => {
      $('#np-nama').value = p ? p.nama : '';
      $('#np-kat').value = p && p.kategori_id ? String(p.kategori_id) : '';
      $('#np-harga').value = p ? p.harga : '';
      $('#np-stok').value = p ? p.stok : 0;
      $('#np-desc').value = p ? p.deskripsi : '';
      $('#mp-judul').textContent = p ? 'Edit Produk' : 'Tambah Produk Baru';
      formProduk.action = p ? `/produk/${p.id}` : '/produk';
      formProduk.dataset.id = p ? p.id : '';
      $('#btn-hapus').hidden = !p;
      $('#mp-ai').hidden = !p;
      $('#caption-hasil').innerHTML = '';
      openModal('modal-produk');
      setTimeout(() => $('#np-nama').focus(), 50);
    };
    $$('[data-open-produk]').forEach((b) => b.addEventListener('click', () => isi(null)));
    $$('.product-card[data-produk]').forEach((card) => {
      const buka = () => isi(JSON.parse(card.dataset.produk));
      card.addEventListener('click', buka);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') buka(); });
    });
    if (new URLSearchParams(location.search).get('tambah') === '1') isi(null);

    $('#btn-hapus').addEventListener('click', () => {
      if (!confirm(`Hapus produk "${$('#np-nama').value}"? Riwayat pesanan tetap tersimpan.`)) return;
      const f = $('#form-hapus');
      f.action = `/produk/${formProduk.dataset.id}/hapus`;
      f.submit();
    });

    const btnCaption = $('#btn-caption');
    if (btnCaption) btnCaption.addEventListener('click', async () => {
      const wadah = $('#caption-hasil');
      btnCaption.disabled = true;
      btnCaption.textContent = 'Membuat caption…';
      wadah.innerHTML = '';
      try {
        const { captions } = await postJson(`/api/produk/${formProduk.dataset.id}/caption`);
        captions.forEach((c) => {
          const box = document.createElement('div');
          box.className = 'ai-suggest-box';
          const teks = document.createElement('div');
          teks.style.flex = '1';
          teks.textContent = c;
          const salin = document.createElement('button');
          salin.type = 'button';
          salin.className = 'btn btn-sm';
          salin.textContent = 'Salin';
          salin.addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(c); toast('📋 Caption disalin'); } catch { toast('Gagal menyalin'); }
          });
          box.append('✨ ', teks, salin);
          wadah.appendChild(box);
        });
      } catch (err) {
        toast('⚠️ ' + err.message);
      } finally {
        btnCaption.disabled = false;
        btnCaption.textContent = 'Buat caption AI lagi';
      }
    });
  }

  // ---------- Pesanan: baris item dinamis ----------
  const formPesanan = $('#form-pesanan');
  if (formPesanan) {
    const list = $('#item-list');
    const tpl = $('#tpl-item');
    const hitung = () => {
      let total = 0;
      $$('.item-row', list).forEach((row) => {
        const opt = row.querySelector('select').selectedOptions[0];
        const qty = row.querySelector('input');
        if (opt && opt.dataset.stok) qty.max = opt.dataset.stok;
        if (opt && opt.dataset.harga) total += Number(opt.dataset.harga) * (Number(qty.value) || 0);
      });
      const ongkir = Math.max(0, Number($('#op-ongkir')?.value) || 0);
      $('#order-subtotal').textContent = rupiah(total);
      $('#order-ongkir').textContent = rupiah(ongkir);
      $('#order-total').textContent = rupiah(total + ongkir);
      $$('[data-hapus-item]', list).forEach((b) => { b.disabled = $$('.item-row', list).length === 1; });
    };
    const tambah = () => {
      list.appendChild(tpl.content.cloneNode(true));
      hitung();
    };
    list.addEventListener('change', hitung);
    list.addEventListener('input', hitung);
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-hapus-item]');
      if (b && !b.disabled) { b.closest('.item-row').remove(); hitung(); }
    });
    $('#btn-tambah-item').addEventListener('click', tambah);
    $('#op-ongkir')?.addEventListener('input', hitung);
    tambah();

    // Tempel chat → AI mengisi formulir. Tidak menyimpan; penjual tetap menekan Simpan.
    const btnEkstrak = $('#btn-ekstrak');
    if (btnEkstrak) btnEkstrak.addEventListener('click', async () => {
      const teks = $('#op-chat').value.trim();
      const info = $('#ekstrak-info');
      if (teks.length < 5) { $('#op-chat').focus(); return; }
      btnEkstrak.disabled = true;
      btnEkstrak.textContent = 'Membaca chat…';
      info.hidden = true;
      try {
        const h = await postJson('/api/pesanan/ekstrak', { teks });
        if (h.nama_pelanggan) $('#op-nama').value = h.nama_pelanggan;
        if (h.kontak) $('#op-kontak').value = h.kontak;
        if (h.catatan) $('#op-catatan').value = h.catatan;

        const catatanInfo = [];
        list.innerHTML = '';
        h.items.forEach((it) => {
          list.appendChild(tpl.content.cloneNode(true));
          const row = list.lastElementChild;
          const sel = row.querySelector('select');
          if (sel.querySelector(`option[value="${it.produk_id}"]`)) {
            sel.value = String(it.produk_id);
            row.querySelector('input').value = it.qty;
            if (it.qty > it.stok) catatanInfo.push(`Stok ${it.nama} hanya ${it.stok}, pesanan minta ${it.qty}.`);
          } else {
            row.remove();
            catatanInfo.push(`${it.nama} stoknya habis, jadi tidak dimasukkan.`);
          }
        });
        if (!list.children.length) tambah();
        h.tidakDikenal.forEach((n) => catatanInfo.push(`"${n}" tidak ditemukan di katalog. Pilih produknya manual.`));
        hitung();

        info.innerHTML = '';
        const judul = document.createElement('b');
        judul.textContent = catatanInfo.length ? 'Formulir terisi, tapi cek dulu:' : 'Formulir terisi. Cek sekali lagi, lalu simpan.';
        info.appendChild(judul);
        catatanInfo.forEach((t) => {
          const d = document.createElement('div');
          d.textContent = '• ' + t;
          info.appendChild(d);
        });
        info.classList.toggle('warn', catatanInfo.length > 0);
        info.hidden = false;
      } catch (err) {
        info.innerHTML = '';
        info.textContent = err.message;
        if (err.upgrade) {
          const a = document.createElement('a');
          a.href = '/pengaturan/paket'; a.className = 'chat-upgrade'; a.textContent = ' Lihat paket Premium';
          info.appendChild(a);
        }
        info.classList.add('warn');
        info.hidden = false;
      } finally {
        btnEkstrak.disabled = false;
        btnEkstrak.textContent = 'Isi otomatis';
      }
    });
  }

  // ---------- Beranda: tooltip grafik omzet ----------
  const tip = $('#chart-tip');
  if (tip) {
    const wrap = tip.parentElement;
    const tampil = (bar) => {
      const r = bar.querySelector('.chart-hit').getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      const isi = bar.querySelector('path') ? bar.querySelector('path').getBoundingClientRect() : r;
      tip.innerHTML = '';
      const judul = document.createElement('span'); judul.textContent = bar.dataset.tipJudul;
      const nilai = document.createElement('b'); nilai.textContent = bar.dataset.tipNilai;
      const sub = document.createElement('span'); sub.textContent = bar.dataset.tipSub;
      tip.append(judul, nilai, sub);
      tip.style.left = (r.left + r.width / 2 - w.left) + 'px';
      tip.style.top = (Math.min(isi.top, r.bottom - 4) - w.top) + 'px';
      tip.hidden = false;
    };
    $$('.chart-bar').forEach((bar) => {
      bar.addEventListener('mouseenter', () => tampil(bar));
      bar.addEventListener('focus', () => tampil(bar));
      bar.addEventListener('mouseleave', () => { tip.hidden = true; });
      bar.addEventListener('blur', () => { tip.hidden = true; });
    });
  }

  // Di layar sempit grafik bisa digeser; mulai dari hari terbaru (paling kanan).
  const chartWrap = $('.chart-wrap');
  if (chartWrap) chartWrap.scrollLeft = chartWrap.scrollWidth;

  // Tombol "Catat pesanan" di beranda membuka form pesanan langsung.
  if ($('#form-pesanan') && new URLSearchParams(location.search).get('baru') === '1') openModal('modal-pesanan');

  // ---------- Chat widget ----------
  const panel = $('#chat-panel');
  if (!panel) return;
  const pesanWrap = $('#chat-messages');
  const input = $('#chat-input');
  const aiAktif = panel.dataset.aiAktif === '1';
  const riwayat = [];
  let mulai = false;
  let sibuk = false;

  const LABEL_TOOL = {
    cari_produk: 'data produk', stok_menipis: 'stok', ringkasan_omzet: 'omzet',
    ringkasan_pesanan: 'pesanan', produk_terlaris: 'penjualan', prediksi_stok: 'prediksi stok',
  };

  // Tampilkan jawaban model dengan aman: hanya **tebal** dan daftar "- " yang dikenali,
  // semuanya dibuat sebagai node teks (bukan innerHTML), jadi HTML/script di jawaban tidak dijalankan.
  function tulisTeks(el, teks) {
    String(teks).split('\n').forEach((baris, i) => {
      if (i > 0) el.appendChild(document.createElement('br'));
      const daftar = baris.match(/^\s*[-*•]\s+(.*)$/);
      if (daftar) { el.appendChild(document.createTextNode('• ')); baris = daftar[1]; }
      baris = baris.replace(/^#{1,6}\s+/, '');
      baris.split(/(\*\*[^*]+\*\*)/).forEach((bagian) => {
        if (/^\*\*[^*]+\*\*$/.test(bagian)) {
          const b = document.createElement('strong');
          b.textContent = bagian.slice(2, -2);
          el.appendChild(b);
        } else if (bagian) {
          // URL http/https dijadikan link; teks lain tetap teks biasa (tidak pernah diparse sebagai HTML).
          bagian.split(/(https?:\/\/[^\s<>"')\]]+)/).forEach((pot) => {
            if (/^https?:\/\//.test(pot)) {
              const url = pot.replace(/[.,;:!?]+$/, '');
              const a = document.createElement('a');
              a.href = url; a.textContent = url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow';
              a.className = 'chat-link';
              el.appendChild(a);
              if (url.length < pot.length) el.appendChild(document.createTextNode(pot.slice(url.length)));
            } else if (pot) {
              el.appendChild(document.createTextNode(pot));
            }
          });
        }
      });
    });
  }

  function tambahPesan(siapa, teks, sumber) {
    const div = document.createElement('div');
    div.className = 'msg msg-' + siapa;
    tulisTeks(div, teks);
    if (sumber && sumber.length) {
      const s = document.createElement('div');
      s.className = 'chat-sources';
      s.textContent = 'Sumber: ' + [...new Set(sumber.map((t) => LABEL_TOOL[t] || t))].join(', ');
      div.appendChild(s);
    }
    pesanWrap.appendChild(div);
    pesanWrap.scrollTop = pesanWrap.scrollHeight;
  }

  function toggle() {
    panel.classList.toggle('open');
    document.body.classList.toggle('chat-open', panel.classList.contains('open'));
    if (!panel.classList.contains('open')) return;
    const ping = $('#chat-bubble-btn .ping');
    if (ping) ping.style.display = 'none';
    if (!mulai) {
      mulai = true;
      tambahPesan('bot', aiAktif
        ? 'Halo! 👋 Aku asisten AI TokoAI. Tanya soal stok, pesanan, omzet, atau produk terlaris. Semua angka aku ambil langsung dari data tokomu.'
        : 'Asisten AI belum aktif. Pemilik aplikasi perlu mengisi GROQ_API_KEY di file .env.');
    }
    input.focus();
  }

  async function kirim(teks) {
    teks = (teks || '').trim();
    if (!teks || sibuk || !aiAktif) return;
    sibuk = true;
    const quick = $('#chat-quick');
    if (quick) quick.hidden = true; // beri ruang lebih untuk percakapan
    tambahPesan('user', teks);
    input.value = '';
    const typing = document.createElement('div');
    typing.className = 'msg msg-bot msg-typing';
    typing.innerHTML = '<span></span><span></span><span></span>';
    pesanWrap.appendChild(typing);
    pesanWrap.scrollTop = pesanWrap.scrollHeight;
    try {
      const { balasan, toolDipakai } = await postJson('/api/chat', { pesan: teks, riwayat: riwayat.slice(-10) });
      typing.remove();
      tambahPesan('bot', balasan, toolDipakai);
      riwayat.push({ role: 'user', content: teks }, { role: 'assistant', content: balasan });
    } catch (err) {
      typing.remove();
      tambahPesan('error', err.message);
      if (err.upgrade) {
        const link = document.createElement('a');
        link.href = '/pengaturan/paket';
        link.className = 'chat-upgrade';
        link.textContent = 'Lihat paket Premium';
        pesanWrap.lastElementChild.appendChild(document.createElement('br'));
        pesanWrap.lastElementChild.appendChild(link);
      }
    } finally {
      sibuk = false;
    }
  }

  $('#chat-bubble-btn').addEventListener('click', toggle);
  $('#chat-close').addEventListener('click', toggle);
  $('#chat-form').addEventListener('submit', (e) => { e.preventDefault(); kirim(input.value); });
  $$('#chat-quick [data-q]').forEach((c) => c.addEventListener('click', () => kirim(c.dataset.q)));
  // Pintasan "Tanya asisten" di beranda: buka panel chat lalu kirim pertanyaannya.
  $$('[data-tanya]').forEach((c) => c.addEventListener('click', () => {
    if (!panel.classList.contains('open')) toggle();
    kirim(c.dataset.tanya);
  }));
  // ---------- Tambah banyak produk ----------
  const impor = $('#impor');
  if (impor) {
    const sisa = impor.dataset.sisa === '' ? null : Number(impor.dataset.sisa);
    const teks = $('#impor-teks');
    const status = $('#impor-status');
    const tbody = $('#impor-baris');
    const errBox = $('#impor-error');
    const btnSimpan = $('#btn-impor-simpan');

    const sel = (tag, props) => Object.assign(document.createElement(tag), props);
    const td = (label, child) => { const c = sel('td'); c.dataset.label = label; c.append(child); return c; };

    function hitung() {
      const semua = $$('.impor-cek', tbody);
      const n = semua.filter((c) => c.checked).length;
      $('#impor-semua').checked = n === semua.length;
      $('#impor-semua').indeterminate = n > 0 && n < semua.length;
      btnSimpan.textContent = n ? `Simpan ${n} produk` : 'Pilih produk dulu';
      btnSimpan.disabled = !n;
      let pesan = '';
      if (sisa !== null && n > sisa) pesan = `Paket Gratis hanya bisa menambah ${sisa} produk lagi. Kurangi pilihan atau upgrade ke Premium.`;
      errBox.textContent = pesan; errBox.hidden = !pesan;
    }

    function tampilkan(data) {
      tbody.innerHTML = '';
      data.produk.forEach((p) => {
        const tr = sel('tr');
        const cek = sel('input', { type: 'checkbox', className: 'impor-cek', checked: !p.sudahAda && p.harga !== null });
        cek.setAttribute('aria-label', 'Simpan ' + p.nama);
        const nama = sel('input', { className: 'impor-input', value: p.nama, maxLength: 160 });
        const harga = sel('input', { className: 'impor-input', type: 'number', min: 0, value: p.harga ?? '', placeholder: 'wajib' });
        const stok = sel('input', { className: 'impor-input impor-kecil', type: 'number', min: 0, value: p.stok });
        const kat = sel('input', { className: 'impor-input', value: p.kategori || '', maxLength: 60, placeholder: 'opsional' });
        kat.setAttribute('list', 'impor-kategori');
        const kolNama = sel('div');
        kolNama.append(nama);
        if (p.sudahAda) kolNama.append(sel('div', { className: 'impor-tanda', textContent: 'Sudah ada di katalog' }));
        if (p.harga === null) kolNama.append(sel('div', { className: 'impor-tanda', textContent: 'Harga belum terbaca, isi dulu' }));
        const kolCek = td('Simpan', cek); kolCek.className = 'impor-kolcek';
        tr.append(kolCek, td('Nama', kolNama), td('Harga', harga), td('Stok', stok), td('Kategori', kat));
        harga.addEventListener('input', () => { if (harga.value !== '') cek.checked = true; hitung(); });
        cek.addEventListener('change', hitung);
        tbody.append(tr);
      });
      const baru = data.produk.filter((p) => !p.sudahAda).length;
      $('#impor-ringkas').textContent = `${data.produk.length} produk terbaca` + (data.sumber === 'ai' ? ' oleh AI' : '') +
        (baru < data.produk.length ? `, ${data.produk.length - baru} sudah ada` : '');
      $('#impor-langkah1').hidden = true;
      $('#impor-langkah2').hidden = false;
      hitung();
      window.scrollTo({ top: 0 });
    }

    $('#btn-impor-baca').addEventListener('click', async (e) => {
      const isi = teks.value.trim();
      if (!isi) { teks.focus(); return; }
      const btn = e.currentTarget;
      btn.disabled = true; status.textContent = 'Membaca daftar...';
      try {
        tampilkan(await postJson('/api/produk/baca', { teks: isi }));
        status.textContent = '';
      } catch (err) {
        status.textContent = err.message;
      } finally { btn.disabled = false; }
    });

    $('#impor-file').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 200000) { status.textContent = 'File terlalu besar (maks. 200 KB).'; return; }
      const r = new FileReader();
      r.onload = () => { teks.value = String(r.result).replace(/^﻿/, ''); status.textContent = `File "${f.name}" dimuat. Klik Baca daftar.`; };
      r.readAsText(f);
      e.target.value = '';
    });

    $('#impor-semua').addEventListener('change', (e) => {
      $$('.impor-cek', tbody).forEach((c) => { c.checked = e.target.checked; });
      hitung();
    });

    $('#btn-impor-ulang').addEventListener('click', () => {
      $('#impor-langkah2').hidden = true;
      $('#impor-langkah1').hidden = false;
      teks.focus();
    });

    btnSimpan.addEventListener('click', async () => {
      const produk = $$('tr', tbody).filter((tr) => $('.impor-cek', tr).checked).map((tr) => {
        const [nama, harga, stok, kat] = $$('.impor-input', tr).map((i) => i.value.trim());
        return { nama, harga: harga === '' ? null : Number(harga), stok: Number(stok) || 0, kategori: kat };
      });
      btnSimpan.disabled = true; btnSimpan.textContent = 'Menyimpan...';
      try {
        await postJson('/api/produk/simpan-banyak', { produk });
        location.href = '/produk';
      } catch (err) {
        errBox.textContent = err.message; errBox.hidden = false;
        if (err.upgrade) {
          const a = sel('a', { href: '/pengaturan/paket', className: 'chat-upgrade', textContent: ' Lihat paket Premium' });
          errBox.append(a);
        }
        btnSimpan.disabled = false; btnSimpan.textContent = 'Coba simpan lagi';
      }
    });
  }
  // ---------- Pesanan: jendela Kelola ----------
  const kelola = $('#modal-kelola');
  if (kelola) {
    const tampil = (el, ya) => { el.hidden = !ya; };
    $$('[data-kelola]').forEach((btn) => btn.addEventListener('click', () => {
      const d = JSON.parse(btn.dataset.kelola);
      $('#k-judul').textContent = `Pesanan #${d.kode}`;
      $('#k-sub').textContent = `${d.nama} · ${d.total}`;

      // status
      const pill = $('#k-status-pill');
      pill.className = `status-pill status-${d.status}`; pill.textContent = d.statusLabel;
      const pilih = $('#k-status-pilih');
      pilih.innerHTML = '';
      d.lanjut.forEach((s) => pilih.append(new Option(s.l, s.v)));
      const formStatus = $('#k-form-status');
      formStatus.action = `/pesanan/${d.id}/status`;
      tampil(formStatus, d.lanjut.length > 0);
      tampil($('#k-status-akhir'), d.lanjut.length === 0);
      $('#k-status-teks').textContent = d.statusLabel.toLowerCase();
      $('#k-kurir1').value = d.kurir; $('#k-resi1').value = d.resi;
      const cekKirim = () => tampil($('#k-kirim-isian'), pilih.value === 'dikirim');
      pilih.onchange = cekKirim; cekKirim();

      // pembayaran
      tampil($('#k-bayar'), d.status !== 'batal');
      $('#k-form-bayar').action = `/pesanan/${d.id}/bayar`;
      const lunas = d.bayar === 'lunas';
      const bp = $('#k-bayar-pill');
      bp.className = `bayar-pill ${d.bayar}`; bp.textContent = lunas ? 'Lunas' : 'Belum bayar';
      $('#k-metode').textContent = d.metode;
      $('#k-lunas').value = lunas ? '0' : '1';
      const bb = $('#k-bayar-btn');
      bb.textContent = lunas ? 'Batalkan lunas' : 'Tandai lunas';
      bb.className = lunas ? 'btn btn-sm btn-ghost' : 'btn btn-sm btn-primary';

      // resi (setelah dikirim)
      tampil($('#k-resi'), d.status === 'dikirim' || d.status === 'selesai');
      $('#k-form-resi').action = `/pesanan/${d.id}/resi`;
      $('#k-kurir2').value = d.kurir; $('#k-resi2').value = d.resi;

      // WhatsApp & nota
      const wa = (el, url) => { tampil(el, !!url); if (url) el.href = url; };
      wa($('#k-wa-tagih'), d.waTagih);
      wa($('#k-wa-resi'), d.waResi);
      $('#k-nota').href = d.nota;
      tampil($('#k-tanpa-wa'), !d.adaWa && d.status !== 'batal');

      kelola.classList.add('open');
    }));
  }
  // ---------- Unggah gambar QRIS (dikompres dulu di browser) ----------
  const qrisFile = $('#qris-file');
  if (qrisFile) {
    const status = $('#qris-status');
    const muatGambar = (file) => new Promise((ok, gagal) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => { URL.revokeObjectURL(url); gagal(new Error('File bukan gambar yang bisa dibaca.')); };
      img.src = url;
    });
    const keBlob = (canvas, tipe, mutu) => new Promise((ok) => canvas.toBlob(ok, tipe, mutu));

    async function proses(file) {
      if (!file) return;
      if (!/^image\//.test(file.type)) { status.textContent = 'File harus berupa gambar (PNG atau JPG).'; return; }
      if (file.size > 15 * 1024 * 1024) { status.textContent = 'File terlalu besar (maks. 15 MB).'; return; }
      status.textContent = 'Memproses gambar...';
      try {
        const img = await muatGambar(file);
        // Kecilkan ke sisi terpanjang 1200px; QR tetap tajam dan ukurannya jauh lebih kecil.
        const skala = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * skala);
        c.height = Math.round(img.naturalHeight * skala);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        let blob = await keBlob(c, 'image/png');
        if (blob.size > 700 * 1024) blob = await keBlob(c, 'image/jpeg', 0.92);
        status.textContent = 'Mengunggah...';
        const res = await fetch('/api/pengaturan/qris', {
          method: 'POST', headers: { 'Content-Type': blob.type, 'X-CSRF-Token': csrf }, body: blob,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal mengunggah gambar.');
        location.reload();
      } catch (err) {
        status.textContent = err.message;
      }
    }

    qrisFile.addEventListener('change', () => { const f = qrisFile.files[0]; qrisFile.value = ''; proses(f); });
    const zona = $('#qris-zona');
    if (zona) {
      ['dragenter', 'dragover'].forEach((ev) => zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add('seret'); }));
      ['dragleave', 'drop'].forEach((ev) => zona.addEventListener(ev, () => zona.classList.remove('seret')));
      zona.addEventListener('drop', (e) => { e.preventDefault(); proses(e.dataTransfer.files[0]); });
    }
  }

  // ---------- Unggah gambar umum: bukti bayar & QRIS TokoAI (dikompres dulu di browser) ----------
  document.querySelectorAll('[data-unggah-gambar]').forEach((input) => {
    const status = document.getElementById(input.dataset.status);
    const tulis = (t) => { if (status) status.textContent = t; };
    const muat = (file) => new Promise((ok, gagal) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => { URL.revokeObjectURL(url); gagal(new Error('File bukan gambar yang bisa dibaca.')); };
      img.src = url;
    });
    const keBlob = (canvas, tipe, mutu) => new Promise((ok) => canvas.toBlob(ok, tipe, mutu));
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      if (!/^image\//.test(file.type)) { tulis('File harus berupa gambar (PNG atau JPG).'); return; }
      if (file.size > 15 * 1024 * 1024) { tulis('File terlalu besar (maks. 15 MB).'); return; }
      let url = input.dataset.url;
      if (input.dataset.hariDari) {
        const pilih = document.querySelector(`input[name="${input.dataset.hariDari}"]:checked`);
        if (!pilih) { tulis('Pilih lama langganan dulu.'); return; }
        url += '?hari=' + encodeURIComponent(pilih.value);
      }
      tulis('Memproses gambar...');
      try {
        const img = await muat(file);
        const skala = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * skala);
        c.height = Math.round(img.naturalHeight * skala);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        let blob = await keBlob(c, 'image/png');
        if (blob.size > 700 * 1024) blob = await keBlob(c, 'image/jpeg', 0.88);
        tulis('Mengunggah...');
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': blob.type, 'X-CSRF-Token': csrf }, body: blob });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal mengunggah gambar.');
        location.reload();
      } catch (err) {
        tulis(err.message);
      }
    });
  });
})();
