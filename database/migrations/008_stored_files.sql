-- File storage inside the database, used when the app runs on a host without a permanent disk (e.g. Vercel).
CREATE TABLE IF NOT EXISTS stored_files (
  area VARCHAR(20) NOT NULL,
  name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NULL,
  size_bytes INT UNSIGNED NOT NULL,
  data LONGBLOB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (area, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
