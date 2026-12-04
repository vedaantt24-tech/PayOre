-- Owner sign-in by username and a mandatory password change on first login.
ALTER TABLE owner_accounts
  ADD COLUMN username VARCHAR(60) NULL AFTER id,
  ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER password_hash,
  ADD COLUMN password_changed_at DATETIME NULL AFTER must_change_password,
  MODIFY email VARCHAR(190) NULL,
  ADD UNIQUE KEY uq_owner_username (username);
