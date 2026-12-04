
const PAGE_SIZE = 9;
const SORT_LABELS = { newest: "Mới nhất", oldest: "Cũ nhất", views: "Xem nhiều nhất", title: "Tiêu đề A → Z" };

const filterForm = document.getElementById("filter-form");
const qInput = document.getElementById("filter-q");
const categorySelect = document.getElementById("filter-category");
const tagSelect = document.getElementById("filter-tag");
const sortSelect = document.getElementById("filter-sort");
const activeFilters = document.getElementById("active-filters");
const newsGrid = document.getElementById("news-grid");
const emptyState = document.getElementById("empty-state");
const paginationNav = document.getElementById("pagination");
const resultSummary = document.getElementById("result-summary");

const lookups = { categories: [], tags: [] };
let state = readStateFromUrl();
let requestId = 0; // bỏ qua kết quả của request cũ nếu người dùng đổi bộ lọc liên tục

NEWS.consumeFlash();

// ---------- Đồng bộ trạng thái <-> URL ----------
function readStateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const get = (...keys) => keys.map((key) => params.get(key)).find((value) => value && value.trim()) || "";
  const sort = get("sort");
  return {
    category_slug: get("category_slug", "category", "slug").trim(),
    tag_slug: get("tag_slug", "tag").trim(),
    q: get("q", "search", "keyword").trim(),
    sort: SORT_LABELS[sort] ? sort : "newest",
    page: Math.max(1, Number.parseInt(get("page"), 10) || 1),
  };
}

function writeStateToUrl({ replace = false } = {}) {
  const params = new URLSearchParams();
  if (state.category_slug) params.set("category_slug", state.category_slug);
  if (state.tag_slug) params.set("tag_slug", state.tag_slug);
  if (state.q) params.set("q", state.q);
  if (state.sort !== "newest") params.set("sort", state.sort);
  if (state.page > 1) params.set("page", String(state.page));
  const query = params.toString();
  const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
  if (url === `${window.location.pathname}${window.location.search}`) return;
  window.history[replace ? "replaceState" : "pushState"](null, "", url);
}

function syncFormFromState() {
  qInput.value = state.q;
  categorySelect.value = state.category_slug;
  tagSelect.value = state.tag_slug;
  sortSelect.value = state.sort;
}

// ---------- Tiêu đề, breadcrumb, bộ lọc đang áp dụng ----------
const findCategory = (slug) => lookups.categories.find((category) => category.slug === slug);
const findTag = (slug) => lookups.tags.find((tag) => tag.slug === slug);

