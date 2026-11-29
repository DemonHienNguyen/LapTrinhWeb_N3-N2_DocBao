// Trang Đăng & Chỉnh sửa bài viết (pages/editor.html)
//
//   pages/editor.html          -> đăng bài mới
//   pages/editor.html?id=12    -> sửa bài có id = 12
//
// Các API backend cần có (đổi đường dẫn ở EDITOR_API nếu backend đặt tên khác):
//   GET  /categories            -> [{ id, name }]
//   GET  /articles/{id}         -> { id, title, sapo, content, category_id, thumbnail_url, tags, status, updated_at }
//   POST /articles              -> tạo bài, body = payload bên dưới, trả về bài vừa tạo (có id)
//   PUT  /articles/{id}         -> cập nhật bài, body = payload
//   POST /uploads               -> multipart/form-data, field "file", trả về { url: "..." }
//
// Payload gửi lên: { title, sapo, content (HTML), category_id, thumbnail_url, tags: [string], status }
// status: "draft" (lưu nháp) | "pending" (gửi duyệt). Backend nên tự ép về "pending"
// khi người không phải biên tập viên sửa bài đã xuất bản, đừng chỉ tin vào frontend.

const EDITOR_API = {
  categories: "/categories",
  articles: "/articles",
  article: (id) => `/articles/${encodeURIComponent(id)}`,
  upload: "/uploads",
};

// Admin sửa bài của mọi tác giả ở mọi trạng thái -> dùng API quản trị
// (API /articles/{id} chỉ trả về bài đã xuất bản và luôn ép bài về pending khi lưu)
const ADMIN_ARTICLE_API = {
  article: (id) => `/admin/articles/${encodeURIComponent(id)}`,
};

// Vai trò được vào trang soạn bài
const EDITOR_ROLES = ["admin", "editor", "author", "member"];

const LIMITS = {
  title: 200,
  sapo: 300,
  minSapo: 20,
  minContentWords: 30,
  maxTags: 10,
  maxTagLength: 30,
  maxImageBytes: 5 * 1024 * 1024,
  imageTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
};

const STATUS_LABELS = {
  draft: "Bản nháp",
  pending: "Chờ duyệt",
  published: "Đã xuất bản",
  rejected: "Bị từ chối",
};

const $ = (id) => document.getElementById(id);

const state = {
  articleId: new URLSearchParams(window.location.search).get("id"),
  originalStatus: null, // trạng thái bài khi tải về (chỉ có ở chế độ sửa)
  thumbnailUrl: "",
  thumbnailObjectUrl: "",
  tags: [],
  activeUploads: 0,
  saving: false,
  savedSnapshot: "",
};

let quill;
let isAdmin = false;

function articleEndpoint(id) {
  return isAdmin ? ADMIN_ARTICLE_API.article(id) : EDITOR_API.article(id);
}

// ---------- Khởi động ----------
if (AUTH.requireAnyRole(EDITOR_ROLES)) {
  initEditorPage();
}

async function initEditorPage() {
  isAdmin = AUTH.hasAnyRole(["admin"]);
  $("editor-page").hidden = false;
  $("btn-cancel").href = AUTH.hasAnyRole(["admin"]) ? "admin.html" : "profile.html";

  if (typeof Quill === "undefined") {
    showToast("Không tải được thư viện Quill.js. Kiểm tra kết nối mạng rồi tải lại trang.", "error");
    return;
  }

  initQuill();
  initCounters();
  initThumbnail();
  initTags();
  initForm();

  await loadCategories();

  if (state.articleId) {
    await loadArticle(state.articleId);
  } else {
    applyMode();
  }
  state.savedSnapshot = snapshot();
}

