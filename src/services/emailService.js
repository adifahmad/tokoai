// Kirim email lewat SMTP (mis. Gmail dengan App Password: gratis, tanpa domain sendiri).
// Kalau SMTP belum diatur, fitur yang butuh email memakai jalur cadangan (bantuan admin).
const nodemailer = require('nodemailer');

let transport = null;

function isEnabled() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transport;
}

async function kirim({ ke, judul, teks, html }) {
  const dari = process.env.MAIL_FROM || `TokoAI <${process.env.SMTP_USER}>`;
  return getTransport().sendMail({ from: dari, to: ke, subject: judul, text: teks, html });
}

module.exports = { isEnabled, kirim };
