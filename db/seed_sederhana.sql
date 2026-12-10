-- Data contoh versi SQL murni (alternatif dari npm run db:seed).
-- Jalankan SETELAH schema.sql. Login: demo@tokoai.id / demo12345
-- Untuk data 4 minggu yang lebih lengkap (grafik & insight AI lebih bermakna), pakai: npm run db:seed

BEGIN;

-- Hapus akun demo lama kalau ada. ON DELETE CASCADE ikut menghapus toko, produk, pesanan, dll.
DELETE FROM users WHERE email = 'demo@tokoai.id';

-- 1. User (password "demo12345" yang sudah di-hash bcrypt, JANGAN simpan password asli)
INSERT INTO users (nama, email, password_hash)
VALUES ('Kriya Nusantara', 'demo@tokoai.id', '$2b$12$LMvBvKOCzEqzREoHRAtdMeCp4T/8r9xim.RgVG5MGBrtmLYyeQT4m');

-- 2. Toko milik user tersebut
INSERT INTO toko (user_id, nama, kategori_usaha, kota, deskripsi, ambang_stok)
SELECT id, 'Kriya Nusantara', 'Batik & Kerajinan', 'Yogyakarta',
       'Toko batik & kerajinan tangan asli Yogyakarta, dikelola langsung oleh pengrajin lokal sejak 2019.', 5
FROM users WHERE email = 'demo@tokoai.id';

-- 3. Metode pembayaran
INSERT INTO metode_pembayaran (toko_id, nama, keterangan, aktif)
SELECT t.id, v.nama, v.ket, v.aktif
FROM toko t JOIN users u ON u.id = t.user_id
CROSS JOIN (VALUES
  ('Transfer Bank (BCA, BRI, Mandiri)', 'Verifikasi manual, 1x24 jam', true),
  ('QRIS',                              'Verifikasi otomatis',         true),
  ('COD (Bayar di Tempat)',             'Khusus wilayah Yogyakarta',   false)
) AS v(nama, ket, aktif)
WHERE u.email = 'demo@tokoai.id';

-- 4. Kategori
INSERT INTO kategori (toko_id, nama, warna)
SELECT t.id, v.nama, v.warna
FROM toko t JOIN users u ON u.id = t.user_id
CROSS JOIN (VALUES ('Batik', '#C4740F'), ('Aksesoris', '#6B3F63'), ('Tenun', '#5C7F52'), ('Kerajinan', '#B0552B')) AS v(nama, warna)
WHERE u.email = 'demo@tokoai.id';

-- 5. Produk (kategori dicari berdasarkan nama di toko yang sama)
INSERT INTO produk (toko_id, kategori_id, nama, harga, stok, deskripsi)
SELECT t.id, k.id, v.nama, v.harga, v.stok, v.deskripsi
FROM toko t JOIN users u ON u.id = t.user_id
CROSS JOIN (VALUES
  ('Batik Tulis Mega Mendung', 'Batik',     450000, 12, 'Kain batik tulis motif Mega Mendung, katun primissima 2 x 1,15 m.'),
  ('Tas Rajut Handmade',       'Aksesoris', 185000,  5, 'Tas rajut benang katun, dirajut tangan, 30 x 25 cm.'),
  ('Kemeja Batik Pria',        'Batik',     275000, 28, 'Kemeja batik cap lengan pendek, katun, ukuran M-XXL.'),
  ('Anting Perak Bali',        'Aksesoris',  95000, 40, 'Anting perak 925 buatan pengrajin Celuk, Bali.'),
  ('Sarung Tenun Lombok',      'Tenun',     320000,  8, 'Sarung tenun ikat tangan khas Lombok.'),
  ('Dompet Kulit Asli',        'Aksesoris', 150000,  3, 'Dompet lipat kulit sapi asli, jahit tangan.'),
  ('Selendang Batik Cap',      'Batik',     125000, 22, 'Selendang batik cap bahan sutra, 200 x 50 cm.'),
  ('Sandal Anyaman Pandan',    'Kerajinan',  85000, 15, 'Sandal anyaman daun pandan, sol karet.'),
  ('Gelang Manik Etnik',       'Aksesoris',  45000, 60, 'Gelang manik kaca motif etnik Kalimantan.'),
  ('Blouse Tenun Modern',      'Tenun',     210000,  0, 'Blouse potongan modern dengan aksen kain tenun.')
) AS v(nama, kategori, harga, stok, deskripsi)
JOIN kategori k ON k.toko_id = t.id AND k.nama = v.kategori
WHERE u.email = 'demo@tokoai.id';

-- 6. Pesanan (tanggal relatif terhadap hari ini, supaya dashboard 14 hari selalu terisi)
INSERT INTO pesanan (toko_id, kode, nama_pelanggan, kontak, total, status, created_at)
SELECT t.id, v.kode, v.pelanggan, v.kontak, 0, v.status, now() - v.lalu
FROM toko t JOIN users u ON u.id = t.user_id
CROSS JOIN (VALUES
  ('TK-1035', 'Galih Nugroho',   '081234500001', 'baru',     interval '3 hours'),
  ('TK-1036', 'Fitri Handayani', '081234500002', 'selesai',  interval '6 days'),
  ('TK-1037', 'Eko Prasetyo',    '081234500003', 'batal',    interval '5 days'),
  ('TK-1038', 'Dewi Lestari',    '081234500004', 'selesai',  interval '4 days'),
  ('TK-1039', 'Ahmad Fauzi',     '081234500005', 'selesai',  interval '4 days'),
  ('TK-1040', 'Rina Marlina',    '081234500006', 'dikirim',  interval '2 days'),
  ('TK-1041', 'Budi Santoso',    '081234500007', 'diproses', interval '1 day'),
  ('TK-1042', 'Sari Wulandari',  '081234500008', 'baru',     interval '1 hour')
) AS v(kode, pelanggan, kontak, status, lalu)
WHERE u.email = 'demo@tokoai.id';

-- 7. Item pesanan: nama & harga produk disalin saat transaksi
INSERT INTO pesanan_item (pesanan_id, produk_id, nama_produk, harga, qty, subtotal)
SELECT ps.id, pr.id, pr.nama, pr.harga, v.qty, pr.harga * v.qty
FROM (VALUES
  ('TK-1035', 'Anting Perak Bali',        1),
  ('TK-1036', 'Selendang Batik Cap',      2),
  ('TK-1037', 'Sandal Anyaman Pandan',    1),
  ('TK-1038', 'Dompet Kulit Asli',        1),
  ('TK-1039', 'Gelang Manik Etnik',       3),
  ('TK-1040', 'Sarung Tenun Lombok',      1),
  ('TK-1041', 'Kemeja Batik Pria',        2),
  ('TK-1042', 'Batik Tulis Mega Mendung', 1)
) AS v(kode, produk, qty)
JOIN toko t ON t.id = (SELECT t2.id FROM toko t2 JOIN users u ON u.id = t2.user_id WHERE u.email = 'demo@tokoai.id')
JOIN pesanan ps ON ps.toko_id = t.id AND ps.kode = v.kode
JOIN produk pr  ON pr.toko_id = t.id AND pr.nama = v.produk;

-- 8. Hitung total pesanan dari item-itemnya
UPDATE pesanan p
SET total = s.jumlah
FROM (SELECT pesanan_id, SUM(subtotal) AS jumlah FROM pesanan_item GROUP BY pesanan_id) s
WHERE s.pesanan_id = p.id
  AND p.toko_id = (SELECT t.id FROM toko t JOIN users u ON u.id = t.user_id WHERE u.email = 'demo@tokoai.id');

COMMIT;
