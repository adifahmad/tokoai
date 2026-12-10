// Validasi konfigurasi di satu tempat. Nilai rahasia tidak pernah dicetak ke log.
require('dotenv').config({ quiet: true });

const isProd = process.env.NODE_ENV === 'production';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL belum diset. Lihat .env.example.');
}
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) {
  if (isProd) throw new Error('SESSION_SECRET wajib diset (minimal 16 karakter) di production.');
  console.warn('[peringatan] SESSION_SECRET kosong/pendek. Memakai nilai sementara khusus development.');
}

module.exports = {
  isProd,
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: process.env.DATABASE_SSL === 'true',
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-' + require('crypto').randomBytes(16).toString('hex'),
  groqApiKey: process.env.GROQ_API_KEY || '',
  // llama-3.3-70b-versatile dimatikan Groq 16 Agustus 2026; penggantinya openai/gpt-oss-120b.
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
};