// ---------- Quill.js ----------
function initQuill() {
  quill = new Quill("#content-editor", {
    theme: "snow",
    placeholder: "Viết nội dung bài viết...",
    modules: {
      toolbar: {
        container: [
          [{ header: [2, 3, false] }],
          ["bold", "italic", "underline", "strike"],
          [{ list: "ordered" }, { list: "bullet" }, "blockquote"],
          [{ align: [] }],
          ["link", "image"],
          ["clean"],
        ],
        handlers: { image: pickEditorImage },
      },
      // Kéo thả / dán ảnh: mặc định Quill nhúng base64, ở đây đổi sang upload qua API
      uploader: {
        mimetypes: LIMITS.imageTypes,
        handler: (range, files) => {
          files.forEach((file, offset) => insertEditorImage(file, range.index + offset));
        },
      },
    },
  });

  // Tooltip tiếng Việt cho thanh công cụ
  const titles = {
    "ql-bold": "In đậm (Ctrl+B)", "ql-italic": "In nghiêng (Ctrl+I)", "ql-underline": "Gạch chân (Ctrl+U)",
    "ql-strike": "Gạch ngang", "ql-blockquote": "Trích dẫn", "ql-link": "Chèn liên kết",
    "ql-image": "Chèn ảnh", "ql-clean": "Xóa định dạng",
  };
  document.querySelectorAll(".ql-toolbar button").forEach((button) => {
    const key = [...button.classList].find((name) => titles[name]);
    if (key) button.title = titles[key];
    if (button.classList.contains("ql-list")) {
      button.title = button.value === "ordered" ? "Danh sách số" : "Danh sách chấm";
    }
  });

  quill.on("text-change", () => {
    updateContentCount();
    clearError("content");
  });
}

function pickEditorImage() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = LIMITS.imageTypes.join(",");
  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const range = quill.getSelection(true);
    insertEditorImage(file, range ? range.index : quill.getLength());
  });
  input.click();
}

async function insertEditorImage(file, index) {
  const problem = checkImageFile(file);
  if (problem) {
    showToast(problem, "error");
    return;
  }
  setUploading(true);
  showToast(`Đang tải ảnh "${file.name}" lên...`, "info");
  try {
    const url = await uploadImage(file);
    const safeIndex = Math.min(index, quill.getLength() - 1);
    quill.insertEmbed(safeIndex, "image", url, "user");
    quill.setSelection(safeIndex + 1, 0, "silent");
    showToast("Đã chèn ảnh vào bài viết.", "success");
  } catch (error) {
    showToast(`Tải ảnh thất bại: ${error.message}`, "error");
  } finally {
    setUploading(false);
  }
}

// ---------- Upload ảnh dùng chung (nội dung + thumbnail) ----------
function checkImageFile(file) {
  if (!LIMITS.imageTypes.includes(file.type)) return "Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.";
  if (file.size > LIMITS.maxImageBytes) {
    return `Ảnh "${file.name}" nặng ${(file.size / 1024 / 1024).toFixed(1)} MB, vượt quá giới hạn 5 MB.`;
  }
  return "";
}

async function uploadImage(file) {
  const response = await api.upload(EDITOR_API.upload, file);
  const raw = response && (response.url ?? response.location ?? response.file_url ?? response.path ??
    (response.data && response.data.url));
  if (!raw) throw new Error("API upload không trả về đường dẫn ảnh.");
  return toAbsoluteUrl(raw);
}

// Backend có thể trả về "/uploads/a.jpg" -> ghép với địa chỉ server backend
function toAbsoluteUrl(url) {
  const absolute = new URL(url, new URL(CONFIG.API_BASE_URL).origin + "/");
  if (!["http:", "https:"].includes(absolute.protocol)) throw new Error("Đường dẫn ảnh không hợp lệ.");
  return absolute.href;
}

function setUploading(isUploading) {
  state.activeUploads += isUploading ? 1 : -1;
  const busy = state.activeUploads > 0;
  $("quill-wrap").classList.toggle("is-uploading", busy);
  updateButtons();
}

