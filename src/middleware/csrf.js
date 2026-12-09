// Token CSRF per sesi: form mengirim field _csrf, fetch mengirim header X-CSRF-Token.
const crypto = require('crypto');

function csrf(req, res, next) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  res.locals.csrfToken = req.session.csrfToken;

  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const dikirim = (req.body && req.body._csrf) || req.get('X-CSRF-Token') || '';
  const a = Buffer.from(String(dikirim));
  const b = Buffer.from(req.session.csrfToken);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();

  const err = new Error('Token keamanan tidak valid. Muat ulang halaman lalu coba lagi.');
  err.status = 403;
  err.expose = true;
  next(err);
}

module.exports = csrf;
