// Pesan sekali tampil (mis. "Produk disimpan") yang bertahan satu kali redirect.
module.exports = (req, res, next) => {
  req.flash = (tipe, pesan) => { req.session.flash = { tipe, pesan }; };
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
};