// ---------- Bộ đếm ký tự ----------
function initCounters() {
  const bind = (field, limit) => {
    const input = $(field);
    const counter = $(`${field}-count`);
    const update = () => {
      counter.textContent = `${input.value.length}/${limit}`;
      counter.classList.toggle("is-near", input.value.length >= limit * 0.9);
    };
    input.addEventListener("input", () => {
      update();
      clearError(field);
    });
    input._updateCount = update;
  };
  bind("title", LIMITS.title);
  bind("sapo", LIMITS.sapo);

  // Enter trong ô tiêu đề không submit form
  $("title").addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
  $("category").addEventListener("change", () => clearError("category"));
}

function updateContentCount() {
  $("content-count").textContent = `${countWords()} từ`;
}

function countWords() {
  return quill.getText().trim().split(/\s+/).filter(Boolean).length;
}

function contentHasImage() {
  return quill.getContents().ops.some((op) => op.insert && op.insert.image);
}

// ---------- Chuyên mục ----------
async function loadCategories() {
  const select = $("category");
  let categories;
  try {
    const response = await api.get(EDITOR_API.categories);
    categories = (Array.isArray(response) ? response : response && response.data) || [];
    if (!categories.length) throw new Error("empty");
  } catch (error) {
    // Backend chưa có API chuyên mục -> dùng danh sách mẫu để vẫn thử được giao diện
    console.info("[editor] Không lấy được /categories, dùng chuyên mục mẫu.", error.message);
    const names = [...new Set(NEWS_ARTICLES.map((article) => article.category))];
    categories = names.map((name) => ({ id: name, name }));
  }
  select.insertAdjacentHTML("beforeend", categories
    .map((category) => `<option value="${escapeHtml(String(category.id))}">${escapeHtml(category.name)}</option>`)
    .join(""));
}

function setCategory(id, name) {
  if (id === undefined || id === null || id === "") return;
  const select = $("category");
  const value = String(id);
  if (![...select.options].some((option) => option.value === value)) {
    select.add(new Option(name || value, value));
  }
  select.value = value;
}

// ---------- Thumbnail ----------
function initThumbnail() {
  const input = $("thumbnail-input");
  const drop = $("thumb-drop");

  input.addEventListener("change", () => {
    if (input.files && input.files[0]) handleThumbnail(input.files[0]);
    input.value = ""; // cho phép chọn lại cùng 1 file
  });

  ["dragenter", "dragover"].forEach((type) => drop.addEventListener(type, (event) => {
    event.preventDefault();
    drop.classList.add("is-dragover");
  }));
  ["dragleave", "drop"].forEach((type) => drop.addEventListener(type, (event) => {
    event.preventDefault();
    drop.classList.remove("is-dragover");
  }));
  drop.addEventListener("drop", (event) => {
    const file = event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) handleThumbnail(file);
  });

  $("thumb-remove").addEventListener("click", () => {
    setThumbnail("");
  });
}

async function handleThumbnail(file) {
  const problem = checkImageFile(file);
  if (problem) {
    setError("thumbnail", problem);
    return;
  }
  clearError("thumbnail");

  const previousUrl = state.thumbnailUrl;
  const localUrl = URL.createObjectURL(file);
  showThumbnailPreview(localUrl);
  $("thumb-progress").hidden = false;
  setUploading(true);

  try {
    const url = await uploadImage(file);
    setThumbnail(url, localUrl);
    showToast("Đã tải ảnh đại diện lên.", "success");
  } catch (error) {
    URL.revokeObjectURL(localUrl);
    setThumbnail(previousUrl);
    setError("thumbnail", `Tải ảnh thất bại: ${error.message}`);
  } finally {
    $("thumb-progress").hidden = true;
    setUploading(false);
  }
}