function renderHeading() {
  const category = state.category_slug ? (findCategory(state.category_slug) || { name: state.category_slug }) : null;
  const tag = state.tag_slug ? (findTag(state.tag_slug) || { name: state.tag_slug }) : null;

  let kicker = "DANH SÁCH BÀI VIẾT";
  let title = "Tất cả bài viết";
  let description = "Cập nhật tin tức mới nhất từ tất cả chuyên mục.";
  if (category) {
    kicker = "CHUYÊN MỤC";
    title = category.name;
    description = category.description || `Tin tức mới nhất trong chuyên mục ${category.name}.`;
  } else if (tag) {
    kicker = "TAG";
    title = `#${tag.name}`;
    description = `Các bài viết được gắn tag “${tag.name}”.`;
  }
  if (state.q) {
    kicker = "KẾT QUẢ TÌM KIẾM";
    title = `Tìm kiếm: “${state.q}”`;
    if (category || tag) description = `Trong ${category ? `chuyên mục ${category.name}` : `tag #${tag.name}`}.`;
    else description = "Kết quả từ tất cả chuyên mục.";
  }

  document.getElementById("list-kicker").textContent = kicker;
  document.getElementById("list-title").textContent = title;
  document.getElementById("list-description").textContent = description;
  document.title = `${title} | ${CONFIG.APP_NAME}`;

  const crumbs = ['<li><a href="../index.html">Trang chủ</a></li>'];
  if (category) {
    crumbs.push(state.q || tag
      ? `<li><a href="${NEWS.categoryUrl(state.category_slug)}">${escapeHtml(category.name)}</a></li>`
      : `<li aria-current="page">${escapeHtml(category.name)}</li>`);
  } else {
    crumbs.push(state.q || tag
      ? `<li><a href="${NEWS.listUrl()}">Bài viết</a></li>`
      : '<li aria-current="page">Tất cả bài viết</li>');
  }
  if (tag) crumbs.push(state.q ? `<li><a href="${NEWS.tagUrl(state.tag_slug)}">#${escapeHtml(tag.name)}</a></li>` : `<li aria-current="page">#${escapeHtml(tag.name)}</li>`);
  if (state.q) crumbs.push('<li aria-current="page">Tìm kiếm</li>');
  document.getElementById("list-breadcrumb").innerHTML = crumbs.join("");

  const chips = [];
  if (state.q) chips.push({ key: "q", label: `Từ khóa: ${state.q}` });
  if (category) chips.push({ key: "category_slug", label: `Chuyên mục: ${category.name}` });
  if (tag) chips.push({ key: "tag_slug", label: `Tag: #${tag.name}` });
  if (state.sort !== "newest") chips.push({ key: "sort", label: `Sắp xếp: ${SORT_LABELS[state.sort]}` });
  activeFilters.hidden = chips.length === 0;
  activeFilters.innerHTML = chips.length ? `
    <span class="active-filters-label">Đang lọc:</span>
    ${chips.map((chip) => `
      <button type="button" class="active-filter" data-remove="${chip.key}" aria-label="Bỏ lọc ${escapeHtml(chip.label)}">
        ${escapeHtml(chip.label)} <span aria-hidden="true">×</span>
      </button>`).join("")}
    <button type="button" class="active-filter-clear" data-clear-filters>Xóa tất cả</button>` : "";

  // Đánh dấu mục đang chọn ở sidebar
  document.querySelectorAll("#category-list a").forEach((link) => {
    link.classList.toggle("is-current", link.dataset.slug === state.category_slug);
  });
  document.querySelectorAll("#tag-cloud a").forEach((link) => {
    link.classList.toggle("is-active", link.dataset.slug === state.tag_slug);
  });
}

// ---------- Danh sách bài viết ----------
async function loadArticles() {
  const currentRequest = ++requestId;
  renderHeading();
  newsGrid.innerHTML = NEWS.skeletonHtml(6);
  emptyState.hidden = true;
  paginationNav.innerHTML = "";
  resultSummary.textContent = "Đang tải bài viết...";

  const result = await NEWS.getArticles({ ...state, limit: PAGE_SIZE });
  if (currentRequest !== requestId) return;

  if (result.page !== state.page) {
    // Trang yêu cầu vượt quá số trang thực tế -> sửa lại URL
    state.page = result.page;
    writeStateToUrl({ replace: true });
  }

  newsGrid.innerHTML = result.items.map((article, index) => NEWS.cardHtml(article, { eager: index < 3 })).join("");
  emptyState.hidden = result.items.length !== 0;
  paginationNav.innerHTML = NEWS.paginationHtml(result.page, result.pages);

  const from = result.total === 0 ? 0 : (result.page - 1) * result.limit + 1;
  const to = Math.min(result.total, result.page * result.limit);
  resultSummary.textContent = result.total
    ? `Hiển thị ${from}–${to} trên ${result.total} bài viết · ${NEWS.sourceNote(result.source)}`
    : `Không có bài viết nào · ${NEWS.sourceNote(result.source)}`;
}

function applyState(changes, { resetPage = true } = {}) {
  state = { ...state, ...changes };
  if (resetPage) state.page = 1;
  syncFormFromState();
  writeStateToUrl();
  loadArticles();
}

