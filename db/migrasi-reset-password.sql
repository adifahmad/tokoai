-- Token reset password sekali pakai. Yang disimpan hanya hash-nya (SHA-256),
-- jadi isi database yang bocor tidak bisa dipakai untuk mereset akun.
-- Aman dijalankan berulang kali.
CREATE TABLE IF NOT EXISTS reset_password (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  CHAR(64) NOT NULL UNIQUE,
  sumber      VARCHAR(10) NOT NULL DEFAULT 'email',
  kedaluwarsa TIMESTAMPTZ NOT NULL,
  dipakai_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reset_password_user ON reset_password(user_id);
