-- Thêm trạng thái 'draft' (bản nháp) cho bài viết: tác giả lưu nháp mà không gửi duyệt.
-- Chạy một lần trên database đã tạo trước đó.
USE app_db;

-- Bỏ check constraint cũ (nếu có) để cho phép thêm giá trị 'draft'
SET @has_check := (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'articles'
    AND constraint_name = 'ck_articles_status'
);
SET @sql := IF(@has_check > 0,
  'ALTER TABLE articles DROP CHECK ck_articles_status',
  'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

ALTER TABLE articles
  MODIFY COLUMN status ENUM('draft', 'pending', 'published', 'rejected') NOT NULL DEFAULT 'pending';

ALTER TABLE articles
  ADD CONSTRAINT ck_articles_status
  CHECK (status IN ('draft', 'pending', 'published', 'rejected'));
