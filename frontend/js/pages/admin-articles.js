// Tab "Bài viết": duyệt / từ chối / xoá bài viết do thành viên gửi lên.
//
// API dùng: GET   /admin/articles?status=&q=&page=&page_size=
//                      -> { items, total, page, page_size, total_pages }
//           PATCH /admin/articles/{id}/approve
//           PATCH /admin/articles/{id}/reject   { reason }
//           DELETE /admin/articles/{id}
// (Bản nháp "draft" là việc riêng của tác giả nên không hiện ở danh sách kiểm duyệt.)

(() => {
  const PAGE_SIZE = 10;
  const COLUMNS = 6;
  const STATUS = {
    pending: { label: "Chờ duyệt", className: "status-pending" },
    published: { label: "Đã duyệt", className: "status-published" },
    rejected: { label: "Từ chối", className: "status-rejected" },
  };

  const tbody = document.getElementById("articles-body");
  if (!tbody) return;

  const searchInput = document.getElementById("articles-search");
  const statusSelect = document.getElementById("articles-status");
  const pager = document.getElementById("articles-pager");

  let page = 1;
  let totalPages = 1;
  let requestId = 0;

  // Ảnh có thể là "/uploads/..." -> ghép với origin của backend
  function mediaUrl(url) {
    if (!url) return "";
    if (/^(https?:|data:image\/)/i.test(url)) return url;
    try {
      return new URL(url, new URL(CONFIG.API_BASE_URL).origin + "/").href;
    } catch {
      return url;
    }
  }

  function statusBadge(status) {
    const info = STATUS[status] || { label: status || "—", className: "" };
    return `<span class="status-badge ${info.className}">${escapeHtml(info.label)}</span>`;
  }

  function rowHtml(article) {
    const author = article.author || {};
    const category = article.category || {};
    const thumb = article.thumbnail_url
      ? `<img class="admin-article-thumb" src="${escapeHtml(mediaUrl(article.thumbnail_url))}" alt="" loading="lazy">`
      : "";
    const viewUrl = article.slug
      ? `article.html?slug=${encodeURIComponent(article.slug)}`
      : `article.html?id=${encodeURIComponent(article.id)}`;
    const actions = [];

    if (article.status !== "published") {
      actions.push(`<button class="btn btn-small btn-primary" type="button" data-approve="${article.id}">Duyệt</button>`);
    } else {
      actions.push(`<a class="btn btn-small" href="${viewUrl}" target="_blank" rel="noopener">Xem</a>`);
    }
    actions.push(`<a class="btn btn-small" href="editor.html?id=${encodeURIComponent(article.id)}">Sửa</a>`);
    actions.push(`<button class="btn btn-small btn-danger" type="button" data-reject="${article.id}">${article.status === "published" ? "Gỡ bài" : "Từ chối"}</button>`);
    actions.push(`<button class="btn btn-small btn-danger" type="button" data-delete-article="${article.id}">Xóa</button>`);

    return `
      <tr data-row-id="${article.id}" data-row-status="${escapeHtml(article.status || "")}">
        <td class="article-cell">
          <div class="admin-article-cell">
            ${thumb}
            <a href="${viewUrl}" target="_blank" rel="noopener">${escapeHtml(article.title || "")}</a>
          </div>
        </td>
        <td class="nowrap">${escapeHtml(author.full_name || author.name || "—")}</td>
        <td>${escapeHtml(category.name || "—")}</td>
        <td class="nowrap">${article.created_at ? formatDateTime(article.created_at) : "—"}</td>
        <td>
          ${statusBadge(article.status)}
          ${article.rejection_reason ? `<p class="muted admin-reject-reason">${escapeHtml(article.rejection_reason)}</p>` : ""}
        </td>
        <td class="actions">${actions.join("")}</td>
      </tr>`;
  }

  async function loadArticles() {
    const current = ++requestId;
    ADMIN.tableMessage(tbody, COLUMNS, "Đang tải bài viết...");
    try {
      const data = await api.get("/admin/articles", {
        q: searchInput.value.trim() || undefined,
        status: statusSelect.value || undefined,
        page,
        page_size: PAGE_SIZE,
      });
      if (current !== requestId) return;

      const normalized = Array.isArray(data)
        ? { items: data, total: data.length, page: 1, total_pages: 1 }
        : data;
      const items = normalized.items || [];
      totalPages = normalized.total_pages || 1;

      if (items.length === 0) {
        ADMIN.tableMessage(tbody, COLUMNS, statusSelect.value === "pending"
          ? "Không có bài viết nào đang chờ duyệt."
          : "Không có bài viết nào phù hợp bộ lọc.");
      } else {
        tbody.innerHTML = items.map(rowHtml).join("");
      }
      ADMIN.updatePager("articles", { ...normalized, total_pages: totalPages });
    } catch (error) {
      if (current !== requestId) return;
      const message = error.status === 404 || error.status === 405
        ? "Backend chưa có API GET /api/admin/articles."
        : error.message;
      ADMIN.tableMessage(tbody, COLUMNS, message, "error");
      pager.hidden = true;
    }
  }

  async function approve(id, button) {
    await ADMIN.withBusy(button, async () => {
      try {
        await api.patch(`/admin/articles/${id}/approve`);
        showToast("Đã duyệt bài viết.");
        await loadArticles();
      } catch (error) {
        showToast(`Duyệt bài thất bại: ${error.message}`, "error");
      }
    });
  }

  async function reject(id, button) {
    const row = tbody.querySelector(`[data-row-id="${CSS.escape(String(id))}"]`);
    const title = row ? row.querySelector(".admin-article-cell a").textContent.trim() : `bài #${id}`;
    const isPublished = Boolean(row) && row.dataset.rowStatus === "published";
    const reason = await ADMIN.promptText({
      title: isPublished ? "Gỡ bài viết khỏi trang tin" : "Từ chối bài viết",
      message: isPublished
        ? `"${title}" sẽ bị gỡ khỏi trang tin và chuyển về trạng thái Từ chối để tác giả sửa lại.`
        : `"${title}" sẽ chuyển về trạng thái Từ chối và tác giả sẽ đọc được lý do bên dưới.`,
      placeholder: "VD: Thông tin chưa được kiểm chứng, cần bổ sung nguồn...",
      confirmText: isPublished ? "Gỡ bài" : "Từ chối bài",
      danger: true,
      requiredMessage: "Cần nhập lý do từ chối để tác giả biết cần sửa gì.",
    });
    if (reason === null) return;
    await ADMIN.withBusy(button, async () => {
      try {
        await api.patch(`/admin/articles/${id}/reject`, { reason });
        showToast(isPublished ? "Đã gỡ bài khỏi trang tin." : "Đã từ chối bài viết.");
        await loadArticles();
      } catch (error) {
        showToast(`Từ chối bài thất bại: ${error.message}`, "error");
      }
    });
  }

  async function remove(id, button) {
    const row = tbody.querySelector(`[data-row-id="${CSS.escape(String(id))}"]`);
    const title = row ? row.querySelector(".admin-article-cell a").textContent.trim() : `bài #${id}`;
    const confirmed = await ADMIN.confirm({
      title: "Xóa bài viết?",
      message: `"${title}" sẽ bị xóa vĩnh viễn kèm bình luận và ảnh của bài. Thao tác không thể hoàn tác.`,
      confirmText: "Xóa bài viết",
      danger: true,
    });
    if (!confirmed) return;
    await ADMIN.withBusy(button, async () => {
      try {
        await api.delete(`/admin/articles/${id}`);
        showToast("Đã xóa bài viết.");
        if (tbody.querySelectorAll("tr[data-row-id]").length === 1 && page > 1) page -= 1;
        await loadArticles();
      } catch (error) {
        showToast(`Xóa bài thất bại: ${error.message}`, "error");
      }
    });
  }

  tbody.addEventListener("click", (event) => {
    const approveButton = event.target.closest("[data-approve]");
    if (approveButton) return approve(approveButton.dataset.approve, approveButton);
    const rejectButton = event.target.closest("[data-reject]");
    if (rejectButton) return reject(rejectButton.dataset.reject, rejectButton);
    const deleteButton = event.target.closest("[data-delete-article]");
    if (deleteButton) return remove(deleteButton.dataset.deleteArticle, deleteButton);
  });

  const resetAndLoad = () => {
    page = 1;
    loadArticles();
  };
  searchInput.addEventListener("input", ADMIN.debounce(resetAndLoad));
  statusSelect.addEventListener("change", resetAndLoad);
  document.getElementById("articles-filter").addEventListener("submit", (event) => {
    event.preventDefault();
    resetAndLoad();
  });
  document.getElementById("articles-prev").addEventListener("click", () => {
    if (page > 1) { page -= 1; loadArticles(); }
  });
  document.getElementById("articles-next").addEventListener("click", () => {
    if (page < totalPages) { page += 1; loadArticles(); }
  });

  ADMIN.registerTab("articles", { onShow: loadArticles });
})();
