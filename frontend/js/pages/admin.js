// Trang quản trị: phần dùng chung cho mọi tab.
//
// Mỗi tab là 1 <section data-tab="ten-tab"> trong admin.html, mở bằng link "#ten-tab".
// File riêng của từng tab (admin-users.js, admin-categories.js, admin-comments.js)
// đăng ký hàm tải dữ liệu bằng:  ADMIN.registerTab("users", { onShow() { ... } });
// onShow() chạy mỗi lần tab được mở để dữ liệu luôn mới.

const ADMIN = {
  tabs: {},
  currentUserId: null,

  registerTab(name, handlers) {
    this.tabs[name] = handlers;
  },

  // Hộp xác nhận dùng chung. Trả về Promise<boolean>.
  confirm({ title, message, confirmText = "Đồng ý", danger = false }) {
    const dialog = document.getElementById("admin-confirm");
    const okButton = document.getElementById("admin-confirm-ok");
    document.getElementById("admin-confirm-title").textContent = title;
    document.getElementById("admin-confirm-text").textContent = message;
    okButton.textContent = confirmText;
    okButton.classList.toggle("btn-danger-solid", danger);
    okButton.classList.toggle("btn-primary", !danger);

    if (typeof dialog.showModal !== "function") {
      return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    });
  },

  // Hộp nhập nội dung dùng chung (không dùng prompt mặc định của trình duyệt).
  // Trả về Promise<string|null>: null khi người dùng bấm Hủy.
  promptText({
    title,
    message,
    placeholder = "",
    confirmText = "Xác nhận",
    danger = false,
    requiredMessage = "Vui lòng nhập nội dung.",
  }) {
    const dialog = document.getElementById("admin-reason");
    const form = document.getElementById("admin-reason-form");
    const input = document.getElementById("admin-reason-input");
    const error = document.getElementById("admin-reason-error");
    const okButton = document.getElementById("admin-reason-ok");

    document.getElementById("admin-reason-title").textContent = title;
    document.getElementById("admin-reason-text").textContent = message;
    okButton.textContent = confirmText;
    okButton.classList.toggle("btn-danger-solid", danger);
    okButton.classList.toggle("btn-primary", !danger);
    input.value = "";
    input.placeholder = placeholder;
    error.textContent = "";

    if (typeof dialog.showModal !== "function") {
      const answer = window.prompt(message, "");
      return Promise.resolve(answer && answer.trim() ? answer.trim() : null);
    }

    const onSubmit = (event) => {
      if (event.submitter && event.submitter.value === "cancel") return;
      if (!input.value.trim()) {
        event.preventDefault();
        error.textContent = requiredMessage;
        input.focus();
        return;
      }
      dialog.close("confirm");
    };
    input.oninput = () => { error.textContent = ""; };
    form.addEventListener("submit", onSubmit);
    dialog.returnValue = "";
    dialog.showModal();
    input.focus();

    return new Promise((resolve) => {
      dialog.addEventListener("close", () => {
        form.removeEventListener("submit", onSubmit);
        resolve(dialog.returnValue === "confirm" ? input.value.trim() : null);
      }, { once: true });
    });
  },

  // Dòng thông báo chiếm cả bảng: đang tải / trống / lỗi
  tableMessage(tbody, columns, message, type = "muted") {
    const className = type === "error" ? "text-error" : "muted";
    tbody.innerHTML = `<tr><td colspan="${columns}" class="table-message ${className}">${escapeHtml(message)}</td></tr>`;
  },

  // Cập nhật thanh phân trang từ dữ liệu { page, total_pages, total }
  updatePager(prefix, { page, total_pages: totalPages, total }) {
    const pager = document.getElementById(`${prefix}-pager`);
    pager.hidden = total === 0;
    document.getElementById(`${prefix}-pager-info`).textContent = `Trang ${page}/${totalPages} · ${total} mục`;
    document.getElementById(`${prefix}-prev`).disabled = page <= 1;
    document.getElementById(`${prefix}-next`).disabled = page >= totalPages;
  },

  debounce(fn, delay = 350) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  },

  // Khoá nút trong lúc gọi API để tránh bấm 2 lần
  async withBusy(button, task) {
    button.disabled = true;
    try {
      return await task();
    } finally {
      button.disabled = false;
    }
  },
};

// ---------- Chuyển tab theo #hash ----------
function showAdminTab() {
  const requested = window.location.hash.slice(1);
  const sections = [...document.querySelectorAll("[data-tab]")];
  const name = sections.some((section) => section.dataset.tab === requested) ? requested : "overview";

  sections.forEach((section) => {
    section.hidden = section.dataset.tab !== name;
  });
  document.querySelectorAll("[data-tab-link]").forEach((link) => {
    const isCurrent = link.dataset.tabLink === name;
    link.classList.toggle("is-current", isCurrent);
    if (isCurrent) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  const tab = ADMIN.tabs[name];
  if (tab && tab.onShow) tab.onShow();
}

// ---------- Tab Tổng quan ----------
ADMIN.registerTab("overview", {
  async onShow() {
    const setStat = (key, value, note) => {
      document.getElementById(`stat-${key}`).textContent = value;
      document.getElementById(`stat-${key}-note`).textContent = note;
    };

    const [users, categories] = await Promise.allSettled([
      api.get("/admin/users", { page: 1, page_size: 1 }),
      api.get("/admin/categories"),
    ]);

    if (users.status === "fulfilled") {
      setStat("users", users.value.total.toLocaleString("vi-VN"), "Tài khoản đã đăng ký");
    } else {
      setStat("users", "—", users.reason.message);
    }

    if (categories.status === "fulfilled") {
      const list = categories.value;
      const totalArticles = list.reduce((sum, category) => sum + (category.articles_count || 0), 0);
      setStat("categories", list.length.toLocaleString("vi-VN"), "Chuyên mục đang dùng");
      setStat("articles", totalArticles.toLocaleString("vi-VN"), "Tổng bài trong các chuyên mục");
    } else {
      setStat("categories", "—", categories.reason.message);
      setStat("articles", "—", categories.reason.message);
    }
  },
});

// ---------- Khởi động ----------
if (AUTH.requireAnyRole(["admin"])) {
  const { payload } = AUTH.getSession();
  ADMIN.currentUserId = payload.sub !== undefined ? String(payload.sub) : null;
  document.getElementById("admin-dashboard").hidden = false;
  document.getElementById("admin-name").textContent =
    payload.name || payload.full_name || payload.username || payload.sub || "Quản trị viên";
  document.querySelector("[data-logout]").addEventListener("click", AUTH.logout);

  window.addEventListener("hashchange", showAdminTab);
  // Đợi các file tab (nạp sau file này) đăng ký xong rồi mới mở tab đầu tiên
  document.addEventListener("DOMContentLoaded", showAdminTab);
}
