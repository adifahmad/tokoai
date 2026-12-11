// Halaman nota publik: tombol salin & cetak (tanpa handler inline karena CSP).
(function () {
  'use strict';
  var toast = document.getElementById('toast');
  function kabar(t) {
    toast.textContent = t; toast.classList.add('show');
    setTimeout(function () { toast.classList.remove('show'); }, 2200);
  }
  document.querySelectorAll('[data-salin]').forEach(function (b) {
    b.addEventListener('click', function () {
      var teks = b.getAttribute('data-salin');
      // "BCA 1234 5678 90 a.n. Siti" -> salin nomornya saja
      var nomor = b.hasAttribute('data-nomor') && teks.match(/\d[\d\s.-]{5,}\d/);
      if (nomor) teks = nomor[0].replace(/[\s.-]/g, '');
      (navigator.clipboard ? navigator.clipboard.writeText(teks) : Promise.reject())
        .then(function () { kabar('Disalin: ' + teks); })
        .catch(function () { kabar('Tidak bisa menyalin otomatis. Tekan lama teksnya untuk menyalin.'); });
    });
  });
  var cetak = document.getElementById('nota-cetak');
  if (cetak) cetak.addEventListener('click', function () { window.print(); });
})();