// url: đường dẫn ảnh trên server; previewUrl: ảnh cục bộ để hiển thị ngay (không cần tải lại)
function setThumbnail(url, previewUrl) {
  if (state.thumbnailObjectUrl && state.thumbnailObjectUrl !== previewUrl) {
    URL.revokeObjectURL(state.thumbnailObjectUrl);
  }
  state.thumbnailObjectUrl = previewUrl || "";
  state.thumbnailUrl = url || "";
  if (state.thumbnailUrl) {
    showThumbnailPreview(previewUrl || state.thumbnailUrl);
  } else {
    $("thumb-preview").hidden = true;
    $("thumb-empty").hidden = false;
    $("thumb-actions").hidden = true;
    $("thumb-img").removeAttribute("src");
  }
}

function showThumbnailPreview(src) {
  $("thumb-img").src = src;
  $("thumb-preview").hidden = false;
  $("thumb-empty").hidden = true;
  $("thumb-actions").hidden = false;
}

// ---------- Tags ----------
function initTags() {
  const input = $("tag-input");

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTags(input.value);
      input.value = "";
    } else if (event.key === "Backspace" && !input.value && state.tags.length) {
      state.tags.pop();
      renderTags();
    }
  });
  input.addEventListener("paste", (event) => {
    const text = event.clipboardData.getData("text");
    if (text.includes(",")) {
      event.preventDefault();
      addTags(text);
    }
  });
  input.addEventListener("blur", () => {
    if (input.value.trim()) {
      addTags(input.value);
      input.value = "";
    }
  });

  $("tag-box").addEventListener("click", (event) => {
    const remove = event.target.closest("[data-remove-tag]");
    if (remove) {
      state.tags.splice(Number(remove.dataset.removeTag), 1);
      renderTags();
      input.focus();
    } else if (event.target.id === "tag-box" || event.target.id === "tag-list") {
      input.focus();
    }
  });
}

