
const LATEST_PAGE_SIZE = 6;

const featuredGrid = document.getElementById("featured-grid");
const newsGrid = document.getElementById("news-grid");
const emptyState = document.getElementById("empty-state");
const paginationNav = document.getElementById("pagination");
const sourceNote = document.getElementById("source-note");
const categoryMore = document.getElementById("category-more");
const categoryFilters = document.getElementById("category-filters");
const latestSection = document.getElementById("latest");

const homeState = { category: "", page: 1, categories: [] };

// ---------- Thông báo từ trang khác ----------
const authNotice = new URLSearchParams(window.location.search).get("auth");
const authMessages = {
  anonymous: "Bạn cần đăng nhập để truy cập khu vực này.",
  expired: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
  invalid: "Token không hợp lệ. Vui lòng đăng nhập lại.",
  forbidden: "Tài khoản của bạn không có quyền truy cập trang này.",
};
if (authNotice && authMessages[authNotice]) {
  showToast(authMessages[authNotice], "error");
  window.history.replaceState(null, "", window.location.pathname + window.location.hash);
}
NEWS.consumeFlash();

// ---------- Tìm kiếm nhanh: chuyển sang trang kết quả ----------
["search-form", "hero-search-form"].forEach((formId) => {
  const form = document.getElementById(formId);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const keyword = form.querySelector("input[type=search]").value.trim();
    if (!keyword) {
      showToast("Nhập từ khóa để tìm kiếm bài viết.", "info");
      form.querySelector("input").focus();
      return;
    }
    window.location.href = NEWS.searchUrl(keyword);
  });
});

// ---------- Tin nổi bật ----------
function imageTag(article, className) {
  return article.thumbnail
    ? `<img class="${className}" src="${escapeHtml(article.thumbnail)}" alt="" onerror="this.classList.add('is-broken')">`
    : "";
}

async function renderFeatured() {
  let { items } = await NEWS.getArticles({ is_featured: true, limit: 4, sort: "newest" });
  if (items.some((article) => article.isFeatured)) items = items.filter((article) => article.isFeatured);
  if (items.length < 4) {
    // Ít hơn 4 bài nổi bật (is_featured) -> bù bằng bài đọc nhiều nhất cho khối cân đối
    const popular = (await NEWS.getArticles({ limit: 8, sort: "views" })).items;
    popular.forEach((article) => {
      if (items.length < 4 && !items.some((item) => item.slug === article.slug)) items.push(article);
    });
  }
  if (items.length === 0) {
    featuredGrid.innerHTML = '<p class="empty-state">Chưa có bài viết nổi bật.</p>';
    return;
  }

  const [lead, ...others] = items;
  featuredGrid.innerHTML = `
    <article class="featured-lead">
      <a class="featured-lead-media" href="${NEWS.articleUrl(lead)}" tabindex="-1" aria-hidden="true">
        ${imageTag(lead, "featured-lead-image")}
      </a>
      <div class="featured-lead-body">
        <a class="featured-badge" href="${NEWS.categoryUrl(lead.category.slug)}">${escapeHtml(lead.category.name)}</a>
        <h3><a href="${NEWS.articleUrl(lead)}">${escapeHtml(lead.title)}</a></h3>
        <p>${escapeHtml(lead.summary)}</p>
        <p class="featured-meta">${escapeHtml(lead.author)} · ${escapeHtml(lead.dateText)} · ${NEWS.formatViews(lead.views)} lượt xem</p>
      </div>
    </article>
    <div class="featured-side">
      ${others.map((article) => `
        <article class="featured-item">
          <a class="featured-thumb" href="${NEWS.articleUrl(article)}" tabindex="-1" aria-hidden="true">${imageTag(article, "featured-thumb-image")}</a>
          <div>
            <p class="featured-item-category">${escapeHtml(article.category.name)}</p>
            <h3><a href="${NEWS.articleUrl(article)}">${escapeHtml(article.title)}</a></h3>
            <p class="featured-meta">${escapeHtml(article.dateText)} · ${NEWS.formatViews(article.views)} lượt xem</p>
          </div>
        </article>`).join("")}
    </div>`;
}

