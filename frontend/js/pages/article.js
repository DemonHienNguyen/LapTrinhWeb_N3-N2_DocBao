// Trang Chi tiết bài viết: pages/article.html?slug=<slug>  (hoặc ?id=<id>)
// Gọi GET /api/articles/:slug qua NEWS (news-service.js); nếu API chưa có thì dùng dữ liệu mẫu.

const params = new URLSearchParams(window.location.search);
const articleSlug = (params.get("slug") || "").trim();
const articleId = (params.get("id") || "").trim();
const pageMain = document.querySelector(".article-page");

NEWS.consumeFlash();

function showNotFound() {
  document.getElementById("article-masthead").hidden = true;
  document.getElementById("article-cover-wrap").hidden = true;
  document.getElementById("article-content").hidden = true;
  document.getElementById("related-section").hidden = true;
  document.getElementById("comments-section").hidden = true;
  document.getElementById("article-not-found").hidden = false;
  document.title = `Không tìm thấy bài viết | ${CONFIG.APP_NAME}`;
  pageMain.setAttribute("aria-busy", "false");
}

function renderBreadcrumb(article) {
  const items = ['<li><a href="../index.html">Trang chủ</a></li>'];
  if (article.category.slug) {
    items.push(`<li><a href="${NEWS.categoryUrl(article.category.slug)}">${escapeHtml(article.category.name)}</a></li>`);
  }
  items.push(`<li aria-current="page">${escapeHtml(article.title)}</li>`);
  document.getElementById("article-breadcrumb").innerHTML = items.join("");
}

function renderHeader(article) {
  document.title = `${article.title} | ${CONFIG.APP_NAME}`;
  const description = document.querySelector('meta[name="description"]');
  if (description && article.summary) description.setAttribute("content", article.summary);

  const categoryLink = document.getElementById("article-category");
  categoryLink.textContent = article.category.name;
  categoryLink.href = article.category.slug ? NEWS.categoryUrl(article.category.slug) : NEWS.listUrl();

  document.getElementById("article-title").textContent = article.title;
  const initial = (article.author || "?").trim().charAt(0).toUpperCase();
  document.getElementById("article-byline").innerHTML = `
    <span class="byline-author">
      <span class="byline-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
      <span>${escapeHtml(article.author)}</span>
    </span>
    <span class="byline-item"><span class="sr-only">Ngày đăng: </span><time datetime="${escapeHtml(article.createdAt)}">${escapeHtml(article.dateText)}</time></span>
    <span class="byline-item">${NEWS.formatViews(article.views)} lượt xem</span>
    <span class="byline-item">${escapeHtml(article.readTime)}</span>`;
}

function renderCover(article) {
  const coverWrap = document.getElementById("article-cover-wrap");
  const cover = document.getElementById("article-cover");
  if (!article.thumbnail) {
    coverWrap.hidden = true;
    document.getElementById("article-masthead").classList.add("no-cover");
    return;
  }
  cover.src = article.thumbnail;
  cover.alt = article.title;
  cover.addEventListener("error", () => {
    // Ảnh bìa lỗi -> ẩn khung ảnh, thu gọn phần đầu bài cho cân đối
    coverWrap.hidden = true;
    document.getElementById("article-masthead").classList.add("no-cover");
  }, { once: true });
  const coverImage = article.images.find((image) => image.url === article.thumbnail);
  document.getElementById("article-cover-caption").textContent = (coverImage && coverImage.caption) || "Ảnh minh hoạ";
}

function renderBody(article) {
  document.getElementById("article-excerpt").textContent = article.summary;
  document.getElementById("article-excerpt").hidden = !article.summary;
  const bodyHtml = NEWS.sanitizeHtml(article.contentHtml);
  document.getElementById("article-body").innerHTML = bodyHtml || '<p class="muted">Bài viết chưa có nội dung.</p>';
  document.querySelectorAll("#article-body img").forEach((image) => {
    image.addEventListener("error", () => image.classList.add("is-broken"), { once: true });
  });

  // Ảnh minh họa (article_images) – bỏ ảnh trùng với ảnh bìa
  const gallery = document.getElementById("article-gallery");
  const images = article.images.filter((image) => image.url !== article.thumbnail);
  gallery.hidden = images.length === 0;
  gallery.innerHTML = images.map((image) => `
    <figure class="article-figure">
      <img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.caption || article.title)}" loading="lazy" onerror="this.closest('figure').hidden = true">
      ${image.caption ? `<figcaption>${escapeHtml(image.caption)}</figcaption>` : ""}
    </figure>`).join("");
}

