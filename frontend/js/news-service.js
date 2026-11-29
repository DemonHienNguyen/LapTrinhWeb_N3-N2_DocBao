
// Thứ tự script: config.js -> api.js -> utils.js -> auth.js -> layout.js -> news-data.js -> news-service.js -> trang

const NEWS = (() => {
  const ROOT = document.body.dataset.root || "./";
  const FLASH_KEY = "flash_toast";
  let apiUnavailable = false; // lần đầu không kết nối được backend thì các lần sau dùng dữ liệu mẫu luôn

  // ---------- Tiện ích ----------
  const firstValue = (...values) => values.find((value) => value !== undefined && value !== null && value !== "");

  function normalizeText(value) {
    return String(value ?? "")
      .toLocaleLowerCase("vi")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/đ/g, "d");
  }

  // Dùng DOMParser (tài liệu tách biệt, không chạy script / không tải ảnh) để tránh XSS khi lấy text
  function stripHtml(html) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    return doc.body.textContent || "";
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function formatViews(value) {
    return Number(value || 0).toLocaleString("vi-VN");
  }

  function estimateReadTime(text) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
    return `${Math.max(1, Math.round(words / 200))} phút đọc`;
  }

  // ---------- Chuẩn hoá dữ liệu ----------
  function normalizeCategory(raw) {
    if (!raw) return null;
    if (typeof raw === "string") {
      const found = (typeof NEWS_CATEGORIES !== "undefined" ? NEWS_CATEGORIES : [])
        .find((category) => category.slug === raw || category.name === raw);
      return found ? { ...found } : { name: raw, slug: raw };
    }
    return {
      id: raw.id,
      name: firstValue(raw.name, raw.title, raw.slug, ""),
      slug: firstValue(raw.slug, raw.category_slug, String(raw.id ?? "")),
      description: raw.description || "",
      count: firstValue(raw.articles_count, raw.article_count, raw.count),
    };
  }

  function normalizeTag(raw) {
    if (!raw) return null;
    if (typeof raw === "string") {
      const found = (typeof NEWS_TAGS !== "undefined" ? NEWS_TAGS : [])
        .find((tag) => tag.slug === raw || tag.name === raw);
      return found ? { ...found } : { name: raw, slug: raw };
    }
    const tag = raw.tag || raw; // hỗ trợ dạng article_tags: [{ tag: {...} }]
    return {
      id: tag.id,
      name: firstValue(tag.name, tag.slug, ""),
      slug: firstValue(tag.slug, String(tag.id ?? "")),
      count: firstValue(tag.articles_count, tag.article_count, tag.count),
    };
  }

  function normalizeArticle(raw) {
    if (!raw) return null;
    const category = normalizeCategory(
      raw.category && typeof raw.category === "object"
        ? raw.category
        : firstValue(raw.category_slug, raw.category, raw.category_name),
    ) || { name: "Tin tức", slug: "" };
    if (raw.category_slug && !category.slug) category.slug = raw.category_slug;
    if (raw.category_name && !category.name) category.name = raw.category_name;

    const author = raw.author && typeof raw.author === "object"
      ? firstValue(raw.author.full_name, raw.author.name, raw.author.email)
      : firstValue(raw.author_name, raw.author);

    const contentHtml = firstValue(
      raw.content,
      Array.isArray(raw.body) ? raw.body.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("") : undefined,
      "",
    );
    const summary = firstValue(raw.summary, raw.excerpt, raw.description, "");
    const plainText = stripHtml(contentHtml);
    const createdAt = firstValue(raw.published_at, raw.created_at, raw.date, "");

    const images = (raw.images || raw.article_images || [])
      .map((image) => (typeof image === "string"
        ? { url: image, caption: "" }
        : { url: firstValue(image.image_url, image.url, ""), caption: image.caption || "" }))
      .filter((image) => image.url);

    return {
      id: raw.id,
      slug: firstValue(raw.slug, String(raw.id ?? "")),
      title: firstValue(raw.title, "Bài viết chưa có tiêu đề"),
      summary,
      contentHtml,
      thumbnail: firstValue(raw.thumbnail_url, raw.thumbnail, raw.image, raw.cover_url, images[0] && images[0].url, ""),
      author: author || "Ban biên tập",
      category,
      tags: (raw.tags || raw.tag_links || []).map(normalizeTag).filter(Boolean),
      views: Number(firstValue(raw.views_count, raw.views, 0)),
      isFeatured: Boolean(raw.is_featured ?? raw.featured),
      createdAt,
      dateText: raw.created_at || raw.published_at ? formatDate(createdAt) : firstValue(raw.date, formatDate(createdAt)),
      readTime: firstValue(raw.read_time, raw.readTime, estimateReadTime(`${summary} ${plainText}`)),
      images,
    };
  }

  function unwrapList(data) {
    if (Array.isArray(data)) return { items: data, total: data.length, serverPaged: false };
    if (!data || typeof data !== "object") return { items: [], total: 0, serverPaged: false };
    const items = firstValue(data.items, data.data, data.results, data.articles, data.categories, data.tags, []);
    const meta = data.meta || data.pagination || {};
    const total = Number(firstValue(data.total, data.count, meta.total, Array.isArray(items) ? items.length : 0));
    return {
      items: Array.isArray(items) ? items : [],
      total,
      pages: Number(firstValue(data.pages, data.total_pages, meta.pages, meta.total_pages, 0)) || undefined,
      serverPaged: true,
    };
  }

  async function callApi(path, params) {
    if (apiUnavailable || typeof api === "undefined") {
      throw new Error("API không khả dụng");
    }
    try {
      return await api.get(path, params);
    } catch (error) {
      if (error.status === 0) apiUnavailable = true;
      throw error;
    }
  }

  // ---------- Lọc / sắp xếp / phân trang phía client ----------
  function sortArticles(list, sort) {
    const sorted = [...list];
    const time = (article) => new Date(article.createdAt).getTime() || 0;
    switch (sort) {
      case "oldest": sorted.sort((a, b) => time(a) - time(b)); break;
      case "views": case "popular": sorted.sort((a, b) => b.views - a.views); break;
      case "title": sorted.sort((a, b) => a.title.localeCompare(b.title, "vi")); break;
      default: sorted.sort((a, b) => time(b) - time(a));
    }
    return sorted;
  }

  function filterArticles(list, { category_slug, tag_slug, q, is_featured } = {}) {
    const keyword = normalizeText(q).trim();
    return list.filter((article) => {
      if (category_slug && article.category.slug !== category_slug) return false;
      if (tag_slug && !article.tags.some((tag) => tag.slug === tag_slug)) return false;
      if (is_featured && !article.isFeatured) return false;
      if (keyword) {
        const haystack = normalizeText([
          article.title, article.summary, article.category.name, article.author,
          article.tags.map((tag) => tag.name).join(" "),
        ].join(" "));
        return keyword.split(/\s+/).every((word) => haystack.includes(word));
      }
      return true;
    });
  }

  function paginate(list, page, limit) {
    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const current = Math.min(Math.max(1, page), pages);
    return { items: list.slice((current - 1) * limit, current * limit), total, page: current, pages };
  }

  function mockArticles() {
    return (typeof NEWS_ARTICLES !== "undefined" ? NEWS_ARTICLES : []).map(normalizeArticle);
  }

  // ---------- API công khai ----------
  async function getArticles(options = {}) {
    const query = {
      page: Number(options.page) || 1,
      limit: Number(options.limit) || 9,
      category_slug: options.category_slug || undefined,
      tag_slug: options.tag_slug || undefined,
      q: options.q || undefined,
      sort: options.sort || "newest",
      is_featured: options.is_featured ? true : undefined,
    };

    try {
      const data = await callApi("/articles", {
        ...query,
        page_size: query.limit,
        search: query.q,
        status: "published",
      });
      const list = unwrapList(data);
      let items = list.items.map(normalizeArticle).filter(Boolean);
      if (!list.serverPaged) {
        // API trả mảng thuần: tự lọc / sắp xếp / phân trang ở client cho chắc chắn
        items = sortArticles(filterArticles(items, query), query.sort);
        return { ...paginate(items, query.page, query.limit), limit: query.limit, source: "api" };
      }
      const pages = list.pages || Math.max(1, Math.ceil(list.total / query.limit));
      return { items, total: list.total, page: query.page, pages, limit: query.limit, source: "api" };
    } catch {
      const filtered = sortArticles(filterArticles(mockArticles(), query), query.sort);
      return { ...paginate(filtered, query.page, query.limit), limit: query.limit, source: "mock" };
    }
  }

  async function getCategories() {
    try {
      const { items } = unwrapList(await callApi("/categories"));
      return { items: items.map(normalizeCategory).filter(Boolean), source: "api" };
    } catch {
      const articles = mockArticles();
      return {
        items: NEWS_CATEGORIES.map((category) => ({
          ...category,
          count: articles.filter((article) => article.category.slug === category.slug).length,
        })),
        source: "mock",
      };
    }
  }

  async function getTags() {
    try {
      const { items } = unwrapList(await callApi("/tags"));
      return { items: items.map(normalizeTag).filter(Boolean), source: "api" };
    } catch {
      const articles = mockArticles();
      return {
        items: NEWS_TAGS.map((tag) => ({
          ...tag,
          count: articles.filter((article) => article.tags.some((item) => item.slug === tag.slug)).length,
        })).filter((tag) => tag.count > 0),
        source: "mock",
      };
    }
  }

  async function getArticle({ slug, id } = {}) {
    const key = slug || id;
    if (!key) return { article: null, source: "none" };
    try {
      const data = await callApi(`/articles/${encodeURIComponent(key)}`);
      const raw = data && (data.item || data.article || data.data || data);
      const article = normalizeArticle(raw);
      if (article) return { article, source: "api" };
    } catch {
      // bỏ qua, dùng dữ liệu mẫu bên dưới
    }
    const raw = (typeof NEWS_ARTICLES !== "undefined" ? NEWS_ARTICLES : [])
      .find((item) => item.slug === key || String(item.id) === String(key));
    return { article: raw ? normalizeArticle(raw) : null, source: "mock" };
  }

  async function getRelated(article, limit = 3) {
    if (!article) return [];
    const result = await getArticles({ category_slug: article.category.slug, limit: limit + 1, sort: "newest" });
    let related = result.items.filter((item) => item.slug !== article.slug);
    if (related.length < limit) {
      // Bù thêm bài mới nhất nếu chuyên mục có ít bài
      const latest = await getArticles({ limit: limit + 4, sort: "newest" });
      latest.items.forEach((item) => {
        if (item.slug !== article.slug && !related.some((r) => r.slug === item.slug)) related.push(item);
      });
    }
    return related.slice(0, limit);
  }

  // ---------- Đường dẫn ----------
  function articleUrl(article) {
    return `${ROOT}pages/article.html?slug=${encodeURIComponent(article.slug)}`;
  }

  function listUrl(params = {}, page = "items.html") {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") search.set(key, value);
    });
    const query = search.toString();
    return `${ROOT}pages/${page}${query ? `?${query}` : ""}`;
  }

  const categoryUrl = (slug) => listUrl({ category_slug: slug }, "category.html");
  const tagUrl = (slug) => listUrl({ tag_slug: slug });
  const searchUrl = (q) => listUrl({ q });

  // ---------- Chống XSS cho nội dung HTML bài viết ----------
  const ALLOWED_TAGS = new Set([
    "P", "BR", "H2", "H3", "H4", "STRONG", "B", "EM", "I", "U", "S", "MARK", "SMALL", "SUB", "SUP",
    "BLOCKQUOTE", "UL", "OL", "LI", "A", "IMG", "FIGURE", "FIGCAPTION", "HR", "SPAN", "DIV",
    "CODE", "PRE", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD",
  ]);
  const DROP_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "LINK", "META", "SVG", "MATH"]);
  const SAFE_URL = /^(https?:|mailto:|\/|\.{0,2}\/|#)/i;

  function sanitizeHtml(html) {
    const source = String(html || "").trim();
    if (!source) return "";
    if (!/<[a-z][\s\S]*>/i.test(source)) {
      // Nội dung dạng văn bản thuần: tách đoạn theo dòng trống
      return source.split(/\n\s*\n/).map((paragraph) =>
        `<p>${escapeHtml(paragraph.trim()).replace(/\n/g, "<br>")}</p>`).join("");
    }

    const doc = new DOMParser().parseFromString(`<div>${source}</div>`, "text/html");
    const container = doc.body.firstElementChild;

    const walk = (node) => {
      [...node.children].forEach((element) => {
        const tag = element.tagName;
        if (DROP_TAGS.has(tag)) { element.remove(); return; }
        walk(element);
        if (tag === "H1") {
          const h2 = doc.createElement("h2");
          h2.append(...element.childNodes);
          element.replaceWith(h2);
          return;
        }
        if (!ALLOWED_TAGS.has(tag)) { element.replaceWith(...element.childNodes); return; }

        [...element.attributes].forEach((attribute) => {
          const name = attribute.name.toLowerCase();
          const keep = (tag === "A" && (name === "href" || name === "title"))
            || (tag === "IMG" && (name === "src" || name === "alt" || name === "title"))
            || ((tag === "TD" || tag === "TH") && (name === "colspan" || name === "rowspan"));
          if (!keep) element.removeAttribute(attribute.name);
        });
        if (tag === "A") {
          const href = element.getAttribute("href") || "";
          if (!SAFE_URL.test(href.trim())) element.removeAttribute("href");
          if (/^https?:/i.test(href)) {
            element.setAttribute("target", "_blank");
            element.setAttribute("rel", "noopener noreferrer");
          }
        }
        if (tag === "IMG") {
          const src = element.getAttribute("src") || "";
          if (!SAFE_URL.test(src.trim())) { element.remove(); return; }
          element.setAttribute("loading", "lazy");
        }
      });
    };
    walk(container);
    return container.innerHTML;
  }

  // ---------- Thành phần giao diện dùng chung ----------
  const IMG_FALLBACK = "this.classList.add('is-broken')";

  function cardHtml(article, { featured = false, eager = false } = {}) {
    const url = articleUrl(article);
    const image = article.thumbnail
      ? `<img class="news-image" src="${escapeHtml(article.thumbnail)}" alt="" loading="${eager ? "eager" : "lazy"}" onerror="${IMG_FALLBACK}">`
      : "";
    const categoryChip = article.category.slug
      ? `<a class="news-category" href="${categoryUrl(article.category.slug)}">${escapeHtml(article.category.name)}</a>`
      : `<span class="news-category">${escapeHtml(article.category.name)}</span>`;
    return `
      <article class="news-card${featured ? " is-featured" : ""}">
        <div class="news-image-wrap">
          <a class="news-image-link" href="${url}" tabindex="-1" aria-hidden="true">${image}</a>
          ${categoryChip}
        </div>
        <div class="news-card-content">
          <p class="news-meta">${escapeHtml(article.dateText)} <span aria-hidden="true">·</span> ${escapeHtml(article.readTime)} <span aria-hidden="true">·</span> ${formatViews(article.views)} lượt xem</p>
          <h3><a href="${url}">${escapeHtml(article.title)}</a></h3>
          <p class="news-excerpt">${escapeHtml(article.summary)}</p>
          <div class="news-card-footer">
            <span class="news-author">${escapeHtml(article.author)}</span>
            <a class="story-link" href="${url}">Đọc bài <span aria-hidden="true">→</span></a>
          </div>
        </div>
      </article>`;
  }

  function skeletonHtml(count = 3) {
    return Array.from({ length: count }, () => `
      <div class="news-card news-skeleton" aria-hidden="true">
        <div class="news-image-wrap skeleton-block"></div>
        <div class="news-card-content">
          <span class="skeleton-line short"></span>
          <span class="skeleton-line"></span>
          <span class="skeleton-line"></span>
        </div>
      </div>`).join("");
  }

  // Trả về HTML phân trang; mỗi nút có data-page. Ẩn khi chỉ có 1 trang.
  function paginationHtml(page, pages) {
    if (!pages || pages <= 1) return "";
    const numbers = new Set([1, pages, page - 1, page, page + 1]);
    const visible = [...numbers].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
    let previous = 0;
    const items = [];
    visible.forEach((number) => {
      if (number - previous > 1) items.push('<span class="pagination-ellipsis" aria-hidden="true">…</span>');
      items.push(number === page
        ? `<button type="button" class="pagination-btn is-active" aria-current="page" disabled>${number}</button>`
        : `<button type="button" class="pagination-btn" data-page="${number}" aria-label="Trang ${number}">${number}</button>`);
      previous = number;
    });
    return `
      <button type="button" class="pagination-btn pagination-nav" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""} aria-label="Trang trước">‹ Trước</button>
      ${items.join("")}
      <button type="button" class="pagination-btn pagination-nav" data-page="${page + 1}" ${page >= pages ? "disabled" : ""} aria-label="Trang sau">Sau ›</button>`;
  }

  function sourceNote(source) {
    return source === "api"
      ? "Dữ liệu được tải trực tiếp từ hệ thống."
      : "Đang hiển thị dữ liệu mẫu (backend chưa có API bài viết hoặc chưa chạy).";
  }

  // Thông báo chuyển trang (vd: "Đăng nhập thành công") hiển thị ở trang kế tiếp
  function setFlash(message, type = "success") {
    try { sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message, type })); } catch { /* bỏ qua */ }
  }

  function consumeFlash() {
    try {
      const raw = sessionStorage.getItem(FLASH_KEY);
      if (!raw) return;
      sessionStorage.removeItem(FLASH_KEY);
      const { message, type } = JSON.parse(raw);
      if (message && typeof showToast === "function") showToast(message, type);
    } catch { /* bỏ qua */ }
  }

  return {
    ROOT,
    getArticles,
    getArticle,
    getCategories,
    getTags,
    getRelated,
    normalizeArticle,
    sanitizeHtml,
    formatDate,
    formatViews,
    articleUrl,
    listUrl,
    categoryUrl,
    tagUrl,
    searchUrl,
    cardHtml,
    skeletonHtml,
    paginationHtml,
    sourceNote,
    setFlash,
    consumeFlash,
  };
})();
