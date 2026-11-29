// Tiện ích dùng chung cho form Đăng nhập / Đăng ký:
// validate từng ô, hiện lỗi ngay dưới input, ẩn/hiện mật khẩu, lưu phiên đăng nhập và chuyển hướng.
// Cần nạp sau: config.js -> api.js -> utils.js -> auth.js

const AUTH_FORM = (() => {
  const USER_KEY = CONFIG.AUTH_USER_KEY || "user";
  const FLASH_KEY = "flash_toast";
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // ---------- Hiển thị lỗi theo từng ô ----------
  function errorElementFor(input) {
    return document.getElementById(`${input.id}-error`);
  }

  function setFieldError(input, message) {
    const field = input.closest(".auth-field");
    const errorElement = errorElementFor(input);
    const hasError = Boolean(message);
    if (field) field.classList.toggle("is-invalid", hasError);
    input.setAttribute("aria-invalid", String(hasError));
    if (errorElement) {
      errorElement.textContent = message || "";
      errorElement.hidden = !hasError;
    }
  }

  // validators: { "id-cua-input": (value, form) => "thông báo lỗi" | "" }
  function validateField(form, input, validators) {
    const validator = validators[input.id];
    if (!validator) return true;
    const message = validator(input.value, form) || "";
    setFieldError(input, message);
    return !message;
  }

  function validateAll(form, validators) {
    let firstInvalid = null;
    Object.keys(validators).forEach((id) => {
      const input = document.getElementById(id);
      if (input && !validateField(form, input, validators) && !firstInvalid) firstInvalid = input;
    });
    return firstInvalid;
  }

  // Kiểm tra khi rời ô; sau lần đầu bị lỗi thì kiểm tra lại ngay khi gõ
  function attachLiveValidation(form, validators, dependents = {}) {
    Object.keys(validators).forEach((id) => {
      const input = document.getElementById(id);
      if (!input) return;
      input.addEventListener("blur", () => {
        if (input.value !== "") input.dataset.touched = "true";
        if (input.dataset.touched) validateField(form, input, validators);
      });
      input.addEventListener("input", () => {
        if (input.dataset.touched || input.getAttribute("aria-invalid") === "true") {
          validateField(form, input, validators);
        }
        (dependents[id] || []).forEach((otherId) => {
          const other = document.getElementById(otherId);
          if (other && other.dataset.touched) validateField(form, other, validators);
        });
      });
    });
  }

  // ---------- Ẩn / hiện mật khẩu ----------
  function setupPasswordToggles(root = document) {
    root.querySelectorAll("[data-toggle-password]").forEach((button) => {
      const input = document.getElementById(button.dataset.togglePassword);
      if (!input) return;
      button.addEventListener("click", () => {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.textContent = show ? "Ẩn" : "Hiện";
        button.setAttribute("aria-label", show ? "Ẩn mật khẩu" : "Hiện mật khẩu");
        button.setAttribute("aria-pressed", String(show));
        input.focus();
      });
    });
  }

  function setLoading(button, loading, loadingText) {
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.disabled = loading;
    button.classList.toggle("is-loading", loading);
    button.textContent = loading ? loadingText : button.dataset.label;
  }

  // ---------- Phiên đăng nhập ----------
  // Lưu JWT bằng AUTH.setToken (key CONFIG.AUTH_TOKEN_KEY = "token", api.js tự đọc key này)
  // và lưu thông tin user dạng JSON ở key CONFIG.AUTH_USER_KEY.
  function saveSession(result) {
    const session = AUTH.setToken(result && result.access_token);
    const user = (result && result.user) || {
      id: session.payload.sub,
      name: session.payload.name,
      email: session.payload.email,
      role: session.payload.role,
    };
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // Trình duyệt chặn localStorage: token đã lưu, bỏ qua phần thông tin user
    }
    return { session, user };
  }

  function clearStaleUser() {
    if (AUTH.getSession().status !== "authenticated") localStorage.removeItem(USER_KEY);
  }

  // ---------- Chuyển hướng ----------
  // Ưu tiên ?redirect=..., sau đó trang trước (cùng domain, không phải login/register).
  function isSafeTarget(value) {
    if (!value) return null;
    try {
      const url = new URL(value, window.location.href);
      if (url.origin !== window.location.origin) return null;
      if (/\/(login|register)\.html$/i.test(url.pathname)) return null;
      return url.href;
    } catch {
      return null;
    }
  }

  function getRedirectParam() {
    return new URLSearchParams(window.location.search).get("redirect") || "";
  }

  function getRedirectTarget(fallback) {
    return isSafeTarget(getRedirectParam()) || isSafeTarget(document.referrer) || fallback;
  }

  // Giữ tham số redirect khi chuyển qua lại giữa Đăng nhập và Đăng ký
  function keepRedirectOnLinks(selector) {
    const redirect = getRedirectParam() || (isSafeTarget(document.referrer) ? document.referrer : "");
    if (!redirect) return;
    document.querySelectorAll(selector).forEach((link) => {
      const url = new URL(link.getAttribute("href"), window.location.href);
      url.searchParams.set("redirect", redirect);
      link.href = url.href;
    });
  }

  function redirectWithMessage(target, message) {
    showToast(message, "success");
    try {
      // Trang tin tức (index / danh mục / bài viết) sẽ hiển thị lại thông báo sau khi chuyển trang
      sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message, type: "success" }));
    } catch { /* bỏ qua */ }
    setTimeout(() => window.location.assign(target), 700);
  }

  // ---------- Diễn giải lỗi từ backend ----------
  function normalize(text) {
    return String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
  }

  function rawDetail(error) {
    const detail = error && error.data && error.data.detail;
    return typeof detail === "string" ? detail : "";
  }

  function isLockedError(error) {
    const detail = normalize(rawDetail(error));
    return error.status === 403 || /\bkhoa\b|locked|disabled|inactive|bi chan/.test(detail);
  }

  // Lỗi 422 của FastAPI: [{ loc: ["body", "email"], msg: "..." }] -> { email: "..." }
  function fieldErrorsFrom422(error) {
    const detail = error && error.data && error.data.detail;
    if (!Array.isArray(detail)) return {};
    return detail.reduce((fields, item) => {
      const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : "";
      if (field && !fields[field]) fields[field] = item.msg;
      return fields;
    }, {});
  }

  return {
    EMAIL_PATTERN,
    setFieldError,
    validateAll,
    attachLiveValidation,
    setupPasswordToggles,
    setLoading,
    saveSession,
    clearStaleUser,
    getRedirectTarget,
    keepRedirectOnLinks,
    redirectWithMessage,
    rawDetail,
    isLockedError,
    fieldErrorsFrom422,
  };
})();