function renderTags(article) {
  const section = document.getElementById("article-tags");
  section.hidden = article.tags.length === 0;
  document.getElementById("article-tag-list").innerHTML = article.tags.map((tag) => `
    <a class="tag-pill" href="${NEWS.tagUrl(tag.slug)}">#${escapeHtml(tag.name)}</a>`).join("");
}

async function renderRelated(article) {
  const section = document.getElementById("related-section");
  try {
    const related = await NEWS.getRelated(article, 3);
    if (related.length === 0) return;
    document.getElementById("related-grid").innerHTML = related.map((item) => NEWS.cardHtml(item)).join("");
    document.getElementById("related-more").href = article.category.slug
      ? NEWS.categoryUrl(article.category.slug)
      : NEWS.listUrl();
    section.hidden = false;
  } catch {
    section.hidden = true;
  }
}

document.getElementById("copy-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    showToast("Đã sao chép liên kết bài viết.", "success");
  } catch {
    showToast("Không sao chép được, hãy copy địa chỉ trên thanh trình duyệt.", "warning");
  }
});

// Nút "Lưu bài viết": thêm/bỏ bài khỏi danh sách Tin đã lưu (lưu trên trình duyệt)
function initSaveButton(article) {
  const button = document.getElementById("save-article");
  if (!button) return;

  const sync = () => {
    const saved = SAVED.has(article);
    button.textContent = saved ? "Đã lưu bài viết" : "Lưu bài viết";
    button.classList.toggle("is-saved", saved);
    button.setAttribute("aria-pressed", saved ? "true" : "false");
  };

  sync();
  button.addEventListener("click", () => {
    const saved = SAVED.toggle(article);
    sync();
    showToast(
      saved ? "Đã lưu bài viết. Xem lại ở Trang cá nhân → Tin đã lưu." : "Đã bỏ lưu bài viết.",
      saved ? "success" : "info",
    );
  });
}

async function initArticle() {
  if (!articleSlug && !articleId) {
    showNotFound();
    return;
  }
  const { article, source } = await NEWS.getArticle({ slug: articleSlug, id: articleId });
  if (!article) {
    showNotFound();
    return;
  }

  renderBreadcrumb(article);
  renderHeader(article);
  renderCover(article);
  renderBody(article);
  renderTags(article);
  document.getElementById("article-source-note").hidden = source !== "mock";
  pageMain.setAttribute("aria-busy", "false");
  initSaveButton(article);
  COMMENTS.init(article);
  renderRelated(article);
}


