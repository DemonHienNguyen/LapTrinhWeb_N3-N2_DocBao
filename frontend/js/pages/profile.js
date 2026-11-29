// Trang Hồ sơ cá nhân (FE2-02) – chỉ cho member/admin.
//   1. Cập nhật thông tin:   GET /api/users/me, PUT (hoặc PATCH) /api/users/me
//   2. Ảnh đại diện:         POST (hoặc PUT) /api/users/me/avatar  (FormData)
//   3. Đổi mật khẩu:         PUT /api/users/me/password (hoặc POST /api/auth/change-password)
//   4. Bài viết của tôi:     GET /api/users/me/articles | /api/articles/me | /api/articles?author_id=
//                            PUT /api/articles/:id, DELETE /api/articles/:id
// Backend chưa chạy / chưa có route -> dùng dữ liệu từ token + localStorage để demo tĩnh vẫn chạy được.

const profileDashboard = document.getElementById("profile-dashboard");

if (AUTH.requireAnyRole(["member", "admin"])) {
  const { payload } = AUTH.getSession();
  const isAdmin = AUTH.hasAnyRole(["admin"], payload);
  const roleLabel = isAdmin ? "Quản trị viên" : "Thành viên";
  const userId = String(payload.sub ?? payload.id ?? "");

  profileDashboard.hidden = false;
  document.getElementById("profile-role").textContent = roleLabel;
  document.getElementById("profile-admin-link").hidden = !isAdmin;
  document.querySelector("[data-logout]").addEventListener("click", AUTH.logout);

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

  // ==========================================================
  // 1. Thông tin cá nhân
  // ==========================================================
  const demoNote = document.getElementById("profile-demo-note");
  const profileForm = document.getElementById("profile-form");
  const fullNameInput = document.getElementById("profile-full-name");
  const profileSave = document.getElementById("profile-save");
  let profileMode = "api";
  let currentUser = null;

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

  function renderUser(user) {
    const name = displayNameOf(user);
    document.getElementById("profile-name").textContent = name;
    document.getElementById("profile-name-detail").textContent = name;
    document.getElementById("profile-email").textContent = user.email || "Chưa có trong token";
    document.getElementById("profile-subject").textContent = user.id || "Chưa có trong token";
    document.getElementById("profile-joined").textContent = user.created_at ? NEWS.formatDate(user.created_at) : "—";
    document.getElementById("profile-email-input").value = user.email || "";
    document.getElementById("profile-role-input").value = user.role === "admin" ? "Quản trị viên" : roleLabel;
    fullNameInput.value = user.full_name || "";
    fullNameInput.defaultValue = user.full_name || "";
    renderAvatar(user.avatar_url, name);
  }

  function showDemoNote() {
    demoNote.hidden = false;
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
  }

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

  // ==========================================================
  // 2. Ảnh đại diện: preview + upload
  // ==========================================================
  const avatarFrame = document.getElementById("avatar-frame");
  const avatarPreview = document.getElementById("avatar-preview");
  const avatarInitial = document.getElementById("avatar-initial");
  const avatarInput = document.getElementById("avatar-input");
  const avatarSave = document.getElementById("avatar-save");
  const avatarCancel = document.getElementById("avatar-cancel");
  const avatarHint = document.getElementById("avatar-hint");
  const AVATAR_HINT = avatarHint.textContent;
  let selectedFile = null;
  let previewUrl = null;

  function renderAvatar(url, name) {
    avatarInitial.textContent = (name || "?").trim().charAt(0).toUpperCase() || "?";
    const resolved = resolveMediaUrl(url);
    if (resolved) {
      avatarPreview.src = resolved;
      avatarPreview.hidden = false;
      avatarInitial.hidden = true;
    } else {
      avatarPreview.removeAttribute("src");
      avatarPreview.hidden = true;
      avatarInitial.hidden = false;
    }
  }

  avatarPreview.addEventListener("error", () => {
    // Ảnh hỏng -> quay về chữ cái đầu tên
    avatarPreview.hidden = true;
    avatarInitial.hidden = false;
  });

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
    avatarInitial.hidden = true;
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

  // ==========================================================
  // 3. Đổi mật khẩu
  // ==========================================================
  const passwordForm = document.getElementById("password-form");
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

  // ==========================================================
  // 4. Bài viết của tôi
  // ==========================================================
  const articlesBody = document.getElementById("my-articles-body");
  const articlesCount = document.getElementById("my-articles-count");
  const articlesSource = document.getElementById("my-articles-source");
  const STATUS = {
    pending: { label: "Chờ duyệt", className: "status-pending" },
    published: { label: "Đã duyệt", className: "status-published" },
    rejected: { label: "Từ chối", className: "status-rejected" },
  };
  let articlesMode = "api";
  let myArticles = [];

  function normalizeStatus(value) {
    const status = String(value || "pending").toLowerCase();
    if (["published", "approved", "active"].includes(status)) return "published";
    if (["rejected", "denied", "declined"].includes(status)) return "rejected";
    return "pending";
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

  function unwrapItems(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === "object") {
      const items = data.items || data.data || data.results || data.articles;
      if (Array.isArray(items)) return items;
    }
    return null;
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

  function statusBadge(status) {
    const info = STATUS[status] || STATUS.pending;
    return `<span class="status-badge ${info.className}">${info.label}</span>`;
  }

  function rowHtml(article) {
    const thumb = article.thumbnail && /^(https?:|data:image\/|\/|\.{0,2}\/)/i.test(article.thumbnail)
      ? `<img class="my-article-thumb" src="${escapeAttr(article.thumbnail)}" alt="" loading="lazy">`
      : '<span class="my-article-thumb is-empty" aria-hidden="true"></span>';
    return `
      <tr data-article-id="${escapeAttr(String(article.id))}">
        <td class="my-article-title" data-label="Tiêu đề">
          ${thumb}
          <a href="article.html?slug=${encodeURIComponent(article.slug)}">${escapeHtml(article.title)}</a>
        </td>
        <td data-label="Chuyên mục">${escapeHtml(article.category.name || "—")}</td>
        <td data-label="Ngày tạo"><time datetime="${escapeAttr(article.createdAt)}">${escapeHtml(NEWS.formatDate(article.createdAt) || "—")}</time></td>
        <td data-label="Lượt xem">${NEWS.formatViews(article.views)}</td>
        <td data-label="Trạng thái">${statusBadge(article.status)}</td>
        <td class="actions" data-label="Thao tác">
          <button class="btn btn-small" type="button" data-edit-article="${escapeAttr(String(article.id))}">Sửa</button>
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
        () => api.get("/users/me/articles"),
        () => api.get("/articles/me"),
        async () => {
          // Lọc theo author_id; bỏ bài không xác định được tác giả để không lẫn bài người khác
          const result = await api.get("/articles", { author_id: userId, limit: 100, page_size: 100 });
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
    if (!confirm(`Xóa bài viết "${article.title}"?\nThao tác này không thể hoàn tác.`)) return;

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
  const editModal = createModal(editOverlay);
  const editForm = document.getElementById("edit-article-form");
  const editTitle = document.getElementById("edit-title");
  const editCategory = document.getElementById("edit-category");
  const editThumbnail = document.getElementById("edit-thumbnail");
  const editThumbPreview = document.getElementById("edit-thumb-preview");
  const editSummary = document.getElementById("edit-summary");
  const editContent = document.getElementById("edit-content");
  const editSave = document.getElementById("edit-save");
  let editingId = null;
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

  function updateThumbPreview() {
    const url = editThumbnail.value.trim();
    if (url && /^https?:\/\//i.test(url)) {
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
  editThumbPreview.addEventListener("error", () => { editThumbPreview.hidden = true; });
  editTitle.addEventListener("input", () => { if (editTitle.value.trim()) setFieldError(editTitle, ""); });
  editContent.addEventListener("input", () => { if (editContent.value.trim()) setFieldError(editContent, ""); });

  async function openEdit(id) {
    const article = myArticles.find((item) => String(item.id) === id);
    if (!article) return;
    editingId = id;
    await loadCategories();
    [editTitle, editThumbnail, editContent].forEach((input) => setFieldError(input, ""));
    editTitle.value = article.title;
    editSummary.value = article.summary || "";
    editThumbnail.value = article.thumbnail || "";
    editContent.value = article.rawContent || "";
    const options = [...editCategory.options];
    const match = options.find((option) => option.value === String(article.categoryId))
      || options.find((option) => option.dataset.slug === article.category.slug);
    if (match) editCategory.value = match.value;
    updateThumbPreview();
    editModal.open(editTitle);
  }

  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = editTitle.value.trim();
    const content = editContent.value.trim();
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
            status: target.status === "rejected" ? "pending" : target.status, // bài bị từ chối sửa xong -> gửi duyệt lại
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
      editModal.close();
      showToast("Đã cập nhật bài viết.", "success");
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
    const deleteButton = event.target.closest("[data-delete-article]");
    if (deleteButton) deleteArticle(deleteButton.dataset.deleteArticle, deleteButton);
  });

  // ==========================================================
  // Khởi chạy
  // ==========================================================
  renderUser(normalizeUser(null)); // hiện ngay dữ liệu từ token/localStorage, sau đó thay bằng API
  currentUser = normalizeUser(null);
  loadProfile().then(loadMyArticles);
}
