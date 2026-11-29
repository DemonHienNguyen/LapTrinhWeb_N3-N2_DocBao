// Cấu hình chung của frontend.
// Đổi API_BASE_URL nếu backend chạy ở địa chỉ/cổng khác (hoặc khi deploy).
const CONFIG = {
  API_BASE_URL: "http://127.0.0.1:8000/api",
  APP_NAME: "Tin Tức 24h",
  AUTH_TOKEN_KEY: "token",
  AUTH_USER_KEY: "user", // thông tin user (JSON) lưu sau khi đăng nhập / đăng ký
  API_TIMEOUT_MS: 10000,
};
