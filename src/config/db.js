const { Pool } = require('pg');
const env = require('./env');

const pool = new Pool({
  connectionString: env.databaseUrl,
  ssl: env.databaseSsl ? { rejectUnauthorized: false } : false,
  // Di Vercel tiap instance membuka koneksi sendiri, jadi jumlahnya dibatasi kecil.
  max: process.env.VERCEL ? 3 : 10,
});

pool.on('error', (err) => console.error('[db] koneksi idle error:', err.message));

// Helper transaksi: semua query di dalam fn memakai client yang sama.
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query: (text, params) => pool.query(text, params), withTransaction };
