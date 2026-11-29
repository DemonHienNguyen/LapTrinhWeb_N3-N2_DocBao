-- One-time migration for databases created with the previous backend schema.
-- Run only when users has the old `name` and `is_active` columns.
USE app_db;

ALTER TABLE users
  CHANGE COLUMN name full_name VARCHAR(100) NOT NULL,
  ADD COLUMN avatar_url VARCHAR(500) NULL AFTER password_hash,
  CHANGE COLUMN is_active status VARCHAR(20) NOT NULL DEFAULT 'active';

UPDATE users
SET status = CASE WHEN status IN ('1', 'active') THEN 'active' ELSE 'locked' END;

ALTER TABLE users
  MODIFY COLUMN status ENUM('active', 'locked') NOT NULL DEFAULT 'active';