function addTags(text) {
  const candidates = text.split(",")
    .map((tag) => tag.trim().replace(/^#+/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);

  for (const tag of candidates) {
    if (state.tags.length >= LIMITS.maxTags) {
      showToast(`Mỗi bài viết tối đa ${LIMITS.maxTags} tag.`, "warning");
      break;
    }
    if (tag.length > LIMITS.maxTagLength) {
      showToast(`Tag "${tag.slice(0, 20)}..." dài quá ${LIMITS.maxTagLength} ký tự.`, "warning");
      continue;
    }
    const exists = state.tags.some((current) => current.toLowerCase() === tag.toLowerCase());
    if (!exists) state.tags.push(tag);
  }
  renderTags();
}

function renderTags() {
  $("tag-list").innerHTML = state.tags.map((tag, index) => `
    <li class="tag-chip">
      <span>#${escapeHtml(tag)}</span>
      <button type="button" data-remove-tag="${index}" aria-label="Xóa tag ${escapeHtml(tag)}">×</button>
    </li>`).join("");
  const input = $("tag-input");
  const full = state.tags.length >= LIMITS.maxTags;
  input.disabled = full;
  input.placeholder = full ? "Đã đủ 10 tag" : "Nhập tag, Enter để thêm";
}

// ---------- Tải bài khi sửa ----------
async function loadArticle(id) {
  $("editor-loading").hidden = false;
  $("article-form").classList.add("is-disabled");
  try {
    const response = await api.get(articleEndpoint(id));
    const article = (response && response.data) || response || {};

    $("title").value = article.title || "";
    $("sapo").value = article.sapo ?? article.summary ?? article.excerpt ?? "";
    $("title")._updateCount();
    $("sapo")._updateCount();

    const category = article.category && typeof article.category === "object" ? article.category : null;
    setCategory(article.category_id ?? (category && category.id) ?? article.category,
      category ? category.name : article.category_name);

    // clipboard.convert lọc HTML theo các định dạng Quill hỗ trợ
    const html = article.content || "";
    quill.setContents(quill.clipboard.convert({ html }), "silent");
    quill.history.clear();
    updateContentCount();

    const thumbnail = article.thumbnail_url ?? article.thumbnail ?? article.image ?? "";
    setThumbnail(thumbnail ? safeUrl(thumbnail) : "");

    state.tags = (article.tags || [])
      .map((tag) => (typeof tag === "string" ? tag : tag && tag.name))
      .filter(Boolean)
      .slice(0, LIMITS.maxTags);
    renderTags();

    state.originalStatus = article.status || "draft";
    $("meta-updated").textContent = article.updated_at ? formatDateTime(article.updated_at) : "—";
    applyMode();
    $("article-form").classList.remove("is-disabled");
  } catch (error) {
    applyMode();
    const message = error.status === 404 ? `Không tìm thấy bài viết #${id}.` : error.message;
    $("editor-loading").className = "status status-error";
    $("editor-loading").textContent = `Không tải được bài viết: ${message}`;
    showToast(message, "error");
    return;
  }
  $("editor-loading").hidden = true;
}

function safeUrl(url) {
  try {
    return toAbsoluteUrl(url);
  } catch {
    return "";
  }
}

// ---------- Chế độ Đăng mới / Chỉnh sửa + cảnh báo pending ----------
function applyMode() {
  const isEdit = Boolean(state.articleId);
  const status = state.originalStatus;

  document.title = `${isEdit ? "Sửa bài viết" : "Đăng bài viết"} | ${CONFIG.APP_NAME}`;
  $("editor-kicker").textContent = isEdit ? `CHỈNH SỬA · BÀI #${state.articleId}` : "BÀI VIẾT MỚI";
  $("editor-heading").textContent = isEdit ? "Chỉnh sửa bài viết" : "Đăng bài viết";

  const badge = $("article-status");
  badge.hidden = !status;
  if (status) {
    badge.textContent = STATUS_LABELS[status] || status;
    badge.dataset.status = status;
  }
  $("meta-status").textContent = status ? (STATUS_LABELS[status] || status) : "Bài mới";

  // Admin sửa bài của tác giả khác: trạng thái bài được giữ nguyên khi lưu
  const adminEdit = isAdmin && isEdit;

  // Cảnh báo pending: luôn hiện ở chế độ sửa, nội dung tuỳ trạng thái hiện tại
  const alert = $("pending-alert");
  alert.hidden = !isEdit;
  alert.classList.toggle("is-strong", status === "published");
  const adminAlertText = {
    pending: "Bạn đang sửa bài với quyền quản trị. Bài vẫn ở trạng thái <b>Chờ duyệt</b> sau khi lưu — " +
      "bấm <b>Duyệt</b> ở trang quản trị để đăng lên trang tin.",
    published: "Bạn đang sửa bài với quyền quản trị. Bài vẫn <b>hiển thị trên trang tin</b> sau khi lưu.",
    rejected: "Bạn đang sửa bài với quyền quản trị. Bài vẫn ở trạng thái <b>Từ chối</b> sau khi lưu.",
    draft: "Bạn đang sửa bài với quyền quản trị. Bài vẫn là <b>Bản nháp</b> của tác giả sau khi lưu.",
  };
  const alertText = {
    published: "Bài viết này <b>đang hiển thị trên trang tin</b>. Khi lưu thay đổi, bài sẽ chuyển về trạng thái " +
      "<b>Chờ duyệt (pending)</b> và <b>tạm ẩn</b> cho đến khi biên tập viên duyệt lại.",
    pending: "Bài viết đang <b>Chờ duyệt</b>. Thay đổi sẽ được lưu và bài tiếp tục nằm trong hàng chờ duyệt.",
    rejected: "Bài viết đã <b>bị từ chối</b>. Hãy chỉnh sửa theo góp ý, sau đó bấm <b>Gửi duyệt lại</b> " +
      "để bài chuyển sang trạng thái <b>Chờ duyệt (pending)</b>.",
    draft: "Bài viết đang là <b>Bản nháp</b>. Khi bấm <b>Gửi duyệt</b>, bài sẽ chuyển sang trạng thái " +
      "<b>Chờ duyệt (pending)</b> và chưa hiển thị cho đến khi được duyệt.",
  };
  const textFor = adminEdit ? adminAlertText : alertText;
  $("pending-alert-text").innerHTML = textFor[status] || textFor.draft;

  // Bài đã xuất bản: không cho "lưu nháp" (sẽ âm thầm gỡ bài) – chỉ cập nhật & gửi duyệt.
  // Admin sửa bài của tác giả khác: giữ nguyên trạng thái nên chỉ có 1 nút lưu.
  $("btn-draft").hidden = adminEdit || (isEdit && (status === "published" || status === "pending"));
  $("btn-submit").textContent = adminEdit ? "Lưu thay đổi"
    : !isEdit ? "Gửi duyệt"
    : status === "published" ? "Cập nhật & gửi duyệt"
      : status === "pending" ? "Lưu thay đổi"
        : status === "rejected" ? "Gửi duyệt lại" : "Gửi duyệt";
  updateButtons();
}

function updateButtons() {
  const busy = state.saving || state.activeUploads > 0;
  $("btn-draft").disabled = busy;
  $("btn-submit").disabled = busy;
  $("btn-submit").title = state.activeUploads > 0 ? "Đang tải ảnh lên, vui lòng đợi" : "";
}

// ---------- Validate ----------
function setError(field, message) {
  $(`${field}-error`).textContent = message;
  const control = field === "content" ? $("quill-wrap") : field === "thumbnail" ? $("thumb-drop") : $(field);
  control.classList.add("has-error");
  if (control.tagName === "INPUT" || control.tagName === "TEXTAREA" || control.tagName === "SELECT") {
    control.setAttribute("aria-invalid", "true");
  }
}

function clearError(field) {
  const error = $(`${field}-error`);
  if (error) error.textContent = "";
  const control = field === "content" ? $("quill-wrap") : field === "thumbnail" ? $("thumb-drop") : $(field);
  if (control) {
    control.classList.remove("has-error");
    control.removeAttribute("aria-invalid");
  }
}

// action = "draft": chỉ cần tiêu đề; "submit": kiểm tra đầy đủ
function validate(action) {
  ["title", "sapo", "category", "content", "thumbnail"].forEach(clearError);
  const errors = [];
  const title = $("title").value.trim();

  if (!title) errors.push(["title", "Vui lòng nhập tiêu đề."]);
  else if (title.length < 10 && action === "submit") errors.push(["title", "Tiêu đề cần ít nhất 10 ký tự."]);

  if (action === "submit") {
    const sapo = $("sapo").value.trim();
    if (!sapo) errors.push(["sapo", "Vui lòng nhập sapo."]);
    else if (sapo.length < LIMITS.minSapo) errors.push(["sapo", `Sapo cần ít nhất ${LIMITS.minSapo} ký tự.`]);

    if (!$("category").value) errors.push(["category", "Vui lòng chọn chuyên mục."]);

    const words = countWords();
    if (words === 0 && !contentHasImage()) errors.push(["content", "Vui lòng nhập nội dung bài viết."]);
    else if (words < LIMITS.minContentWords) {
      errors.push(["content", `Nội dung quá ngắn (${words} từ). Cần ít nhất ${LIMITS.minContentWords} từ.`]);
    }

    if (!state.thumbnailUrl) errors.push(["thumbnail", "Vui lòng tải lên ảnh đại diện."]);
  }

  errors.forEach(([field, message]) => setError(field, message));
  if (errors.length) {
    const first = errors[0][0];
    if (first === "content") quill.focus();
    else if (first === "thumbnail") $("thumb-drop").scrollIntoView({ behavior: "smooth", block: "center" });
    else $(first).focus();
    showToast(errors.length === 1 ? errors[0][1] : `Còn ${errors.length} mục chưa hợp lệ, vui lòng kiểm tra lại.`, "error");
  }
  return errors.length === 0;
}

// ---------- Lưu / gửi duyệt ----------
function buildPayload(status) {
  const isEmpty = countWords() === 0 && !contentHasImage();
  return {
    title: $("title").value.trim(),
    sapo: $("sapo").value.trim(),
    // Quill 2 đổi mọi dấu cách thành &nbsp; trong getSemanticHTML -> trả lại dấu cách thường
    content: isEmpty ? "" : quill.getSemanticHTML().replace(/&nbsp;| /g, " "),
    category_id: $("category").value || null,
    thumbnail_url: state.thumbnailUrl || null,
    tags: [...state.tags],
    status,
  };
}

function snapshot() {
  if (!quill) return "";
  const { status, ...data } = buildPayload("");
  return JSON.stringify(data);
}

function isDirty() {
  return quill && snapshot() !== state.savedSnapshot;
}

function confirmPending() {
  const dialog = $("pending-dialog");
  $("pending-dialog-status").textContent = STATUS_LABELS[state.originalStatus] || state.originalStatus;
  if (typeof dialog.showModal !== "function") {
    return Promise.resolve(window.confirm(
      "Bài viết đang được xuất bản. Khi lưu, bài sẽ chuyển về Chờ duyệt và tạm ẩn khỏi trang tin. Tiếp tục?"));
  }
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
  });
}

