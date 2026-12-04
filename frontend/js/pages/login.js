// Trang Đăng nhập: validate phía client -> POST /api/auth/login -> lưu JWT + user -> chuyển hướng.

const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginButton = document.getElementById("login-submit");
const loginAlert = document.getElementById("login-error");
const loginAlertTitle = document.getElementById("login-error-title");
const loginAlertText = document.getElementById("login-error-text");

// Đích mặc định: admin -> trang Quản trị, thành viên -> trang chủ (nếu không có trang trước đó)
function destinationFor(session) {
  const fallback = AUTH.hasAnyRole(["admin"], session.payload) ? "admin.html" : "../index.html";
  return AUTH_FORM.getRedirectTarget(fallback);
}

// Đã đăng nhập rồi thì không cần ở lại trang này
const existingSession = AUTH.getSession();
if (existingSession.status === "authenticated") {
  window.location.replace(destinationFor(existingSession));
}
AUTH_FORM.clearStaleUser();
AUTH_FORM.keepRedirectOnLinks("[data-auth-switch]");
AUTH_FORM.setupPasswordToggles(loginForm);

// Gợi ý khi bị chuyển tới đây từ trang cần đăng nhập
if (new URLSearchParams(window.location.search).get("redirect")) {
  showToast("Vui lòng đăng nhập để tiếp tục.", "info");
}

const loginValidators = {
  "login-email": (value) => {
    const email = value.trim();
    if (!email) return "Vui lòng nhập email.";
    if (!AUTH_FORM.EMAIL_PATTERN.test(email)) return "Email không đúng định dạng (ví dụ: ten@example.com).";
    return "";
  },
  "login-password": (value) => {
    if (!value) return "Vui lòng nhập mật khẩu.";
    if (value.length < 8) return "Mật khẩu phải có ít nhất 8 ký tự.";
    return "";
  },
};
AUTH_FORM.attachLiveValidation(loginForm, loginValidators);

function showLoginAlert(title, text, variant = "error") {
  loginAlert.className = `auth-alert auth-alert-${variant}`;
  loginAlertTitle.textContent = title;
  loginAlertText.textContent = text;
  loginAlert.hidden = false;
}

function hideLoginAlert() {
  loginAlert.hidden = true;
}

function handleLoginError(error) {
  const detail = AUTH_FORM.rawDetail(error);

  if (AUTH_FORM.isLockedError(error)) {
    const message = "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên để được hỗ trợ.";
    showLoginAlert("Tài khoản bị khóa", detail && error.status !== 403 ? detail : message, "warning");
    showToast(message, "error");
    return;
  }

  switch (error.status) {
    case 0:
      showLoginAlert("Không kết nối được máy chủ", error.message, "error");
      showToast("Không kết nối được máy chủ. Vui lòng thử lại sau.", "error");
      break;
    case 400:
    case 401: {
      // api.js dịch 401 thành "phiên hết hạn" -> với trang đăng nhập cần câu báo đúng ngữ cảnh
      const message = (detail || "Email hoặc mật khẩu không đúng").replace(/\.$/, "");
      showLoginAlert("Đăng nhập thất bại", `${message}. Vui lòng kiểm tra lại thông tin.`, "error");
      AUTH_FORM.setFieldError(loginPassword, "Kiểm tra lại mật khẩu.");
      showToast("Sai email hoặc mật khẩu.", "error");
      loginPassword.select();
      break;
    }
    case 422: {
      const fields = AUTH_FORM.fieldErrorsFrom422(error);
      if (fields.email) AUTH_FORM.setFieldError(loginEmail, "Email không hợp lệ.");
      if (fields.password) AUTH_FORM.setFieldError(loginPassword, "Mật khẩu không hợp lệ.");
      showLoginAlert("Thông tin chưa hợp lệ", "Vui lòng kiểm tra lại các ô được đánh dấu.", "error");
      break;
    }
    case 429:
      showLoginAlert("Thử lại sau", "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi một lát.", "warning");
      showToast("Đăng nhập quá nhiều lần, vui lòng thử lại sau.", "warning");
      break;
    default:
      showLoginAlert("Đăng nhập thất bại", error.message || "Đã có lỗi xảy ra, vui lòng thử lại.", "error");
      showToast(error.message || "Đăng nhập thất bại.", "error");
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideLoginAlert();

  const firstInvalid = AUTH_FORM.validateAll(loginForm, loginValidators);
  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }

  AUTH_FORM.setLoading(loginButton, true, "Đang đăng nhập...");
  try {
    const result = await api.post("/auth/login", {
      email: loginEmail.value.trim().toLowerCase(),
      password: loginPassword.value,
    });
    const { session, user } = AUTH_FORM.saveSession(result);
    const displayName = (user && (user.name || user.full_name)) || session.payload.name || "bạn";
    AUTH_FORM.redirectWithMessage(destinationFor(session), `Đăng nhập thành công. Chào mừng ${displayName}!`);
  } catch (error) {
    handleLoginError(error);
    AUTH_FORM.setLoading(loginButton, false);
  }
});
