CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Хранится только хеш токена: утечка базы не даёт войти в чужой аккаунт.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE meals (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  time TEXT NOT NULL,        -- ISO, UTC
  description TEXT NOT NULL,
  analysis TEXT NOT NULL,    -- JSON, см. storedAnalysisSchema
  image TEXT,                -- миниатюра, JPEG data URL
  PRIMARY KEY (user_id, id)
);
CREATE INDEX meals_user_time ON meals(user_id, time);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
