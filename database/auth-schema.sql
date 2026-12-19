CREATE TABLE IF NOT EXISTS auth_sessions (
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL,
  credential CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME NOT NULL,
  INDEX (expires_at),
  INDEX (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_password_resets (
  token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  credential CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME NOT NULL
) ENGINE=InnoDB;
