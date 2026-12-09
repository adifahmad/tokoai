const { query } = require('../config/db');

async function catat(tokoId, ikon, teks, client) {
  const runner = client || { query };
  await runner.query('INSERT INTO aktivitas (toko_id, ikon, teks) VALUES ($1,$2,$3)', [tokoId, ikon, teks]);
}

async function terbaru(tokoId, limit = 20) {
  const { rows } = await query(
    'SELECT ikon, teks, created_at FROM aktivitas WHERE toko_id = $1 ORDER BY created_at DESC LIMIT $2',
    [tokoId, limit]
  );
  return rows;
}

module.exports = { catat, terbaru };