// ==========================================================
// FE2-01: Khu vực bình luận
//   GET    /api/articles/:id/comments   (thử thêm slug nếu backend dùng slug)
//   POST   /api/articles/:id/comments   { content }
//   DELETE /api/comments/:id
// Backend chưa chạy / chưa có route -> lưu bình luận demo trong localStorage theo bài viết.
// ==========================================================
const COMMENTS = (() => {
  const MAX_LENGTH = 1000;
  const STORAGE_PREFIX = "docbao_comments_";

  const section = document.getElementById("comments-section");
  const list = document.getElementById("comment-list");
  const countEl = document.getElementById("comments-count");
  const sourceEl = document.getElementById("comments-source");
  const form = document.getElementById("comment-form");
  const textarea = document.getElementById("comment-content");
  const counter = document.getElementById("comment-counter");
  const errorEl = document.getElementById("comment-error");
  const submitButton = document.getElementById("comment-submit");
  const modal = document.getElementById("login-required-modal");

  let article = null;
  let comments = [];
  let mode = "api"; // "api" | "local"
  let apiKey = null; // id hoặc slug mà backend chấp nhận
  let lastFocused = null;

  // ---------- Phiên đăng nhập ----------
  function isLoggedIn() {
    return AUTH.getSession().status === "authenticated";
  }

  function currentUser() {
    const session = AUTH.getSession();
    if (session.status !== "authenticated") return null;
    const payload = session.payload || {};
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(CONFIG.AUTH_USER_KEY) || "{}") || {}; } catch { stored = {}; }
    return {
      id: String(payload.sub ?? payload.id ?? stored.id ?? ""),
      name: stored.full_name || stored.name || payload.full_name || payload.name || payload.username || payload.email || "Bạn",
      avatar_url: stored.avatar_url || payload.avatar_url || "",
    };
  }

  // ---------- Chuẩn hoá dữ liệu ----------
  function decodeHtmlEntities(value) {
    if (typeof value !== "string" || !value.includes("&")) return String(value ?? "");
    const textareaEl = document.createElement("textarea");
    textareaEl.innerHTML = value;
    return textareaEl.value;
  }

  function normalizeComment(raw) {
    if (!raw) return null;
    const user = raw.user && typeof raw.user === "object" ? raw.user : {};
    const rawContent = String(raw.content ?? "");
    return {
      id: raw.id ?? raw.comment_id,
      userId: String(raw.user_id ?? user.id ?? ""),
      name: user.full_name || user.username || user.name || raw.full_name || raw.username || raw.user_name || raw.author_name || "Người dùng",
      avatar: user.avatar_url || raw.avatar_url || "",
      // Backend đã html.escape() nội dung khi lưu; giải mã một lớp ở chế độ API để tránh escape lặp khi render bằng escapeHtml().
      content: mode === "api" ? decodeHtmlEntities(rawContent) : rawContent,
      createdAt: raw.created_at || raw.createdAt || new Date().toISOString(),
    };
  }

  function unwrap(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === "object") {
      const items = data.items || data.data || data.results || data.comments;
      if (Array.isArray(items)) return items;
    }
    return [];
  }

  const time = (comment) => new Date(comment.createdAt).getTime() || 0;
  const sortNewest = (items) => [...items].sort((a, b) => time(b) - time(a));

  // ---------- Thời gian tiếng Việt ----------
  function formatCommentTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || "");
    const diff = (Date.now() - date.getTime()) / 1000;
    if (diff < 60) return "Vừa xong";
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} ngày trước`;
    return formatDateTime(date);
  }

  function fullTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("vi-VN", {
      weekday: "long", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric",
    });
  }

  // ---------- localStorage (demo tĩnh) ----------
  function storageKey() {
    return `${STORAGE_PREFIX}${article.id ?? article.slug}`;
  }

  function sampleComments() {
    const now = Date.now();
    return [
      { id: `demo-${now}-1`, user_id: "demo-user-1", user: { full_name: "Trần Minh Anh" },
        content: "Bài viết rất hữu ích, cảm ơn tòa soạn đã tổng hợp thông tin đầy đủ!", created_at: new Date(now - 3 * 3600 * 1000).toISOString() },
      { id: `demo-${now}-2`, user_id: "demo-user-2", user: { full_name: "Lê Hoàng Nam" },
        content: "Mong có thêm bài phân tích chi tiết hơn về chủ đề này.\nTheo dõi chuyên mục mỗi ngày.", created_at: new Date(now - 26 * 3600 * 1000).toISOString() },
    ];
  }

  function readLocal() {
    try {
      const raw = localStorage.getItem(storageKey());
      if (raw === null) {
        const seeded = sampleComments();
        localStorage.setItem(storageKey(), JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return sampleComments();
    }
  }

  function writeLocal(rawItems) {
    try { localStorage.setItem(storageKey(), JSON.stringify(rawItems)); } catch { /* trình duyệt chặn localStorage */ }
  }

  // Lỗi "chưa có backend/route" -> chuyển sang chế độ demo
  const isUnavailable = (error) => !error || [0, 404, 405, 501].includes(error.status);

  // ---------- Render ----------
  // escapeHtml không escape dấu nháy -> dùng thêm hàm này cho giá trị nằm trong thuộc tính HTML
  const escapeAttr = (value) => escapeHtml(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const SAFE_IMAGE_URL = /^(https?:|data:image\/|blob:|\/|\.{0,2}\/)/i;

  function avatarHtml(comment) {
    const initial = escapeHtml((comment.name || "?").trim().charAt(0).toUpperCase() || "?");
    if (comment.avatar && SAFE_IMAGE_URL.test(comment.avatar)) {
      return `<span class="comment-avatar" data-initial="${escapeAttr(initial)}"><img src="${escapeAttr(comment.avatar)}" alt="" loading="lazy"></span>`;
    }
    return `<span class="comment-avatar" aria-hidden="true">${initial}</span>`;
  }

  function render() {
    const me = currentUser();
    countEl.textContent = comments.length;
    sourceEl.hidden = mode !== "local";
    list.setAttribute("aria-busy", "false");

    if (comments.length === 0) {
      list.innerHTML = '<li class="comment-empty muted">Chưa có bình luận nào. Hãy là người đầu tiên chia sẻ ý kiến!</li>';
      return;
    }

    list.innerHTML = comments.map((comment) => {
      const isMine = me && me.id && comment.userId === me.id;
      return `
        <li class="comment-item${isMine ? " is-mine" : ""}" data-id="${escapeAttr(String(comment.id))}">
          ${avatarHtml(comment)}
          <div class="comment-body">
            <div class="comment-meta">
              <strong class="comment-author">${escapeHtml(comment.name)}</strong>
              ${isMine ? '<span class="comment-you">Bạn</span>' : ""}
              <time class="comment-time" datetime="${escapeAttr(comment.createdAt)}" title="${escapeAttr(fullTime(comment.createdAt))}">${escapeHtml(formatCommentTime(comment.createdAt))}</time>
            </div>
            <p class="comment-text">${escapeHtml(comment.content)}</p>
            ${isMine ? `<button class="btn btn-small btn-danger comment-delete" type="button" data-delete-comment="${escapeAttr(String(comment.id))}">Xóa</button>` : ""}
          </div>
        </li>`;
    }).join("");

    // Ảnh đại diện lỗi -> hiện chữ cái đầu tên
    list.querySelectorAll(".comment-avatar img").forEach((image) => {
      image.addEventListener("error", () => {
        const holder = image.parentElement;
        holder.textContent = holder.dataset.initial || "?";
      }, { once: true });
    });
  }

  // ---------- Tải bình luận ----------
  async function load() {
    const keys = [...new Set([article.id, article.slug].filter((key) => key !== undefined && key !== null && key !== "").map(String))];
    for (const key of keys) {
      try {
        const data = await api.get(`/articles/${encodeURIComponent(key)}/comments`);
        apiKey = key;
        mode = "api";
        comments = sortNewest(unwrap(data).map(normalizeComment).filter(Boolean));
        render();
        return;
      } catch (error) {
        if (!isUnavailable(error)) {
          showToast(`Không tải được bình luận: ${error.message}`, "error");
          break;
        }
        if (error.status === 0) break; // backend không chạy -> khỏi thử tiếp
      }
    }
    mode = "local";
    comments = sortNewest(readLocal().map(normalizeComment).filter(Boolean));
    render();
  }

  // ---------- Modal yêu cầu đăng nhập ----------
  function openLoginModal() {
    if (!modal.hidden) return;
    lastFocused = document.activeElement;
    const redirect = encodeURIComponent(window.location.pathname + window.location.search);
    document.getElementById("login-modal-login").href = `login.html?redirect=${redirect}`;
    document.getElementById("login-modal-register").href = "register.html";
    modal.hidden = false;
    document.body.classList.add("modal-open");
    document.getElementById("login-modal-login").focus();
  }

  function closeLoginModal() {
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    // Không trả focus về ô nhập (sẽ mở lại modal) -> trả về nút Gửi hoặc tiêu đề khu bình luận
    const target = lastFocused === textarea ? document.getElementById("comments-title") : lastFocused;
    if (target && typeof target.focus === "function") target.focus();
  }

  modal.addEventListener("click", (event) => {
    if (event.target === modal || event.target.closest("[data-close-modal]")) closeLoginModal();
  });
  document.addEventListener("keydown", (event) => {
    if (modal.hidden) return;
    if (event.key === "Escape") {
      closeLoginModal();
      return;
    }
    if (event.key === "Tab") {
      // Giữ focus trong hộp thoại
      const focusables = [...modal.querySelectorAll("a[href], button:not([disabled])")];
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });

  // ---------- Form gửi bình luận ----------
  function updateCounter() {
    const length = textarea.value.length;
    counter.textContent = `${length}/${MAX_LENGTH}`;
    counter.classList.toggle("is-near-limit", length > MAX_LENGTH * 0.9);
    if (textarea.value.trim()) errorEl.textContent = "";
    if (isLoggedIn()) submitButton.disabled = !textarea.value.trim();
  }

  function setupFormState() {
    const loggedIn = isLoggedIn();
    textarea.readOnly = !loggedIn;
    textarea.placeholder = loggedIn
      ? "Chia sẻ ý kiến của bạn về bài viết..."
      : "Đăng nhập để tham gia bình luận...";
    form.classList.toggle("is-guest", !loggedIn);
    submitButton.disabled = loggedIn && !textarea.value.trim();
  }

  function guardGuest(event) {
    if (isLoggedIn()) return false;
    if (event) event.preventDefault();
    textarea.blur();
    openLoginModal();
    return true;
  }

  textarea.addEventListener("focus", guardGuest);
  textarea.addEventListener("mousedown", (event) => { if (!isLoggedIn()) guardGuest(event); });
  textarea.addEventListener("input", updateCounter);
  textarea.addEventListener("keydown", (event) => {
    // Ctrl/Cmd + Enter để gửi nhanh
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) form.requestSubmit();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (guardGuest()) return;
    setupFormState(); // phiên có thể vừa hết hạn

    const content = textarea.value.trim();
    if (!content) {
      errorEl.textContent = "Vui lòng nhập nội dung bình luận.";
      textarea.focus();
      return;
    }
    if (content.length > MAX_LENGTH) {
      errorEl.textContent = `Bình luận tối đa ${MAX_LENGTH} ký tự.`;
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Đang gửi...";
    try {
      if (mode === "api") {
        const data = await api.post(`/articles/${encodeURIComponent(apiKey)}/comments`, { content });
        const raw = data && (data.item || data.comment || data.data || data);
        const me = currentUser();
        const created = normalizeComment(raw && raw.content !== undefined ? raw : null)
          || normalizeComment({ id: Date.now(), user_id: me.id, user: { full_name: me.name }, content });
        // Backend có thể không kèm thông tin user -> bổ sung từ phiên hiện tại
        if (!created.userId && me) created.userId = me.id;
        if (created.name === "Người dùng" && me) created.name = me.name;
        if (!created.avatar && me) created.avatar = me.avatar_url;
        comments = sortNewest([created, ...comments]);
      } else {
        const me = currentUser();
        const raw = {
          id: `local-${Date.now()}`,
          user_id: me.id,
          user: { id: me.id, full_name: me.name, avatar_url: me.avatar_url },
          content,
          created_at: new Date().toISOString(),
        };
        const stored = readLocal();
        stored.push(raw);
        writeLocal(stored);
        comments = sortNewest([normalizeComment(raw), ...comments]);
      }
      textarea.value = "";
      updateCounter();
      render();
      showToast("Đã gửi bình luận.", "success");
    } catch (error) {
      if (error.status === 401) {
        setupFormState();
        showToast(error.message, "error");
        openLoginModal();
      } else {
        showToast(`Gửi bình luận thất bại: ${error.message}`, "error");
      }
    } finally {
      submitButton.textContent = "Gửi bình luận";
      submitButton.disabled = isLoggedIn() && !textarea.value.trim();
    }
  });

  // Hộp xác nhận trong trang (không dùng confirm mặc định của trình duyệt)
  function askConfirm({ title, message, confirmText = "Đồng ý", danger = false }) {
    const dialog = document.getElementById("comment-confirm");
    if (!dialog || typeof dialog.showModal !== "function") {
      return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }
    const okButton = document.getElementById("comment-confirm-ok");
    document.getElementById("comment-confirm-title").textContent = title;
    document.getElementById("comment-confirm-text").textContent = message;
    okButton.textContent = confirmText;
    okButton.classList.toggle("btn-danger-solid", danger);
    okButton.classList.toggle("btn-primary", !danger);
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    });
  }

  // ---------- Xóa bình luận của chính mình ----------
  list.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-delete-comment]");
    if (!button) return;
    const id = button.dataset.deleteComment;
    const comment = comments.find((item) => String(item.id) === id);
    const me = currentUser();
    if (!comment || !me || comment.userId !== me.id) {
      showToast("Bạn chỉ có thể xóa bình luận của chính mình.", "warning");
      return;
    }
    const confirmed = await askConfirm({
      title: "Xóa bình luận?",
      message: "Bình luận của bạn sẽ bị xóa và không thể khôi phục.",
      confirmText: "Xóa bình luận",
      danger: true,
    });
    if (!confirmed) return;

    button.disabled = true;
    button.textContent = "Đang xóa...";
    try {
      if (mode === "api") {
        await api.delete(`/comments/${encodeURIComponent(id)}`);
      } else {
        writeLocal(readLocal().filter((item) => String(item.id) !== id));
      }
      comments = comments.filter((item) => String(item.id) !== id);
      render();
      showToast("Đã xóa bình luận.", "success");
    } catch (error) {
      if (mode === "api" && isUnavailable(error) && error.status !== 0) {
        // Route xóa chưa có: gỡ trên giao diện để demo
        comments = comments.filter((item) => String(item.id) !== id);
        render();
        showToast("Backend chưa có API xóa bình luận – đã gỡ trên giao diện.", "warning");
        return;
      }
      button.disabled = false;
      button.textContent = "Xóa";
      showToast(`Xóa bình luận thất bại: ${error.message}`, "error");
    }
  });

  // Đăng nhập / đăng xuất ở tab khác -> cập nhật trạng thái form và nút xóa
  window.addEventListener("storage", (event) => {
    if (!article || (event.key !== CONFIG.AUTH_TOKEN_KEY && event.key !== CONFIG.AUTH_USER_KEY)) return;
    setupFormState();
    render();
  });

  return {
    init(currentArticle) {
      article = currentArticle;
      section.hidden = false;
      setupFormState();
      updateCounter();
      load();
    },
  };
})();

initArticle();
