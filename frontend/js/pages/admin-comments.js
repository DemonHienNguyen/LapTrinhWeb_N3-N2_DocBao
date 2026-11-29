// Tab "Bình luận": theo dõi và xoá bình luận vi phạm.
//
// Backend CHƯA có API bình luận cho admin. Định dạng frontend đang chờ:
//   GET    /admin/comments?q=&flagged=&page=&page_size=
//          -> { items: [{ id, content, created_at,
//                         user: { id, name, email },
//                         article: { id, title, slug },
//                         reports_count?, is_flagged? }],
//               total, page, page_size, total_pages }
//          (trả về mảng thường cũng được, frontend tự xử lý)
//   DELETE /admin/comments/{id}
//
// "Nghi vi phạm" = chứa từ trong BANNED_WORDS, chứa liên kết, có lượt báo cáo
// hoặc backend gắn is_flagged. Danh sách từ cấm chỉ để hỗ trợ admin soát nhanh;
// muốn chặn thật thì backend phải kiểm tra khi người dùng gửi bình luận.

(() => {
  const BANNED_WORDS = [
    "đm", "dm", "đmm", "dmm", "vcl", "vkl", "vl", "clm", "cc", "đéo", "địt", "lồn", "cặc", "buồi",
    "ngu", "óc chó", "thằng chó", "con chó", "mất dạy", "khốn nạn", "súc vật", "đồ rác",
    "lừa đảo", "scam", "cá độ", "nhà cái", "kiếm tiền online", "nhận quà miễn phí",
  ];
  const PAGE_SIZE = 20;
  const COLUMNS = 5;

  const tbody = document.getElementById("comments-body");
  const searchInput = document.getElementById("comments-search");
  const flaggedOnly = document.getElementById("comments-flagged-only");
  const checkAll = document.getElementById("comments-check-all");
  const bulkBar = document.getElementById("comments-bulk");
  const bulkButton = document.getElementById("comments-bulk-delete");

  const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Ranh giới từ hỗ trợ tiếng Việt có dấu: "ngu" khớp "đồ ngu" nhưng không khớp "người", "nguồn"
  const bannedPattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(${BANNED_WORDS.map((word) => escapeRegex(escapeHtml(word))).join("|")})(?![\\p{L}\\p{N}])`,
    "giu",
  );
  const linkPattern = /(https?:\/\/|www\.)\S+|\b[\w-]+\.(com|net|vn|xyz|top|info|io)\b/i;

  let page = 1;
  let totalPages = 1;
  let comments = [];
  const selected = new Set();
  let requestId = 0;

  // ---------- Phân tích vi phạm ----------
  function analyze(comment) {
    const reasons = [];
    const text = comment.content || "";
    const found = new Set();
    for (const match of escapeHtml(text).matchAll(bannedPattern)) found.add(match[1].toLowerCase());
    if (found.size) reasons.push(`Từ ngữ cấm: ${[...found].join(", ")}`);
    if (linkPattern.test(text)) reasons.push("Chứa liên kết");
    if (comment.reports_count > 0) reasons.push(`${comment.reports_count} lượt báo cáo`);
    if (comment.is_flagged && !reasons.length) reasons.push("Backend đánh dấu vi phạm");
    return reasons;
  }

  // Bôi đỏ từ cấm. Escape trước rồi mới chèn <mark> nên vẫn an toàn XSS.
  function highlight(text) {
    return escapeHtml(text).replace(bannedPattern, "<mark>$1</mark>");
  }

  // ---------- Tải dữ liệu ----------
  async function loadComments() {
    const currentRequest = ++requestId;
    ADMIN.tableMessage(tbody, COLUMNS, "Đang tải bình luận...");
    try {
      const data = await api.get("/admin/comments", {
        q: searchInput.value.trim() || undefined,
        flagged: flaggedOnly.checked ? true : undefined,
        page,
        page_size: PAGE_SIZE,
      });
      if (currentRequest !== requestId) return;

      const normalized = Array.isArray(data)
        ? { items: data, total: data.length, page: 1, total_pages: 1 }
        : data;
      comments = normalized.items.map((comment) => ({ ...comment, reasons: analyze(comment) }));
      totalPages = normalized.total_pages || 1;
      selected.clear();
      renderComments();
      ADMIN.updatePager("comments", { ...normalized, total_pages: totalPages });
    } catch (error) {
      if (currentRequest !== requestId) return;
      const message = error.status === 404 || error.status === 405
        ? "Backend chưa có API GET /api/admin/comments. Xem ghi chú đầu file js/pages/admin-comments.js để biết định dạng cần trả về."
        : error.message;
      ADMIN.tableMessage(tbody, COLUMNS, message, "error");
      document.getElementById("comments-pager").hidden = true;
      comments = [];
      updateBulkBar();
    }
  }

  function visibleComments() {
    const keyword = searchInput.value.trim().toLowerCase();
    return comments.filter((comment) => {
      if (flaggedOnly.checked && comment.reasons.length === 0) return false;
      if (!keyword) return true;
      const user = comment.user || {};
      const article = comment.article || {};
      return [comment.content, user.name, user.email, article.title]
        .some((value) => (value || "").toLowerCase().includes(keyword));
    });
  }

  function renderComments() {
    const list = visibleComments();
    if (list.length === 0) {
      const message = comments.length === 0
        ? "Chưa có bình luận nào."
        : "Không có bình luận nghi vi phạm trên trang này. Bỏ chọn bộ lọc để xem tất cả.";
      ADMIN.tableMessage(tbody, COLUMNS, message);
      updateBulkBar();
      return;
    }

    tbody.innerHTML = list.map((comment) => {
      const user = comment.user || {};
      const article = comment.article || {};
      const flagged = comment.reasons.length > 0;
      const userName = user.name || user.full_name || comment.user_name || `Người dùng #${comment.user_id ?? "?"}`;
      const articleTitle = article.title || comment.article_title || `Bài #${comment.article_id ?? "?"}`;
      const articleId = article.id ?? comment.article_id;

      return `
        <tr class="${flagged ? "is-flagged" : ""}">
          <td class="col-check">
            <input type="checkbox" data-select-comment="${comment.id}" ${selected.has(comment.id) ? "checked" : ""}
              aria-label="Chọn bình luận #${comment.id}">
          </td>
          <td class="comment-cell">
            <div class="comment-meta">
              <strong>${escapeHtml(userName)}</strong>
              ${user.email ? `<span class="muted">${escapeHtml(user.email)}</span>` : ""}
            </div>
            <p class="comment-text">${highlight(comment.content || "")}</p>
            ${flagged ? `<div class="flag-list">${comment.reasons.map((reason) =>
              `<span class="pill pill-danger">${escapeHtml(reason)}</span>`).join("")}</div>` : ""}
          </td>
          <td class="article-cell">
            ${articleId !== undefined
              ? `<a href="article.html?id=${encodeURIComponent(articleId)}" target="_blank" rel="noopener">${escapeHtml(articleTitle)}</a>`
              : escapeHtml(articleTitle)}
          </td>
          <td class="nowrap">${comment.created_at ? formatDateTime(comment.created_at) : "—"}</td>
          <td class="actions">
            <button class="btn btn-small btn-danger" type="button" data-delete-comment="${comment.id}">Xóa</button>
          </td>
        </tr>`;
    }).join("");
    updateBulkBar();
  }

  // ---------- Chọn nhiều ----------
  function updateBulkBar() {
    const visibleIds = visibleComments().map((comment) => comment.id);
    // Bỏ chọn những dòng đã bị ẩn bởi bộ lọc
    [...selected].forEach((id) => { if (!visibleIds.includes(id)) selected.delete(id); });

    bulkBar.hidden = selected.size === 0;
    document.getElementById("comments-bulk-count").textContent = `Đã chọn ${selected.size} bình luận`;
    checkAll.disabled = visibleIds.length === 0;
    checkAll.checked = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
    checkAll.indeterminate = selected.size > 0 && !checkAll.checked;
  }

  // ---------- Xoá ----------
  async function deleteComments(ids) {
    const results = await Promise.allSettled(ids.map((id) => api.delete(`/admin/comments/${id}`)));
    const failed = results.filter((result) => result.status === "rejected");
    const deleted = ids.length - failed.length;
    if (deleted) showToast(`Đã xóa ${deleted} bình luận.`);
    if (failed.length) showToast(`${failed.length} bình luận xóa thất bại: ${failed[0].reason.message}`, "error");
    await loadComments();
  }

  async function deleteOne(id, button) {
    const comment = comments.find((item) => item.id === id);
    const preview = (comment.content || "").slice(0, 120);
    const confirmed = await ADMIN.confirm({
      title: "Xóa bình luận?",
      message: `"${preview}${comment.content.length > 120 ? "..." : ""}" sẽ bị xóa vĩnh viễn.`,
      confirmText: "Xóa bình luận",
      danger: true,
    });
    if (!confirmed) return;
    await ADMIN.withBusy(button, () => deleteComments([id]));
  }

  async function deleteSelected() {
    const ids = [...selected];
    const confirmed = await ADMIN.confirm({
      title: `Xóa ${ids.length} bình luận?`,
      message: "Các bình luận đã chọn sẽ bị xóa vĩnh viễn. Thao tác này không thể hoàn tác.",
      confirmText: `Xóa ${ids.length} bình luận`,
      danger: true,
    });
    if (!confirmed) return;
    await ADMIN.withBusy(bulkButton, () => deleteComments(ids));
  }

  // ---------- Sự kiện ----------
  tbody.addEventListener("change", (event) => {
    const box = event.target.closest("[data-select-comment]");
    if (!box) return;
    const id = Number(box.dataset.selectComment);
    if (box.checked) selected.add(id);
    else selected.delete(id);
    updateBulkBar();
  });
  tbody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-delete-comment]");
    if (button) deleteOne(Number(button.dataset.deleteComment), button);
  });
  checkAll.addEventListener("change", () => {
    visibleComments().forEach((comment) => {
      if (checkAll.checked) selected.add(comment.id);
      else selected.delete(comment.id);
    });
    renderComments();
  });
  bulkButton.addEventListener("click", deleteSelected);

  const resetAndLoad = () => {
    page = 1;
    loadComments();
  };
  searchInput.addEventListener("input", ADMIN.debounce(resetAndLoad));
  flaggedOnly.addEventListener("change", resetAndLoad);
  document.getElementById("comments-filter").addEventListener("submit", (event) => {
    event.preventDefault();
    resetAndLoad();
  });
  document.getElementById("comments-prev").addEventListener("click", () => {
    if (page > 1) { page -= 1; loadComments(); }
  });
  document.getElementById("comments-next").addEventListener("click", () => {
    if (page < totalPages) { page += 1; loadComments(); }
  });

  ADMIN.registerTab("comments", { onShow: loadComments });
})();
