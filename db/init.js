// Menjalankan db/schema.sql. Aman dijalankan berulang (IF NOT EXISTS).
const fs = require('fs');
const path = require('path');
const { pool } = require('../src/config/db');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('Skema database siap.');
  await pool.end();
})().catch((err) => {
  console.error('Gagal membuat skema:', err.message);
  process.exit(1);
});