function initForm() {
  const form = $("article-form");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const action = event.submitter && event.submitter.dataset.action === "draft" ? "draft" : "submit";
    await save(action);
  });

  // Ctrl+S: lưu nhanh (nháp nếu được phép, ngược lại cập nhật)
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save($("btn-draft").hidden ? "submit" : "draft");
    }
  });

  // Cảnh báo khi rời trang mà chưa lưu
  window.addEventListener("beforeunload", (event) => {
    if (isDirty() && !state.saving) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

async function save(action) {
  if (state.saving) return;
  if (state.activeUploads > 0) {
    showToast("Đang tải ảnh lên, vui lòng đợi hoàn tất rồi lưu.", "warning");
    return;
  }
  if (!validate(action)) return;

  // Sửa bài đã xuất bản -> bắt buộc xác nhận chuyển pending
  // (admin giữ nguyên trạng thái nên không cần xác nhận)
  if (!isAdmin && state.articleId && state.originalStatus === "published") {
    const confirmed = await confirmPending();
    if (!confirmed) return;
  }

  const status = action === "draft" ? "draft" : "pending";
  const payload = buildPayload(status);

  state.saving = true;
  updateButtons();
  const button = action === "draft" ? $("btn-draft") : $("btn-submit");
  const label = button.textContent;
  button.textContent = "Đang lưu...";

  try {
    const wasEditing = Boolean(state.articleId);
    const response = wasEditing
      ? await api.put(articleEndpoint(state.articleId), payload)
      : await api.post(EDITOR_API.articles, payload);
    const saved = (response && response.data) || response || {};

    if (!state.articleId && saved.id !== undefined) {
      state.articleId = String(saved.id);
      window.history.replaceState(null, "", `?id=${encodeURIComponent(state.articleId)}`);
    }
    state.originalStatus = saved.status || status;
    $("meta-updated").textContent = formatDateTime(saved.updated_at || new Date());
    state.savedSnapshot = snapshot();

    showToast(
      isAdmin && wasEditing
        ? "Đã lưu thay đổi cho bài viết."
        : status === "draft" ? "Đã lưu bản nháp." : "Đã gửi bài viết, đang chờ duyệt.",
      "success",
    );

    // Gửi duyệt xong thì rời trang soạn bài và về trang chủ
    if (status === "pending" && !isAdmin) {
      const root = document.body.dataset.root || "../";
      setTimeout(() => { window.location.href = `${root}index.html`; }, 700);
    }
  } catch (error) {
    showToast(`Lưu thất bại: ${error.message}`, "error");
  } finally {
    state.saving = false;
    button.textContent = label;
    applyMode();
  }
}