// ---------- Sự kiện ----------
filterForm.addEventListener("submit", (event) => {
  event.preventDefault();
  applyState({
    q: qInput.value.trim(),
    category_slug: categorySelect.value,
    tag_slug: tagSelect.value,
    sort: sortSelect.value,
  });
});

// Chọn chuyên mục / tag / sắp xếp là lọc ngay, không cần bấm nút
[categorySelect, tagSelect, sortSelect].forEach((select) => {
  select.addEventListener("change", () => {
    applyState({ [select.name]: select.value, q: qInput.value.trim() });
  });
});

// Xoá hết từ khoá bằng nút × của ô search -> tải lại danh sách
qInput.addEventListener("search", () => {
  if (!qInput.value && state.q) applyState({ q: "" });
});

document.addEventListener("click", (event) => {
  const remove = event.target.closest("[data-remove]");
  if (remove) {
    const key = remove.dataset.remove;
    applyState({ [key]: key === "sort" ? "newest" : "" });
    return;
  }
  if (event.target.closest("[data-clear-filters]")) {
    applyState({ q: "", category_slug: "", tag_slug: "", sort: "newest" });
    return;
  }
  // Link trong sidebar: lọc tại chỗ, không tải lại trang
  const filterLink = event.target.closest("[data-filter-key]");
  if (filterLink && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault();
    const key = filterLink.dataset.filterKey;
    const slug = filterLink.dataset.slug;
    applyState({ [key]: state[key] === slug ? "" : slug });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

paginationNav.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-page]");
  if (!button || button.disabled) return;
  applyState({ page: Number(button.dataset.page) }, { resetPage: false });
  document.querySelector(".list-page").scrollIntoView({ behavior: "smooth", block: "start" });
});

window.addEventListener("popstate", () => {
  state = readStateFromUrl();
  syncFormFromState();
  loadArticles();
});

// ---------- Khởi tạo: tải chuyên mục + tag rồi mới tải bài viết ----------
async function init() {
  syncFormFromState();
  writeStateToUrl({ replace: true }); // chuẩn hoá bí danh (?category=, ?search=...) về tên chuẩn

  const [categoriesResult, tagsResult] = await Promise.all([
    NEWS.getCategories().catch(() => ({ items: [] })),
    NEWS.getTags().catch(() => ({ items: [] })),
  ]);
  lookups.categories = categoriesResult.items;
  lookups.tags = tagsResult.items;

  categorySelect.insertAdjacentHTML("beforeend", lookups.categories.map((category) =>
    `<option value="${escapeHtml(category.slug)}">${escapeHtml(category.name)}</option>`).join(""));
  tagSelect.insertAdjacentHTML("beforeend", lookups.tags.map((tag) =>
    `<option value="${escapeHtml(tag.slug)}">#${escapeHtml(tag.name)}</option>`).join(""));

  // Slug trên URL không có trong danh sách (vd. API chưa trả) -> vẫn thêm vào select để giữ bộ lọc
  [[categorySelect, state.category_slug], [tagSelect, state.tag_slug]].forEach(([select, value]) => {
    if (value && ![...select.options].some((option) => option.value === value)) {
      select.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`);
    }
  });
  syncFormFromState();

  document.getElementById("category-list").innerHTML = lookups.categories.map((category) => `
    <li>
      <a href="${NEWS.categoryUrl(category.slug)}" data-filter-key="category_slug" data-slug="${escapeHtml(category.slug)}">
        <span>${escapeHtml(category.name)}</span>
        ${category.count !== undefined ? `<small>${category.count}</small>` : ""}
      </a>
    </li>`).join("") || '<li class="muted">Chưa có chuyên mục.</li>';

  document.getElementById("tag-cloud").innerHTML = lookups.tags.map((tag) => `
    <a class="tag-pill" href="${NEWS.tagUrl(tag.slug)}" data-filter-key="tag_slug" data-slug="${escapeHtml(tag.slug)}">#${escapeHtml(tag.name)}</a>`).join("")
    || '<p class="muted">Chưa có tag.</p>';

  loadArticles();
}

init();
