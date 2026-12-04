// Trang cá nhân đã tách thành từng trang riêng, dùng chung file script này:
//
//   pages/profile.html           -> Tổng quan
//   pages/profile-info.html      -> Hồ sơ cá nhân (ảnh đại diện + thông tin)
//   pages/profile-password.html  -> Đổi mật khẩu
//   pages/profile-articles.html  -> Bài viết của tôi (+ modal sửa bài)
//
// Mỗi khối bên dưới chỉ khởi tạo khi trang đang mở có phần tử của khối đó,
// nhờ vậy không cần file JS riêng cho từng trang.
//
// API dùng tới:
//   GET /api/users/me                     -> hồ sơ
//   PUT/PATCH /api/users/me               -> sửa họ tên / ảnh đại diện
//   POST|PUT /api/users/me/avatar         -> tải ảnh đại diện (FormData)
//   PUT /api/users/me/password            -> đổi mật khẩu
//   GET /api/users/me/articles            -> bài viết của tôi (mọi trạng thái)
//   PUT/DELETE /api/articles/:id          -> sửa / xoá bài của mình

const profileDashboard = document.getElementById("profile-dashboard");

if (AUTH.requireAnyRole(["member", "admin"])) {
  const { payload } = AUTH.getSession();
  const isAdmin = AUTH.hasAnyRole(["admin"], payload);
  const roleLabel = isAdmin ? "Quản trị viên" : "Thành viên";
  const userId = String(payload.sub ?? payload.id ?? "");

  profileDashboard.hidden = false;
  const roleBadge = document.getElementById("profile-role");
  if (roleBadge) roleBadge.textContent = roleLabel;
  const logoutButton = document.querySelector("[data-logout]");
  if (logoutButton) logoutButton.addEventListener("click", AUTH.logout);

  // ==========================================================
  // Tiện ích chung
  // ==========================================================
  const USER_KEY = CONFIG.AUTH_USER_KEY || "user";
  const MY_ARTICLES_KEY = `docbao_my_articles_${userId || "me"}`;
  const MAX_AVATAR_SIZE = 2 * 1024 * 1024;
  const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"];

  // escapeHtml không escape dấu nháy -> dùng cho giá trị nằm trong thuộc tính HTML
  const escapeAttr = (value) => escapeHtml(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  // Lỗi "backend chưa chạy / chưa có route" -> chuyển sang chế độ demo
  const isUnavailable = (error) => !error || [0, 404, 405, 501].includes(error.status);
  const firstValue = (...values) => values.find((value) => value !== undefined && value !== null && value !== "");

  let currentUser = null;
  let profileMode = "api"; // "api" | "local" (chỉ khi backend không có API)

  function setText(id, text) {
    const element = document.getElementById(id);
    if (element) element.textContent = text;
  }

  function readStoredUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || "{}") || {}; } catch { return {}; }
  }

  function writeStoredUser(patch) {
    const merged = { ...readStoredUser(), ...patch };
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(merged));
      return true;
    } catch {
      return false; // hết dung lượng (vd: ảnh base64 quá lớn) hoặc bị chặn
    }
  }

  // Ảnh từ backend có thể là đường dẫn tương đối "/uploads/..." -> ghép với origin của API
  function resolveMediaUrl(url) {
    if (!url) return "";
    if (/^(https?:|data:image\/|blob:)/i.test(url)) return url;
    try {
      return new URL(url, new URL(CONFIG.API_BASE_URL).origin).href;
    } catch {
      return url;
    }
  }

  function setFieldError(input, message) {
    const errorEl = document.getElementById(`${input.id}-error`);
    if (errorEl) errorEl.textContent = message || "";
    input.classList.toggle("is-invalid", Boolean(message));
    input.setAttribute("aria-invalid", message ? "true" : "false");
  }

  function setLoading(button, loading, loadingText) {
    if (loading) {
      button.dataset.label = button.textContent;
      button.textContent = loadingText;
      button.disabled = true;
    } else {
      button.textContent = button.dataset.label || button.textContent;
      button.disabled = false;
    }
  }

  // Thử lần lượt nhiều endpoint: endpoint chưa có (404/405/501) thì thử cái tiếp theo.
  async function tryEndpoints(calls) {
    let lastError = null;
    for (const call of calls) {
      try {
        return await call();
      } catch (error) {
        lastError = error;
        if (!isUnavailable(error) || error.status === 0) throw error;
      }
    }
    throw lastError;
  }

  function handleSessionExpired(error) {
    if (error && error.status === 401 && AUTH.getSession().status !== "authenticated") {
      const redirect = encodeURIComponent(window.location.pathname + window.location.search);
      setTimeout(() => window.location.replace(`login.html?redirect=${redirect}`), 1500);
    }
  }

  // ---------- Modal dùng chung (overlay, nút ×, bấm ra ngoài, Esc, giữ focus) ----------
  function createModal(overlay) {
    let lastFocused = null;
    const focusables = () => [...overlay.querySelectorAll("a[href], button:not([disabled]), input:not([disabled]), select, textarea")]
      .filter((element) => element.offsetParent !== null);

    function close() {
      if (overlay.hidden) return;
      overlay.hidden = true;
      document.body.classList.remove("modal-open");
      if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
    }

    function open(focusTarget) {
      lastFocused = document.activeElement;
      overlay.hidden = false;
      document.body.classList.add("modal-open");
      (focusTarget || focusables()[0] || overlay).focus();
    }

    overlay.addEventListener("click", (event) => {
      if (event.target === overlay || event.target.closest("[data-close-modal]")) close();
    });
    document.addEventListener("keydown", (event) => {
      if (overlay.hidden) return;
      if (event.key === "Escape") { close(); return; }
      if (event.key === "Tab") {
        const items = focusables();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    return { open, close };
  }

  // Hộp xác nhận trong trang (không dùng confirm mặc định của trình duyệt)
  function askConfirm({ title, message, confirmText = "Đồng ý", danger = false }) {
    const dialog = document.getElementById("profile-confirm");
    if (!dialog || typeof dialog.showModal !== "function") {
      return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }
    const okButton = document.getElementById("profile-confirm-ok");
    document.getElementById("profile-confirm-title").textContent = title;
    document.getElementById("profile-confirm-text").textContent = message;
    okButton.textContent = confirmText;
    okButton.classList.toggle("btn-danger-solid", danger);
    okButton.classList.toggle("btn-primary", !danger);
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    });
  }

  // ==========================================================
  // Hồ sơ: chuẩn hoá + hiển thị
  // ==========================================================
  const demoNote = document.getElementById("profile-demo-note");

  function normalizeUser(raw) {
    const source = (raw && (raw.user || raw.data || raw.item)) || raw || {};
    const stored = readStoredUser();
    return {
      id: String(firstValue(source.id, stored.id, payload.sub, payload.id, "")),
      full_name: firstValue(source.full_name, source.name, stored.full_name, stored.name, payload.full_name, payload.name, payload.username, ""),
      email: firstValue(source.email, stored.email, payload.email, ""),
      role: firstValue(source.role, stored.role, payload.role, isAdmin ? "admin" : "member"),
      avatar_url: firstValue(source.avatar_url, stored.avatar_url, payload.avatar_url, ""),
      created_at: firstValue(source.created_at, stored.created_at, ""),
    };
  }

  function displayNameOf(user) {
    return user.full_name || user.email || payload.username || payload.sub || "Thành viên";
  }

  function renderAvatar(url, name) {
    const preview = document.getElementById("avatar-preview");
    const initial = document.getElementById("avatar-initial");
    if (!preview || !initial) return;
    initial.textContent = (name || "?").trim().charAt(0).toUpperCase() || "?";
    const resolved = resolveMediaUrl(url);
    if (resolved) {
      preview.src = resolved;
      preview.hidden = false;
      initial.hidden = true;
    } else {
      preview.removeAttribute("src");
      preview.hidden = true;
      initial.hidden = false;
    }
  }

  function renderUser(user) {
    const name = displayNameOf(user);
    setText("profile-name", name);
    setText("profile-name-detail", name);
    setText("profile-email", user.email || "Chưa có trong token");
    setText("profile-subject", user.id || "Chưa có trong token");
    setText("profile-joined", user.created_at ? NEWS.formatDate(user.created_at) : "—");
    setText("profile-role", user.role === "admin" ? "Quản trị viên" : roleLabel);

    const emailInput = document.getElementById("profile-email-input");
    if (emailInput) emailInput.value = user.email || "";
    const roleInput = document.getElementById("profile-role-input");
    if (roleInput) roleInput.value = user.role === "admin" ? "Quản trị viên" : roleLabel;
    const fullNameInput = document.getElementById("profile-full-name");
    if (fullNameInput) {
      fullNameInput.value = user.full_name || "";
      fullNameInput.defaultValue = user.full_name || "";
    }
    renderAvatar(user.avatar_url, name);
  }

  function showDemoNote() {
    if (demoNote) demoNote.hidden = false;
  }

  async function loadProfile() {
    try {
      const data = await api.get("/users/me");
      profileMode = "api";
      currentUser = normalizeUser(data);
      writeStoredUser({ id: currentUser.id, full_name: currentUser.full_name, name: currentUser.full_name,
        email: currentUser.email, role: currentUser.role, avatar_url: currentUser.avatar_url });
    } catch (error) {
      if (!isUnavailable(error)) {
        showToast(`Không tải được hồ sơ: ${error.message}`, "error");
        handleSessionExpired(error);
      }
      profileMode = "local";
      currentUser = normalizeUser(null);
      showDemoNote();
    }
    renderUser(currentUser);
    return currentUser;
  }

  // ==========================================================
  // 1. Hồ sơ cá nhân (pages/profile-info.html)
  // ==========================================================
  function initProfileInfo() {
    const profileForm = document.getElementById("profile-form");
    if (!profileForm) return null;

    const fullNameInput = document.getElementById("profile-full-name");
    const profileSave = document.getElementById("profile-save");

    fullNameInput.addEventListener("input", () => {
      if (fullNameInput.value.trim()) setFieldError(fullNameInput, "");
    });

    profileForm.addEventListener("reset", () => {
      // Đợi trình duyệt reset xong rồi xoá lỗi
      setTimeout(() => setFieldError(fullNameInput, ""), 0);
    });

    profileForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const fullName = fullNameInput.value.trim().replace(/\s+/g, " ");
      if (!fullName) {
        setFieldError(fullNameInput, "Họ và tên không được để trống.");
        fullNameInput.focus();
        return;
      }
      if (fullName.length < 2) {
        setFieldError(fullNameInput, "Họ và tên phải có ít nhất 2 ký tự.");
        fullNameInput.focus();
        return;
      }
      if (fullName === currentUser.full_name) {
        showToast("Thông tin không có thay đổi.", "info");
        return;
      }

      setLoading(profileSave, true, "Đang lưu...");
      try {
        let savedUser = { ...currentUser, full_name: fullName };
        if (profileMode === "api") {
          try {
            const data = await tryEndpoints([
              () => api.put("/users/me", { full_name: fullName }),
              () => api.patch("/users/me", { full_name: fullName }),
            ]);
            const source = (data && typeof data === "object" && (data.user || data.data || data)) || {};
            savedUser = {
              ...currentUser,
              full_name: firstValue(source.full_name, source.name, fullName),
              avatar_url: firstValue(source.avatar_url, currentUser.avatar_url, ""),
            };
          } catch (error) {
            if (!isUnavailable(error) || error.status === 0) throw error;
            profileMode = "local";
            showDemoNote();
          }
        }
        currentUser = savedUser;
        writeStoredUser({ full_name: fullName, name: fullName });
        renderUser(currentUser);
        showToast(profileMode === "api" ? "Đã cập nhật thông tin cá nhân." : "Đã lưu thông tin (demo – lưu trên trình duyệt).", "success");
      } catch (error) {
        if (error.status === 422) setFieldError(fullNameInput, error.message);
        showToast(`Cập nhật thất bại: ${error.message}`, "error");
        handleSessionExpired(error);
      } finally {
        setLoading(profileSave, false);
      }
    });

    // ---------- Ảnh đại diện: preview + upload ----------
    const avatarFrame = document.getElementById("avatar-frame");
    const avatarPreview = document.getElementById("avatar-preview");
    const avatarInput = document.getElementById("avatar-input");
    const avatarSave = document.getElementById("avatar-save");
    const avatarCancel = document.getElementById("avatar-cancel");
    const avatarHint = document.getElementById("avatar-hint");
    const AVATAR_HINT = avatarHint.textContent;
    let selectedFile = null;
    let previewUrl = null;

    function clearSelection() {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = null;
      selectedFile = null;
      avatarInput.value = "";
      avatarSave.disabled = true;
      avatarCancel.hidden = true;
      avatarFrame.classList.remove("is-preview");
      avatarHint.textContent = AVATAR_HINT;
      avatarHint.classList.remove("text-error");
    }

    avatarPreview.addEventListener("error", () => {
      // Ảnh hỏng -> quay về chữ cái đầu tên
      avatarPreview.hidden = true;
      document.getElementById("avatar-initial").hidden = false;
    });

    avatarInput.addEventListener("change", () => {
      const file = avatarInput.files && avatarInput.files[0];
      if (!file) return;
      if (!AVATAR_TYPES.includes(file.type)) {
        clearSelection();
        renderAvatar(currentUser.avatar_url, displayNameOf(currentUser));
        avatarHint.textContent = "Chỉ chấp nhận ảnh PNG, JPG hoặc WEBP.";
        avatarHint.classList.add("text-error");
        showToast("Định dạng ảnh không hợp lệ (chỉ PNG, JPG, WEBP).", "error");
        return;
      }
      if (file.size > MAX_AVATAR_SIZE) {
        clearSelection();
        renderAvatar(currentUser.avatar_url, displayNameOf(currentUser));
        avatarHint.textContent = `Ảnh ${(file.size / 1024 / 1024).toFixed(1)}MB vượt quá giới hạn 2MB.`;
        avatarHint.classList.add("text-error");
        showToast("Ảnh vượt quá dung lượng tối đa 2MB.", "error");
        return;
      }

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      selectedFile = file;
      previewUrl = URL.createObjectURL(file);
      avatarPreview.src = previewUrl;
      avatarPreview.hidden = false;
      document.getElementById("avatar-initial").hidden = true;
      avatarFrame.classList.add("is-preview");
      avatarSave.disabled = false;
      avatarCancel.hidden = false;
      avatarHint.classList.remove("text-error");
      avatarHint.textContent = `Xem trước: ${file.name} (${Math.max(1, Math.round(file.size / 1024))}KB) – bấm "Lưu ảnh đại diện" để cập nhật.`;
    });

    avatarCancel.addEventListener("click", () => {
      clearSelection();
      renderAvatar(currentUser.avatar_url, displayNameOf(currentUser));
    });

    function readAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Không đọc được file ảnh."));
        reader.readAsDataURL(file);
      });
    }

    function avatarFormData(field) {
      const formData = new FormData();
      formData.append(field, selectedFile, selectedFile.name);
      return formData;
    }

    async function uploadAvatar() {
      const send = async (field) => tryEndpoints([
        () => api.post("/users/me/avatar", avatarFormData(field)),
        () => api.put("/users/me/avatar", avatarFormData(field)),
      ]);
      try {
        return await send("file");
      } catch (error) {
        // Backend đặt tên field khác ("avatar") -> FastAPI trả 422, thử lại một lần
        if (error.status === 422) return send("avatar");
        throw error;
      }
    }

    avatarSave.addEventListener("click", async () => {
      if (!selectedFile) return;
      setLoading(avatarSave, true, "Đang tải lên...");
      avatarCancel.disabled = true;
      try {
        let newUrl = "";
        let savedLocally = profileMode === "local";
        if (profileMode === "api") {
          try {
            const data = await uploadAvatar();
            const source = (data && (data.user || data.data || data)) || {};
            newUrl = firstValue(source.avatar_url, source.url, source.path, "");
          } catch (error) {
            if (!isUnavailable(error) || error.status === 0) throw error;
            savedLocally = true;
            showDemoNote();
          }
        }
        if (savedLocally || !newUrl) {
          newUrl = await readAsDataUrl(selectedFile);
          savedLocally = true;
        }
        currentUser = { ...currentUser, avatar_url: newUrl };
        const stored = writeStoredUser({ avatar_url: newUrl });
        clearSelection();
        renderAvatar(newUrl, displayNameOf(currentUser));
        if (savedLocally && !stored) {
          showToast("Đã đổi ảnh trên trang, nhưng trình duyệt không đủ dung lượng để lưu lại (demo).", "warning");
        } else {
          showToast(savedLocally ? "Đã cập nhật ảnh đại diện (demo – lưu trên trình duyệt)." : "Đã cập nhật ảnh đại diện.", "success");
        }
      } catch (error) {
        showToast(`Tải ảnh thất bại: ${error.message}`, "error");
        handleSessionExpired(error);
      } finally {
        setLoading(avatarSave, false);
        avatarSave.disabled = !selectedFile;
        avatarCancel.disabled = false;
      }
    });

    return { render: () => renderUser(currentUser) };
  }

  // ==========================================================
  // 2. Đổi mật khẩu (pages/profile-password.html)
  // ==========================================================
  function initPassword() {
    const passwordForm = document.getElementById("password-form");
    if (!passwordForm) return;

    const currentPassword = document.getElementById("current-password");
    const newPassword = document.getElementById("new-password");
    const confirmPassword = document.getElementById("confirm-password");
    const passwordSave = document.getElementById("password-save");

    passwordForm.querySelectorAll("[data-toggle-password]").forEach((button) => {
      const input = document.getElementById(button.dataset.togglePassword);
      button.addEventListener("click", () => {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.textContent = show ? "Ẩn" : "Hiện";
        button.setAttribute("aria-label", show ? "Ẩn mật khẩu" : "Hiện mật khẩu");
        button.setAttribute("aria-pressed", String(show));
        input.focus();
      });
    });

    function validatePasswords() {
      const errors = {
        current: currentPassword.value ? "" : "Vui lòng nhập mật khẩu hiện tại.",
        next: "",
        confirm: "",
      };
      if (!newPassword.value) errors.next = "Vui lòng nhập mật khẩu mới.";
      else if (newPassword.value.length < 8) errors.next = "Mật khẩu mới phải có ít nhất 8 ký tự.";
      else if (newPassword.value === currentPassword.value) errors.next = "Mật khẩu mới phải khác mật khẩu hiện tại.";
      if (!confirmPassword.value) errors.confirm = "Vui lòng xác nhận mật khẩu mới.";
      else if (confirmPassword.value !== newPassword.value) errors.confirm = "Mật khẩu xác nhận không khớp.";

      setFieldError(currentPassword, errors.current);
      setFieldError(newPassword, errors.next);
      setFieldError(confirmPassword, errors.confirm);
      return !errors.current && !errors.next && !errors.confirm;
    }

    [currentPassword, newPassword, confirmPassword].forEach((input) => {
      input.addEventListener("input", () => {
        if (input.classList.contains("is-invalid")) validatePasswords();
      });
    });

    function resetPasswordForm() {
      passwordForm.reset();
      [currentPassword, newPassword, confirmPassword].forEach((input) => {
        setFieldError(input, "");
        input.type = "password";
      });
      passwordForm.querySelectorAll("[data-toggle-password]").forEach((button) => {
        button.textContent = "Hiện";
        button.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-label", "Hiện mật khẩu");
      });
    }

    passwordForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!validatePasswords()) {
        const firstInvalid = passwordForm.querySelector(".is-invalid");
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const body = {
        current_password: currentPassword.value,
        new_password: newPassword.value,
        confirm_password: confirmPassword.value,
      };
      setLoading(passwordSave, true, "Đang đổi...");
      try {
        await tryEndpoints([
          () => api.put("/users/me/password", body),
          () => api.post("/auth/change-password", body),
        ]);
        resetPasswordForm();
        showToast("Đổi mật khẩu thành công.", "success");
      } catch (error) {
        const detail = error.data && typeof error.data.detail === "string" ? error.data.detail : "";
        switch (error.status) {
          case 0:
          case 404:
          case 405:
          case 501:
            resetPasswordForm();
            showToast("Backend chưa có API đổi mật khẩu – dữ liệu đã hợp lệ phía client (demo).", "warning");
            break;
          case 400:
            setFieldError(currentPassword, detail || "Mật khẩu hiện tại không đúng.");
            showToast(detail || "Mật khẩu hiện tại không đúng.", "error");
            currentPassword.focus();
            break;
          case 401:
            setFieldError(currentPassword, "Mật khẩu hiện tại không đúng hoặc phiên đăng nhập đã hết hạn.");
            showToast(detail || error.message, "error");
            handleSessionExpired(error);
            break;
          case 422: {
            const fieldMap = { current_password: currentPassword, new_password: newPassword, confirm_password: confirmPassword };
            if (Array.isArray(error.data && error.data.detail)) {
              error.data.detail.forEach((item) => {
                const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : "";
                if (fieldMap[field]) setFieldError(fieldMap[field], item.msg);
              });
            }
            showToast(`Dữ liệu chưa hợp lệ: ${error.message}`, "error");
            break;
          }
          default:
            showToast(`Đổi mật khẩu thất bại: ${error.message}`, "error");
        }
      } finally {
        setLoading(passwordSave, false);
      }
    });
  }

  // ==========================================================
  // 3. Bài viết của tôi (pages/profile-articles.html)
  // ==========================================================
  const STATUS = {
    draft: { label: "Bản nháp", className: "status-draft" },
    pending: { label: "Chờ duyệt", className: "status-pending" },
    published: { label: "Đã duyệt", className: "status-published" },
    rejected: { label: "Từ chối", className: "status-rejected" },
  };

  function normalizeStatus(value) {
    const status = String(value || "pending").toLowerCase();
    if (["published", "approved", "active"].includes(status)) return "published";
    if (["rejected", "denied", "declined"].includes(status)) return "rejected";
    if (["draft", "nháp", "nhap"].includes(status)) return "draft";
    return "pending";
  }

  function unwrapItems(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === "object") {
      const items = data.items || data.data || data.results || data.articles;
      if (Array.isArray(items)) return items;
    }
    return null;
  }

  function toMyArticle(raw) {
    const article = NEWS.normalizeArticle(raw);
    if (!article) return null;
    return {
      ...article,
      status: normalizeStatus(raw.status),
      authorId: String(firstValue(raw.author_id, raw.user_id, raw.author && raw.author.id, "")),
      categoryId: firstValue(raw.category_id, raw.category && raw.category.id, article.category.id),
      rawContent: firstValue(raw.content, article.contentHtml, ""),
    };
  }

  // Dữ liệu bài viết mẫu của user (demo tĩnh): lấy vài bài trong news-data.js, gán đủ 3 trạng thái
  function seedLocalArticles() {
    const statuses = ["published", "pending", "rejected", "published", "pending"];
    const name = currentUser ? displayNameOf(currentUser) : "Bạn";
    return (typeof NEWS_ARTICLES !== "undefined" ? NEWS_ARTICLES : []).slice(0, 5).map((item, index) => ({
      id: `my-${item.id}`,
      slug: item.slug,
      title: item.title,
      summary: item.summary || item.excerpt || "",
      content: item.content || (Array.isArray(item.body) ? item.body.map((p) => `<p>${escapeHtml(p)}</p>`).join("") : ""),
      thumbnail_url: item.thumbnail_url || item.image || "",
      category: item.category,
      category_slug: item.category_slug,
      category_id: (NEWS_CATEGORIES.find((category) => category.slug === item.category_slug) || {}).id,
      status: statuses[index % statuses.length],
      views_count: statuses[index % statuses.length] === "published" ? item.views_count || 0 : 0,
      created_at: item.created_at || new Date().toISOString(),
      author: name,
      author_id: userId,
    }));
  }

  function readLocalArticles() {
    try {
      const raw = localStorage.getItem(MY_ARTICLES_KEY);
      if (raw === null) {
        const seeded = seedLocalArticles();
        localStorage.setItem(MY_ARTICLES_KEY, JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return seedLocalArticles();
    }
  }

  function writeLocalArticles(items) {
    try { localStorage.setItem(MY_ARTICLES_KEY, JSON.stringify(items)); } catch { /* bỏ qua */ }
  }

  function initArticles() {
    const articlesBody = document.getElementById("my-articles-body");
    if (!articlesBody) return null;

    const articlesCount = document.getElementById("my-articles-count");
    const articlesSource = document.getElementById("my-articles-source");
    let articlesMode = "api";
    let myArticles = [];

    function statusBadge(status) {
      const info = STATUS[status] || STATUS.pending;
      return `<span class="status-badge ${info.className}">${info.label}</span>`;
    }

    function rowHtml(article) {
      const thumb = article.thumbnail && /^(https?:|data:image\/|\/|\.{0,2}\/)/i.test(article.thumbnail)
        ? `<img class="my-article-thumb" src="${escapeAttr(article.thumbnail)}" alt="" loading="lazy">`
        : '<span class="my-article-thumb is-empty" aria-hidden="true"></span>';
      // Bản nháp chưa xuất bản nên mở thẳng trình soạn thảo thay vì trang bài viết
      const articleHref = article.status === "draft"
        ? `editor.html?id=${encodeURIComponent(article.id)}`
        : `article.html?slug=${encodeURIComponent(article.slug)}`;
      return `
        <tr data-article-id="${escapeAttr(String(article.id))}">
          <td class="my-article-title" data-label="Tiêu đề">
            ${thumb}
            <a href="${articleHref}">${escapeHtml(article.title)}</a>
          </td>
          <td data-label="Chuyên mục">${escapeHtml(article.category.name || "—")}</td>
          <td data-label="Ngày tạo"><time datetime="${escapeAttr(article.createdAt)}">${escapeHtml(NEWS.formatDate(article.createdAt) || "—")}</time></td>
          <td data-label="Lượt xem">${NEWS.formatViews(article.views)}</td>
          <td data-label="Trạng thái">${statusBadge(article.status)}</td>
          <td class="actions" data-label="Thao tác">
            <button class="btn btn-small" type="button" data-edit-article="${escapeAttr(String(article.id))}">Sửa</button>
            ${article.status === "draft" || article.status === "rejected"
              ? `<button class="btn btn-small btn-primary" type="button" data-submit-article="${escapeAttr(String(article.id))}">Gửi duyệt</button>`
              : ""}
            <button class="btn btn-small btn-danger" type="button" data-delete-article="${escapeAttr(String(article.id))}">Xóa</button>
          </td>
        </tr>`;
    }

    function bindThumbFallback(root) {
      root.querySelectorAll("img.my-article-thumb").forEach((image) => {
        image.addEventListener("error", () => {
          // Ảnh bìa lỗi -> thay bằng ô placeholder cùng kích thước
          const placeholder = document.createElement("span");
          placeholder.className = "my-article-thumb is-empty";
          placeholder.setAttribute("aria-hidden", "true");
          image.replaceWith(placeholder);
        }, { once: true });
      });
    }

    function renderArticles() {
      articlesCount.textContent = myArticles.length;
      articlesSource.hidden = articlesMode !== "local";
      articlesSource.textContent = "Đang hiển thị bài viết mẫu (backend chưa có API bài viết của tôi) – thao tác Sửa/Xóa được lưu trên trình duyệt.";
      if (myArticles.length === 0) {
        articlesBody.innerHTML = `
          <tr><td colspan="6" class="my-articles-empty">
            <strong>Bạn chưa có bài viết nào.</strong>
            <span class="muted">Các bài viết bạn gửi sẽ hiển thị tại đây kèm trạng thái duyệt.</span>
          </td></tr>`;
        return;
      }
      articlesBody.innerHTML = myArticles.map(rowHtml).join("");
      bindThumbFallback(articlesBody);
    }

    async function loadMyArticles() {
      try {
        const data = await tryEndpoints([
          () => api.get("/users/me/articles", { limit: 100 }),
          () => api.get("/articles/me"),
          async () => {
            // Lọc theo author_id; bỏ bài không xác định được tác giả để không lẫn bài người khác
            const result = await api.get("/articles", { author_id: userId, limit: 50 });
            const items = unwrapItems(result) || [];
            return items.filter((item) => String(firstValue(item.author_id, item.user_id, item.author && item.author.id, "")) === userId);
          },
        ]);
        const items = unwrapItems(data);
        if (!items) throw Object.assign(new Error("Dữ liệu không hợp lệ"), { status: 404 });
        articlesMode = "api";
        myArticles = items.map(toMyArticle).filter(Boolean);
      } catch (error) {
        if (!isUnavailable(error)) {
          showToast(`Không tải được bài viết của bạn: ${error.message}`, "error");
        }
        articlesMode = "local";
        myArticles = readLocalArticles().map(toMyArticle).filter(Boolean);
      }
      myArticles.sort((a, b) => (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0));
      renderArticles();
    }

    // ---------- Xóa ----------
    async function deleteArticle(id, button) {
      const article = myArticles.find((item) => String(item.id) === id);
      if (!article) return;
      const confirmed = await askConfirm({
        title: "Xóa bài viết?",
        message: `Bài viết “${article.title}” sẽ bị xóa và không thể khôi phục.`,
        confirmText: "Xóa bài viết",
        danger: true,
      });
      if (!confirmed) return;

      button.disabled = true;
      button.textContent = "Đang xóa...";
      try {
        if (articlesMode === "api") {
          await api.delete(`/articles/${encodeURIComponent(id)}`);
        } else {
          writeLocalArticles(readLocalArticles().filter((item) => String(item.id) !== id));
        }
        myArticles = myArticles.filter((item) => String(item.id) !== id);
        const row = articlesBody.querySelector(`tr[data-article-id="${CSS.escape(id)}"]`);
        if (row && myArticles.length > 0) {
          row.remove();
          articlesCount.textContent = myArticles.length;
        } else {
          renderArticles();
        }
        showToast("Đã xóa bài viết.", "success");
      } catch (error) {
        button.disabled = false;
        button.textContent = "Xóa";
        showToast(`Xóa bài viết thất bại: ${error.message}`, "error");
        handleSessionExpired(error);
      }
    }

    // ---------- Sửa (modal) ----------
    const editOverlay = document.getElementById("article-edit-modal");
    const editModal = editOverlay ? createModal(editOverlay) : null;
    const editForm = document.getElementById("edit-article-form");
    const editTitle = document.getElementById("edit-title");
    const editCategory = document.getElementById("edit-category");
    const editThumbnail = document.getElementById("edit-thumbnail");
    const editThumbPreview = document.getElementById("edit-thumb-preview");
    const editSummary = document.getElementById("edit-summary");
    const editContent = document.getElementById("edit-content");
    const editSave = document.getElementById("edit-save");
    const editHint = document.getElementById("edit-hint");
    let editQuill = null;
    if (editContent && typeof Quill !== "undefined") {
      // Trình soạn thảo trực quan thay cho textarea HTML thô
      editQuill = new Quill(editContent, {
        theme: "snow",
        placeholder: "Viết nội dung bài viết...",
        modules: {
          toolbar: [
            ["bold", "italic", "underline"],
            [{ list: "ordered" }, { list: "bullet" }, "blockquote"],
            ["link", "clean"],
          ],
        },
      });
      editQuill.on("text-change", () => {
        if (editQuill.getText().trim()) setFieldError(editContent, "");
      });
    } else if (editContent) {
      editContent.innerHTML = '<p class="muted">Không tải được trình soạn thảo. Vui lòng tải lại trang.</p>';
    }

    function editorHasContent() {
      if (!editQuill) return false;
      return Boolean(editQuill.getText().trim())
        || editQuill.getContents().ops.some((op) => op.insert && op.insert.image);
    }

    function editorHtml() {
      if (!editQuill || !editorHasContent()) return "";
      // Quill 2 đổi dấu cách thành &nbsp; -> trả lại dấu cách thường
      return editQuill.getSemanticHTML().replace(/&nbsp;|\u00a0/g, " ").trim();
    }

    function setEditorHtml(html) {
      if (!editQuill) return;
      editQuill.setContents(editQuill.clipboard.convert({ html: html || "" }), "silent");
      editQuill.history.clear();
    }
    const editThumbFile = document.getElementById("edit-thumb-file");
    const editThumbNote = document.getElementById("edit-thumb-file-note");
    const THUMB_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const MAX_THUMB_SIZE = 5 * 1024 * 1024;
    const THUMB_NOTE = "JPG, PNG, WEBP hoặc GIF, tối đa 5 MB.";
    let editingId = null;
    let editingSubmit = false;
    let categoriesLoaded = null;

    function loadCategories() {
      if (!categoriesLoaded) {
        categoriesLoaded = NEWS.getCategories().then(({ items }) => {
          editCategory.innerHTML = items.map((category) =>
            `<option value="${escapeAttr(String(firstValue(category.id, category.slug)))}" data-slug="${escapeAttr(category.slug || "")}">${escapeHtml(category.name)}</option>`).join("");
          return items;
        });
      }
      return categoriesLoaded;
    }

    // src: ảnh cục bộ (blob:) để xem ngay sau khi chọn tệp; không truyền thì lấy theo URL đang nhập
    function updateThumbPreview(src) {
      const raw = typeof src === "string" ? src : editThumbnail.value.trim();
      const url = raw ? resolveMediaUrl(raw) : "";
      if (url && /^(https?:|blob:|data:image\/)/i.test(url)) {
        editThumbPreview.src = url;
        editThumbPreview.hidden = false;
      } else {
        editThumbPreview.hidden = true;
        editThumbPreview.removeAttribute("src");
      }
    }

    editThumbnail.addEventListener("input", () => {
      setFieldError(editThumbnail, "");
      updateThumbPreview();
    });

    // Chọn ảnh bìa từ máy: tải lên server rồi điền URL vào ô ảnh bìa
    if (editThumbFile) {
      editThumbFile.addEventListener("change", async () => {
        const file = editThumbFile.files && editThumbFile.files[0];
        editThumbFile.value = ""; // cho phép chọn lại cùng một tệp
        if (!file) return;
        if (!THUMB_TYPES.includes(file.type)) {
          setFieldError(editThumbnail, "Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.");
          return;
        }
        if (file.size > MAX_THUMB_SIZE) {
          setFieldError(editThumbnail, `Ảnh nặng ${(file.size / 1024 / 1024).toFixed(1)} MB, vượt quá giới hạn 5 MB.`);
          return;
        }
        setFieldError(editThumbnail, "");
        const localUrl = URL.createObjectURL(file);
        updateThumbPreview(localUrl);
        if (editThumbNote) editThumbNote.textContent = `Đang tải "${file.name}" lên...`;
        editSave.disabled = true;
        try {
          const data = await api.upload("/uploads", file);
          const uploaded = data && (data.url ?? data.location ?? data.file_url ?? data.path ??
            (data.data && data.data.url));
          if (!uploaded) throw new Error("API upload không trả về đường dẫn ảnh.");
          editThumbnail.value = resolveMediaUrl(uploaded);
          updateThumbPreview();
          showToast("Đã tải ảnh bìa lên.", "success");
        } catch (error) {
          updateThumbPreview();
          setFieldError(editThumbnail, `Tải ảnh thất bại: ${error.message}`);
        } finally {
          URL.revokeObjectURL(localUrl);
          editSave.disabled = false;
          if (editThumbNote) editThumbNote.textContent = THUMB_NOTE;
        }
      });
    }
    editThumbPreview.addEventListener("error", () => { editThumbPreview.hidden = true; });
    editTitle.addEventListener("input", () => { if (editTitle.value.trim()) setFieldError(editTitle, ""); });

    function setEditHint(article) {
      if (!editHint) return;
      if (editingSubmit) {
        editHint.textContent = "Bài viết sẽ chuyển sang trạng thái Chờ duyệt để quản trị viên kiểm tra lại.";
      } else if (article.status === "draft") {
        editHint.textContent = "Bản nháp vẫn được giữ nguyên khi lưu. Bấm Gửi duyệt khi bạn đã sẵn sàng gửi bài.";
      } else {
        editHint.textContent = "Sau khi lưu, bài viết sẽ quay về trạng thái Chờ duyệt để quản trị viên kiểm tra lại.";
      }
    }

    async function openEdit(id, options = {}) {
      let article = myArticles.find((item) => String(item.id) === id);
      if (!article) return;
      editingId = id;
      editingSubmit = Boolean(options.submit);
      await loadCategories();

      // Lấy lại nội dung mới nhất (nhất là bản nháp) từ server trước khi mở
      if (articlesMode === "api" && /^\d+$/.test(String(id))) {
        try {
          const data = await api.get(`/users/me/articles/${encodeURIComponent(id)}`);
          const raw = data && (data.item || data.article || data.data || data);
          const fresh = raw && typeof raw === "object" ? toMyArticle(raw) : null;
          if (fresh) {
            article = fresh;
            const index = myArticles.findIndex((item) => String(item.id) === id);
            if (index >= 0) myArticles[index] = fresh;
          }
        } catch (error) {
          if (!isUnavailable(error)) {
            showToast(`Không tải lại được bài viết: ${error.message}`, "error");
          }
        }
      }

      [editTitle, editThumbnail, editContent].forEach((input) => setFieldError(input, ""));
      editTitle.value = article.title;
      editSummary.value = article.summary || "";
      editThumbnail.value = article.thumbnail || "";
      if (editThumbFile) editThumbFile.value = "";
      if (editThumbNote) editThumbNote.textContent = THUMB_NOTE;
      setEditorHtml(article.rawContent || "");
      const categoryOptions = [...editCategory.options];
      const match = categoryOptions.find((option) => option.value === String(article.categoryId))
        || categoryOptions.find((option) => option.dataset.slug === article.category.slug);
      if (match) editCategory.value = match.value;
      updateThumbPreview();
      editSave.textContent = editingSubmit ? "Gửi duyệt" : "Lưu thay đổi";
      setEditHint(article);
      if (editModal) editModal.open(editTitle);
    }

    editForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const title = editTitle.value.trim();
      const content = editorHtml();
      const thumbnail = editThumbnail.value.trim();
      let valid = true;
      if (!title) { setFieldError(editTitle, "Tiêu đề không được để trống."); valid = false; }
      if (!content) { setFieldError(editContent, "Nội dung không được để trống."); valid = false; }
      if (thumbnail && !/^https?:\/\/\S+$/i.test(thumbnail)) { setFieldError(editThumbnail, "URL ảnh bìa phải bắt đầu bằng http:// hoặc https://"); valid = false; }
      if (!valid) {
        const firstInvalid = editForm.querySelector(".is-invalid");
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const selected = editCategory.selectedOptions[0];
      const categoryValue = selected ? selected.value : "";
      const body = {
        title,
        summary: editSummary.value.trim(),
        content,
        thumbnail_url: thumbnail || null,
        category_id: /^\d+$/.test(categoryValue) ? Number(categoryValue) : categoryValue,
      };
      const index = myArticles.findIndex((item) => String(item.id) === editingId);
      const previous = myArticles[index];
      // Gửi duyệt -> luôn chuyển chờ duyệt; sửa bản nháp thì giữ nguyên nháp
      body.status = previous && previous.status === "draft" && !editingSubmit ? "draft" : "pending";
      const categorySlug = selected ? selected.dataset.slug : previous.category.slug;
      const categoryName = selected ? selected.textContent : previous.category.name;

      setLoading(editSave, true, "Đang lưu...");
      try {
        let updated = null;
        if (articlesMode === "api") {
          const data = await api.put(`/articles/${encodeURIComponent(editingId)}`, body);
          const raw = data && (data.item || data.article || data.data || data);
          if (raw && typeof raw === "object" && raw.title) updated = toMyArticle(raw);
        } else {
          const stored = readLocalArticles();
          const target = stored.find((item) => String(item.id) === editingId);
          if (target) {
            Object.assign(target, body, {
              category: categoryName,
              category_slug: categorySlug,
              status: editingSubmit || target.status === "rejected" ? "pending" : target.status,
            });
            writeLocalArticles(stored);
            updated = toMyArticle(target);
          }
        }
        if (!updated) {
          // Backend không trả bài viết -> tự gộp dữ liệu vừa sửa
          updated = {
            ...previous,
            title,
            summary: body.summary,
            rawContent: content,
            contentHtml: content,
            thumbnail: thumbnail,
            status: editingSubmit ? "pending" : previous.status,
            categoryId: body.category_id,
            category: { ...previous.category, id: body.category_id, slug: categorySlug, name: categoryName },
          };
        }
        myArticles[index] = updated;

        const row = articlesBody.querySelector(`tr[data-article-id="${CSS.escape(editingId)}"]`);
        if (row) {
          const template = document.createElement("tbody");
          template.innerHTML = rowHtml(updated);
          const newRow = template.firstElementChild;
          row.replaceWith(newRow);
          bindThumbFallback(newRow);
          newRow.classList.add("row-updated");
          setTimeout(() => newRow.classList.remove("row-updated"), 1600);
        } else {
          renderArticles();
        }
        const submitted = editingSubmit;
        editingSubmit = false;
        if (editModal) editModal.close();
        showToast(submitted ? "Đã gửi bài viết để duyệt." : "Đã cập nhật bài viết.", "success");
      } catch (error) {
        if (error.status === 422) showToast(`Dữ liệu chưa hợp lệ: ${error.message}`, "error");
        else showToast(`Lưu bài viết thất bại: ${error.message}`, "error");
        handleSessionExpired(error);
      } finally {
        setLoading(editSave, false);
      }
    });

    articlesBody.addEventListener("click", (event) => {
      const editButton = event.target.closest("[data-edit-article]");
      if (editButton) {
        openEdit(editButton.dataset.editArticle);
        return;
      }
      const submitButton = event.target.closest("[data-submit-article]");
      if (submitButton) {
        openEdit(submitButton.dataset.submitArticle, { submit: true });
        return;
      }
      const deleteButton = event.target.closest("[data-delete-article]");
      if (deleteButton) deleteArticle(deleteButton.dataset.deleteArticle, deleteButton);
    });

    return { load: loadMyArticles };
  }

  // ==========================================================
  // 4. Tin đã lưu (pages/profile-saved.html)
  // ==========================================================
  function initSaved() {
    const grid = document.getElementById("saved-grid");
    if (!grid) return null;

    function render() {
      const items = SAVED.list();
      setText("saved-count", items.length);
      const empty = document.getElementById("saved-empty");
      if (empty) empty.hidden = items.length > 0;
      grid.hidden = items.length === 0;
      grid.innerHTML = items.map((item) => {
        const href = `article.html?slug=${encodeURIComponent(item.slug || "")}`;
        const thumb = item.thumbnail
          ? `<img src="${escapeAttr(resolveMediaUrl(item.thumbnail))}" alt="" loading="lazy">`
          : '<span class="saved-thumb-empty" aria-hidden="true"></span>';
        const meta = [item.category && item.category.name, item.dateText].filter(Boolean).join(" · ");
        return `
          <article class="saved-card">
            <a class="saved-thumb" href="${href}" tabindex="-1" aria-hidden="true">${thumb}</a>
            <div class="saved-body">
              ${meta ? `<p class="news-meta">${escapeHtml(meta)}</p>` : ""}
              <h3><a href="${href}">${escapeHtml(item.title)}</a></h3>
              ${item.summary ? `<p class="news-excerpt">${escapeHtml(item.summary)}</p>` : ""}
              <div class="saved-actions">
                <a class="story-link" href="${href}">Đọc bài <span aria-hidden="true">→</span></a>
                <button class="btn btn-small" type="button" data-remove-saved="${escapeAttr(item.key)}">Bỏ lưu</button>
              </div>
            </div>
          </article>`;
      }).join("");
    }

    grid.addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove-saved]");
      if (!button) return;
      SAVED.remove(button.dataset.removeSaved);
      render();
      showToast("Đã bỏ lưu bài viết.", "info");
    });

    return { load: render };
  }

  // ==========================================================
  // 5. Tổng quan (pages/profile.html)
  // ==========================================================
  function initOverview() {
    const totalEl = document.getElementById("overview-total");
    if (!totalEl) return null;

    async function loadOverview() {
      try {
        const data = await api.get("/users/me/articles", { limit: 100 });
        const items = unwrapItems(data) || [];
        const counts = { total: items.length, pending: 0, published: 0, rejected: 0 };
        items.forEach((item) => { counts[normalizeStatus(item.status)] += 1; });
        setText("overview-total", counts.total);
        setText("overview-pending", counts.pending);
        setText("overview-published", counts.published);
        setText("overview-rejected", counts.rejected);
      } catch (error) {
        if (!isUnavailable(error)) showToast(`Không tải được thống kê bài viết: ${error.message}`, "error");
        ["overview-total", "overview-pending", "overview-published", "overview-rejected"].forEach((id) => setText(id, "—"));
      }
    }

    return { load: loadOverview };
  }

  // ==========================================================
  // Khởi chạy: chỉ chạy khối có mặt trên trang đang mở
  // ==========================================================
  renderUser(normalizeUser(null)); // hiện ngay dữ liệu từ token/localStorage, sau đó thay bằng API
  currentUser = normalizeUser(null);

  const infoSection = initProfileInfo();
  initPassword();
  const articlesSection = initArticles();
  const SavedSection = initSaved();
  const overviewSection = initOverview();

  if (SavedSection) SavedSection.load();

  const profileLoaded = loadProfile();
  profileLoaded.then(() => {
    if (infoSection) infoSection.render();
    if (articlesSection) articlesSection.load();
    if (overviewSection) overviewSection.load();
  });
}
