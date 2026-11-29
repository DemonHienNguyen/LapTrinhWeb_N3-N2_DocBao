-- Thêm cột lưu lý do từ chối bài viết cho luồng duyệt bài của Admin.
-- Chạy một lần trên database đã tạo trước đó (bảng articles chưa có cột này).
USE app_db;

ALTER TABLE articles
  ADD COLUMN rejection_reason VARCHAR(500) NULL AFTER status;
