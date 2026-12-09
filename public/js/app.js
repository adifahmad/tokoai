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
    if (!res.ok) throw new Error(data.error || 'Permintaan gagal.');
    return data;
  }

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
      $('#order-total').textContent = rupiah(total);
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
    tambah();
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

  function tambahPesan(siapa, teks, sumber) {
    const div = document.createElement('div');
    div.className = 'msg msg-' + siapa;
    div.textContent = teks; // textContent: aman dari HTML/script di jawaban model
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
})();
