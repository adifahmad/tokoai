// Halaman login & daftar: tampilkan/sembunyikan password dan isi akun demo.
(function () {
  'use strict';
  document.querySelectorAll('[data-toggle-pw]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.getElementById(btn.dataset.togglePw);
      var tampil = input.type === 'password';
      input.type = tampil ? 'text' : 'password';
      btn.textContent = tampil ? 'Sembunyikan' : 'Lihat';
      btn.setAttribute('aria-label', tampil ? 'Sembunyikan password' : 'Tampilkan password');
      input.focus();
    });
  });

  var demo = document.getElementById('isi-demo');
  if (demo) demo.addEventListener('click', function () {
    document.getElementById('email').value = demo.dataset.email;
    document.getElementById('password').value = demo.dataset.password;
    document.querySelector('.auth-form button[type="submit"]').focus();
  });

  document.querySelectorAll('form').forEach(function (f) {
    f.addEventListener('submit', function () {
      var b = f.querySelector('button[type="submit"]');
      setTimeout(function () { b.disabled = true; b.textContent = 'Memproses…'; }, 0);
    });
  });
})();
