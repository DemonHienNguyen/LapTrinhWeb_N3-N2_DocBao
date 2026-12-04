
const MENU = [
  { href: "index.html", label: "Trang chủ" },
  { href: "pages/items.html", label: "Bài viết" },
  { href: "pages/login.html", label: "Đăng nhập", visibility: "anonymous" },
  { href: "pages/register.html", label: "Đăng ký", visibility: "anonymous" },
  { href: "pages/editor.html", label: "Viết bài", visibility: "authenticated", roles: ["member", "admin", "editor", "author"] },
  { href: "pages/profile.html", label: "Trang cá nhân", visibility: "authenticated", roles: ["member", "admin"] },
  { href: "pages/admin.html", label: "Quản trị", visibility: "authenticated", roles: ["admin"] },
];

function renderLayout() {
  const root = document.body.dataset.root || "./";
  const currentPath = window.location.pathname;
  const session = AUTH.getSession();
  const isAuthenticated = session.status === "authenticated";

  const links = MENU
    .filter((item) => {
      if (item.visibility === "anonymous" && isAuthenticated) return false;
      if (item.visibility === "authenticated" && !isAuthenticated) return false;
      return !item.roles || AUTH.hasAnyRole(item.roles);
    })
    .map((item) => {
      const isActive = currentPath.endsWith("/" + item.href) ||
        (item.href === "index.html" && currentPath.endsWith("/"));
      return `<a href="${root}${item.href}" class="${isActive ? "active" : ""}"${isActive ? ' aria-current="page"' : ""}>${item.label}</a>`;
    }).join("");
  const brandLockup = '<span class="brand-lockup"><span class="brand-word">Báo</span><span class="brand-z">Z</span></span>';

  document.getElementById("app-header").innerHTML = `
    <div class="container header-inner">
      <a href="${root}index.html" class="brand" aria-label="BáoZ – tin tức của thế hệ mới">${brandLockup}</a>
      <button class="nav-toggle" type="button" aria-controls="primary-navigation"
        aria-expanded="false" aria-label="Mở menu">
        <span></span><span></span><span></span>
      </button>
      <div class="header-actions">
        <nav id="primary-navigation" class="nav" aria-label="Điều hướng chính">${links}</nav>
      </div>
    </div>`;

  // Chân trang: giới thiệu + chuyên mục + liên kết nhanh, thay đổi theo trạng thái đăng nhập
  const footerCategories = [
    ["thoi-su", "Thời sự"],
    ["cong-nghe", "Công nghệ"],
    ["kinh-doanh", "Kinh doanh"],
    ["doi-song", "Đời sống"],
    ["the-gioi", "Thế giới"],
  ].map(([slug, label]) =>
    `<li><a href="${root}pages/category.html?category_slug=${slug}">${label}</a></li>`).join("");

  const footerLinks = [
    { href: "index.html", label: "Trang chủ" },
    { href: "pages/items.html", label: "Tất cả bài viết" },
    isAuthenticated
      ? { href: "pages/editor.html", label: "Viết bài mới" }
      : { href: "pages/register.html", label: "Tạo tài khoản" },
    isAuthenticated
      ? { href: "pages/profile.html", label: "Trang cá nhân" }
      : { href: "pages/login.html", label: "Đăng nhập" },
    isAuthenticated
      ? { href: "pages/profile-saved.html", label: "Tin đã lưu" }
      : { href: "pages/items.html?sort=views", label: "Tin đọc nhiều" },
  ].map((item) => `<li><a href="${root}${item.href}">${item.label}</a></li>`).join("");

  document.getElementById("app-footer").innerHTML = `
    <div class="container footer-main">
      <div class="footer-about">
        <a href="${root}index.html" class="footer-brand" aria-label="BáoZ – tin tức của thế hệ mới">${brandLockup}<span class="brand-tagline">TIN TỨC CỦA THẾ HỆ MỚI</span></a>
        <p class="footer-desc">Tin mới, câu chuyện đáng chú ý và những góc nhìn gần gũi về cuộc sống quanh ta – cập nhật mỗi ngày bởi tòa soạn và cộng tác viên.</p>
        <p class="footer-note">Bài tập thực hành Lập trình Web · Nhóm 02 · Học viện Công nghệ Bưu chính Viễn thông</p>
      </div>
      <nav class="footer-col" aria-label="Chuyên mục ở chân trang">
        <p class="footer-heading">Chuyên mục</p>
        <ul>${footerCategories}</ul>
      </nav>
      <nav class="footer-col" aria-label="Liên kết nhanh">
        <p class="footer-heading">Khám phá</p>
        <ul>${footerLinks}</ul>
      </nav>
    </div>
    <div class="footer-bottom">
      <div class="container footer-bottom-inner">
        <span>© ${new Date().getFullYear()} BáoZ · HN-KS25-CNTT1</span>
        <span>Thiết kế &amp; phát triển: Nhóm 02 – D25TXCN09-B</span>
      </div>
    </div>`;

  const toggle = document.querySelector(".nav-toggle");
  const navigation = document.getElementById("primary-navigation");
  const headerActions = document.querySelector(".header-actions");
  toggle.addEventListener("click", () => {
    const isExpanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!isExpanded));
    toggle.setAttribute("aria-label", isExpanded ? "Mở menu" : "Đóng menu");
    headerActions.classList.toggle("is-open", !isExpanded);
  });
  headerActions.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      headerActions.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "Mở menu");
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      headerActions.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "Mở menu");
    }
  });
}

renderLayout();
