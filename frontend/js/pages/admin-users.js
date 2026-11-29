// Tab "Người dùng": danh sách, tìm kiếm/lọc, đổi quyền, khoá/mở khoá.
//   GET   /admin/users?q=&role=&status=&page=&page_size=  -> { items, total, page, page_size, total_pages }
//   PATCH /admin/users/{id}/role    body { role: "member" | "admin" }
//   PATCH /admin/users/{id}/status  body { status: "active" | "locked" }

(() => {
  const ROLE_LABELS = { member: "Thành viên", admin: "Quản trị viên" };
  const PAGE_SIZE = 10;

  const tbody = document.getElementById("users-body");
  const searchInput = document.getElementById("users-search");
  const roleSelect = document.getElementById("users-role");
  const statusSelect = document.getElementById("users-status");

  let page = 1;
  let totalPages = 1;
  let users = []; // dữ liệu trang hiện tại, dùng để tra cứu khi bấm nút
  let requestId = 0; // bỏ qua kết quả cũ nếu người dùng gõ tìm kiếm liên tục

  async function loadUsers() {
    const currentRequest = ++requestId;
    ADMIN.tableMessage(tbody, 6, "Đang tải danh sách người dùng...");
    try {
      const data = await api.get("/admin/users", {
        q: searchInput.value.trim() || undefined,
        role: roleSelect.value || undefined,
        status: statusSelect.value || undefined,
        page,
        page_size: PAGE_SIZE,
      });
      if (currentRequest !== requestId) return;

      // Trang hiện tại vượt quá số trang (vd: vừa lọc) -> quay về trang cuối
      if (data.page > data.total_pages && data.total > 0) {
        page = data.total_pages;
        loadUsers();
        return;
      }
      users = data.items;
      totalPages = data.total_pages;
      renderUsers();
      ADMIN.updatePager("users", data);
    } catch (error) {
      if (currentRequest !== requestId) return;
      ADMIN.tableMessage(tbody, 6, error.message, "error");
      document.getElementById("users-pager").hidden = true;
    }
  }

  function initials(name) {
    return (name || "?").trim().split(/\s+/).slice(-2).map((word) => word[0]).join("").toUpperCase();
  }

  function renderUsers() {
    if (users.length === 0) {
      ADMIN.tableMessage(tbody, 6, "Không có người dùng phù hợp.");
      return;
    }
    tbody.innerHTML = users.map((user) => {
      const isSelf = String(user.id) === ADMIN.currentUserId;
      const isLocked = user.status === "locked";
      const name = user.full_name || user.name;
      const roleOptions = Object.entries(ROLE_LABELS)
        .map(([value, label]) => `<option value="${value}"${user.role === value ? " selected" : ""}>${label}</option>`)
        .join("");

      return `
        <tr class="${isLocked ? "is-locked" : ""}">
          <td>
            <div class="user-cell">
              <span class="avatar" aria-hidden="true">${escapeHtml(initials(name))}</span>
              <div>
                <strong>${escapeHtml(name)}</strong>${isSelf ? ' <span class="self-tag">Bạn</span>' : ""}
                <div class="muted">${escapeHtml(user.email)}</div>
              </div>
            </div>
          </td>
          <td>
            <label class="sr-only" for="role-${user.id}">Vai trò của ${escapeHtml(name)}</label>
            <select class="role-select" id="role-${user.id}" data-role-user="${user.id}"
              ${isSelf ? 'disabled title="Không thể tự đổi quyền của chính mình"' : ""}>${roleOptions}</select>
          </td>
          <td><span class="pill ${isLocked ? "pill-danger" : "pill-success"}">${isLocked ? "Đã khóa" : "Hoạt động"}</span></td>
          <td class="text-right">${Number(user.articles_count || 0).toLocaleString("vi-VN")}</td>
          <td class="nowrap">${new Date(user.created_at).toLocaleDateString("vi-VN")}</td>
          <td class="actions">
            <button class="btn btn-small ${isLocked ? "" : "btn-danger"}" type="button" data-lock-user="${user.id}"
              ${isSelf ? 'disabled title="Không thể tự khóa tài khoản của chính mình"' : ""}>
              ${isLocked ? "Mở khóa" : "Khóa"}
            </button>
          </td>
        </tr>`;
    }).join("");
  }

  function replaceUser(updated) {
    users = users.map((user) => (user.id === updated.id ? { ...user, ...updated } : user));
    renderUsers();
  }

  async function changeRole(select) {
    const user = users.find((item) => String(item.id) === select.dataset.roleUser);
    const newRole = select.value;
    const name = user.full_name || user.name;
    const confirmed = await ADMIN.confirm({
      title: "Đổi quyền người dùng?",
      message: newRole === "admin"
        ? `${name} sẽ trở thành Quản trị viên và có toàn quyền quản lý người dùng, chuyên mục, bình luận.`
        : `${name} sẽ bị gỡ quyền Quản trị viên và trở thành Thành viên.`,
      confirmText: "Đổi quyền",
      danger: newRole === "admin",
    });
    if (!confirmed) {
      select.value = user.role; // trả lại giá trị cũ
      return;
    }

    select.disabled = true;
    try {
      const updated = await api.patch(`/admin/users/${user.id}/role`, { role: newRole });
      replaceUser(updated);
      showToast(`Đã đổi quyền ${name} thành ${ROLE_LABELS[updated.role]}.`);
    } catch (error) {
      select.value = user.role;
      select.disabled = false;
      showToast(error.message, "error");
    }
  }

  async function toggleLock(button) {
    const user = users.find((item) => String(item.id) === button.dataset.lockUser);
    const name = user.full_name || user.name;
    const willLock = user.status !== "locked";
    const confirmed = await ADMIN.confirm({
      title: willLock ? "Khóa tài khoản?" : "Mở khóa tài khoản?",
      message: willLock
        ? `${name} (${user.email}) sẽ không thể đăng nhập cho đến khi được mở khóa.`
        : `${name} (${user.email}) sẽ có thể đăng nhập trở lại.`,
      confirmText: willLock ? "Khóa tài khoản" : "Mở khóa",
      danger: willLock,
    });
    if (!confirmed) return;

    await ADMIN.withBusy(button, async () => {
      try {
        const updated = await api.patch(`/admin/users/${user.id}/status`, { status: willLock ? "locked" : "active" });
        replaceUser(updated);
        showToast(willLock ? `Đã khóa tài khoản ${name}.` : `Đã mở khóa tài khoản ${name}.`);
      } catch (error) {
        showToast(error.message, "error");
      }
    });
  }

  // ---------- Sự kiện ----------
  tbody.addEventListener("change", (event) => {
    if (event.target.matches("[data-role-user]")) changeRole(event.target);
  });
  tbody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-lock-user]");
    if (button) toggleLock(button);
  });

  const resetAndLoad = () => {
    page = 1;
    loadUsers();
  };
  searchInput.addEventListener("input", ADMIN.debounce(resetAndLoad));
  roleSelect.addEventListener("change", resetAndLoad);
  statusSelect.addEventListener("change", resetAndLoad);
  document.getElementById("users-filter").addEventListener("submit", (event) => {
    event.preventDefault();
    resetAndLoad();
  });
  document.getElementById("users-prev").addEventListener("click", () => {
    if (page > 1) { page -= 1; loadUsers(); }
  });
  document.getElementById("users-next").addEventListener("click", () => {
    if (page < totalPages) { page += 1; loadUsers(); }
  });

  ADMIN.registerTab("users", { onShow: loadUsers });
})();