// ---------- Tin mới nhất + phân trang ----------
async function renderLatest() {
  newsGrid.innerHTML = NEWS.skeletonHtml(LATEST_PAGE_SIZE);
  emptyState.hidden = true;
  paginationNav.innerHTML = "";

  const result = await NEWS.getArticles({
    category_slug: homeState.category || undefined,
    page: homeState.page,
    limit: LATEST_PAGE_SIZE,
    sort: "newest",
  });
  homeState.page = result.page;

  newsGrid.innerHTML = result.items
    .map((article, index) => NEWS.cardHtml(article, { eager: index < 3 }))
    .join("");
  emptyState.hidden = result.items.length !== 0;
  paginationNav.innerHTML = NEWS.paginationHtml(result.page, result.pages);

  const category = homeState.categories.find((item) => item.slug === homeState.category);
  sourceNote.textContent = `${result.total} bài viết${category ? ` trong “${category.name}”` : ""} · ${NEWS.sourceNote(result.source)}`;
  categoryMore.href = homeState.category ? NEWS.categoryUrl(homeState.category) : NEWS.listUrl();
  categoryMore.firstChild.textContent = category ? `Xem tất cả ${category.name} ` : "Xem tất cả bài viết ";
}

paginationNav.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-page]");
  if (!button || button.disabled) return;
  homeState.page = Number(button.dataset.page);
  renderLatest();
  latestSection.scrollIntoView({ behavior: "smooth", block: "start" });
});

// ---------- Chuyên mục (chip lọc nhanh + danh sách bên phải) ----------
function setActiveChip(slug) {
  categoryFilters.querySelectorAll(".filter-chip").forEach((chip) => {
    const active = chip.dataset.category === slug;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  });
}

async function renderCategories() {
  const { items } = await NEWS.getCategories();
  homeState.categories = items;
  categoryFilters.insertAdjacentHTML("beforeend", items.map((category) => `
    <button class="filter-chip" type="button" data-category="${escapeHtml(category.slug)}" aria-pressed="false">${escapeHtml(category.name)}</button>`).join(""));

  document.getElementById("category-list").innerHTML = items.length
    ? items.map((category) => `
      <li>
        <a href="${NEWS.categoryUrl(category.slug)}">
          <span>${escapeHtml(category.name)}</span>
          ${category.count !== undefined ? `<small>${category.count}</small>` : ""}
        </a>
      </li>`).join("")
    : '<li class="muted">Chưa có chuyên mục.</li>';
}

categoryFilters.addEventListener("click", (event) => {
  const chip = event.target.closest(".filter-chip");
  if (!chip) return;
  homeState.category = chip.dataset.category;
  homeState.page = 1;
  setActiveChip(homeState.category);
  renderLatest();
});

// ---------- Đọc nhiều nhất + Tag ----------
async function renderPopular() {
  const { items } = await NEWS.getArticles({ sort: "views", limit: 5 });
  document.getElementById("popular-list").innerHTML = items.map((article) => `
    <li>
      <a href="${NEWS.articleUrl(article)}">${escapeHtml(article.title)}</a>
      <small>${NEWS.formatViews(article.views)} lượt xem</small>
    </li>`).join("") || '<li class="muted">Chưa có dữ liệu.</li>';
}

async function renderTags() {
  const { items } = await NEWS.getTags();
  const sorted = [...items].sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 12);
  document.getElementById("tag-cloud").innerHTML = sorted.map((tag) => `
    <a class="tag-pill" href="${NEWS.tagUrl(tag.slug)}">#${escapeHtml(tag.name)}</a>`).join("")
    || '<p class="muted">Chưa có tag.</p>';
}

// Chuyên mục chạy trước để câu mô tả "trong chuyên mục" có tên; các khối còn lại tải song song
renderCategories()
  .catch(() => {})
  .finally(() => {
    renderLatest();
  });
renderFeatured();
renderPopular();
renderTags();
