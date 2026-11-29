// Trang Đăng ký: validate phía client -> POST /api/auth/register -> lưu JWT + user -> chuyển hướng.
// Backend trả về access_token ngay sau khi tạo tài khoản nên người dùng được đăng nhập luôn.

const registerForm = document.getElementById("register-form");
const registerName = document.getElementById("register-name");
const registerEmail = document.getElementById("register-email");
const registerPassword = document.getElementById("register-password");
const confirmPassword = document.getElementById("register-confirm-password");
const registerButton = document.getElementById("register-submit");
const registerAlert = document.getElementById("register-error");
const registerAlertTitle = document.getElementById("register-error-title");
const registerAlertText = document.getElementById("register-error-text");
const strengthBox = document.getElementById("password-strength");
const strengthText = document.getElementById("password-strength-text");

if (AUTH.getSession().status === "authenticated") {
  showToast("Bạn đã đăng nhập. Đang chuyển về trang chủ...", "info");
  setTimeout(() => window.location.replace(AUTH_FORM.getRedirectTarget("../index.html")), 600);
}
AUTH_FORM.clearStaleUser();
AUTH_FORM.keepRedirectOnLinks("[data-auth-switch]");
AUTH_FORM.setupPasswordToggles(registerForm);

const registerValidators = {
  "register-name": (value) => {
    const name = value.trim();
    if (!name) return "Vui lòng nhập họ và tên.";
    if (name.length < 2) return "Họ và tên quá ngắn.";
    if (name.length > 100) return "Họ và tên tối đa 100 ký tự.";
    return "";
  },
  "register-email": (value) => {
    const email = value.trim();
    if (!email) return "Vui lòng nhập email.";
    if (!AUTH_FORM.EMAIL_PATTERN.test(email)) return "Email không đúng định dạng (ví dụ: ten@example.com).";
    return "";
  },
  "register-password": (value) => {
    if (!value) return "Vui lòng nhập mật khẩu.";
    if (value.length < 8) return `Mật khẩu phải có ít nhất 8 ký tự (hiện có ${value.length}).`;
    if (value.length > 128) return "Mật khẩu tối đa 128 ký tự.";
    if (/^\s|\s$/.test(value)) return "Mật khẩu không nên bắt đầu hoặc kết thúc bằng khoảng trắng.";
    return "";
  },
  "register-confirm-password": (value) => {
    if (!value) return "Vui lòng nhập lại mật khẩu.";
    if (value !== registerPassword.value) return "Mật khẩu xác nhận không khớp.";
    return "";
  },
};
// Khi sửa mật khẩu, ô "Nhập lại mật khẩu" được kiểm tra lại
AUTH_FORM.attachLiveValidation(registerForm, registerValidators, {
  "register-password": ["register-confirm-password"],
});

// ---------- Độ mạnh mật khẩu (chỉ gợi ý, không chặn đăng ký) ----------
function passwordScore(value) {
  if (value.length < 8) return value ? 1 : 0;
  let score = 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 0.5;
  if (/[^A-Za-z0-9]/.test(value)) score += 0.5;
  if (value.length >= 12) score += 0.5;
  return Math.min(3, Math.floor(score));
}

registerPassword.addEventListener("input", () => {
  const level = passwordScore(registerPassword.value);
  strengthBox.dataset.level = String(level);
  strengthText.textContent = [
    "Dùng chữ hoa, chữ thường, số và ký tự đặc biệt để mật khẩu mạnh hơn.",
    "Mật khẩu yếu.",
    "Mật khẩu trung bình.",
    "Mật khẩu mạnh.",
  ][level];
});

function showRegisterAlert(title, text, variant = "error") {
  registerAlert.className = `auth-alert auth-alert-${variant}`;
  registerAlertTitle.textContent = title;
  registerAlertText.textContent = text;
  registerAlert.hidden = false;
}

function handleRegisterError(error) {
  const detail = AUTH_FORM.rawDetail(error);
  switch (error.status) {
    case 0:
      showRegisterAlert("Không kết nối được máy chủ", error.message);
      showToast("Không kết nối được máy chủ. Vui lòng thử lại sau.", "error");
      break;
    case 409:
      AUTH_FORM.setFieldError(registerEmail, detail || "Email này đã được đăng ký.");
      showRegisterAlert("Email đã tồn tại", "Hãy dùng email khác hoặc đăng nhập bằng email này.", "warning");
      showToast("Email này đã được đăng ký.", "warning");
      registerEmail.focus();
      break;
    case 422: {
      const fields = AUTH_FORM.fieldErrorsFrom422(error);
      if (fields.name) AUTH_FORM.setFieldError(registerName, "Họ và tên không hợp lệ.");
      if (fields.email) AUTH_FORM.setFieldError(registerEmail, "Email không hợp lệ.");
      if (fields.password) AUTH_FORM.setFieldError(registerPassword, "Mật khẩu phải từ 8 đến 128 ký tự.");
      showRegisterAlert("Thông tin chưa hợp lệ", "Vui lòng kiểm tra lại các ô được đánh dấu.");
      break;
    }
    case 403:
      showRegisterAlert("Không thể đăng ký", detail || "Tài khoản đã bị khóa hoặc không được phép đăng ký.", "warning");
      showToast("Không thể đăng ký tài khoản này.", "error");
      break;
    default:
      showRegisterAlert("Đăng ký thất bại", error.message || "Đã có lỗi xảy ra, vui lòng thử lại.");
      showToast(error.message || "Đăng ký thất bại.", "error");
  }
}

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  registerAlert.hidden = true;

  const firstInvalid = AUTH_FORM.validateAll(registerForm, registerValidators);
  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }

  AUTH_FORM.setLoading(registerButton, true, "Đang tạo tài khoản...");
  try {
    const result = await api.post("/auth/register", {
      name: registerName.value.trim(),
      email: registerEmail.value.trim().toLowerCase(),
      password: registerPassword.value,
    });
    const { user } = AUTH_FORM.saveSession(result);
    const displayName = (user && (user.name || user.full_name)) || registerName.value.trim();
    AUTH_FORM.redirectWithMessage(
      AUTH_FORM.getRedirectTarget("../index.html"),
      `Đăng ký thành công. Chào mừng ${displayName} đến với ${CONFIG.APP_NAME}!`,
    );
  } catch (error) {
    handleRegisterError(error);
    AUTH_FORM.setLoading(registerButton, false);
  }
});
