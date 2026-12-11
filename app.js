require('dotenv').config({ quiet: true });

var createError = require('http-errors');
var express = require('express');
var path = require('path');
var session = require('express-session');
var PgSession = require('connect-pg-simple')(session);
var cookieParser = require('cookie-parser');
var logger = require('morgan');
var helmet = require('helmet');

var env = require('./src/config/env');
var { pool } = require('./src/config/db');
var fmt = require('./src/utils/format');
var llm = require('./src/services/ai/groqClient');
var csrf = require('./src/middleware/csrf');
var flash = require('./src/middleware/flash');

var indexRouter = require('./routes/index')(pool);
var usersRouter = require('./routes/users')(pool);

var app = express();

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
if (env.isProd) app.set('trust proxy', 1); // di belakang proxy Render

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // 'unsafe-inline' hanya untuk atribut style; script inline tetap diblokir.
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"],
    },
  },
}));
app.use(logger(env.isProd ? 'combined' : 'dev'));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  store: new PgSession({
    pool: pool,
    tableName: 'session',
    // Di Vercel (serverless) timer pembersih sesi dimatikan; sesi kedaluwarsa tetap ditolak saat dibaca.
    pruneSessionInterval: process.env.VERCEL ? false : 60 * 15,
  }),
  name: 'tokoai.sid',
  secret: env.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: env.isProd, maxAge: 1000 * 60 * 60 * 24 * 7 },
}));

// variabel yang dipakai semua halaman
app.use(function (req, res, next) {
  res.locals.fmt = fmt;
  res.locals.aiAktif = llm.isEnabled();
  res.locals.user = req.session.user || null;
  res.locals.section = null;
  res.locals.sub = null;
  res.locals.nav = { menipis: 0, baru: 0, selesai: 0 };
  res.locals.isAdmin = false;
  res.locals.paket = { kode: 'gratis', nama: 'Gratis', premium: false, batas: {} };
  next();
});

app.use(csrf);
app.use(flash);

app.use('/', indexRouter);
app.use('/', usersRouter);

// catch 404 and forward to error handler
app.use(function (req, res, next) {
  next(createError(404, 'Halaman tidak ditemukan.'));
});

// error handler
app.use(function (err, req, res, next) {
  if (res.headersSent) return next(err); // respons sudah terkirim, serahkan ke handler bawaan Express
  var status = err.status || 500;
  if (status >= 500) console.error(err);

  // pesan error internal tidak dikirim ke browser
  res.locals.message = err.expose || status < 500 ? err.message : 'Terjadi kesalahan di server.';
  res.locals.error = req.app.get('env') === 'development' ? err : {};
  res.locals.status = status;

  res.status(status);
  if (req.path.startsWith('/api/')) return res.json({ error: res.locals.message });
  res.render('error');
});

module.exports = app;
