-- Verifikasi email pemilik akun. Aman dijalankan berulang kali.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_terverifikasi_at TIMESTAMPTZ;

-- Token sekali pakai; yang disimpan hanya hash SHA-256-nya.
CREATE TABLE IF NOT EXISTS verifikasi_email (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  CHAR(64) NOT NULL UNIQUE,
  kedaluwarsa TIMESTAMPTZ NOT NULL,
  dipakai_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_verifikasi_email_user ON verifikasi_email(user_id);

-- Akun demo dianggap terverifikasi.
UPDATE users SET email_terverifikasi_at = now() WHERE email = 'demo@tokoai.id' AND email_terverifikasi_at IS NULL;
