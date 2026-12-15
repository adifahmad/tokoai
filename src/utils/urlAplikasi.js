// Alamat dasar aplikasi untuk link yang dikirim keluar (email reset password).
// Di production JANGAN memakai header Host dari permintaan: penyerang bisa memalsukannya
// supaya link reset di email mengarah ke situsnya (password reset poisoning).
function urlAplikasi(req) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.NODE_ENV === 'production') return null;
  return `${req.protocol}://${req.get('host')}`;
}

module.exports = urlAplikasi;
