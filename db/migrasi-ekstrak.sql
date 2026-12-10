-- Migrasi: catatan/alamat pada pesanan (dipakai fitur "tempel chat jadi pesanan").
-- Aman dijalankan berulang.
ALTER TABLE pesanan ADD COLUMN IF NOT EXISTS catatan TEXT;
