// Tab "Chuyên mục": CRUD chuyên mục.
//   GET    /admin/categories        -> [{ id, name, slug, description, articles_count }]
//   POST   /admin/categories        body { name, slug?, description? }
//   PUT    /admin/categories/{id}   body { name, slug?, description? }
//   DELETE /admin/categories/{id}   -> 400 nếu chuyên mục còn bài viết

(() => {
  const form = document.getElementById("category-form");
  const tbody = document.getElementById("categories-body");
  const searchInput = document.getElementById("categories-search");
  const submitButton = document.getElementById("category-submit");
  const cancelButton = document.getElementById("category-cancel");
  const alertBox = document.getElementById("category-alert");

  let categories = [];
  let editingId = null; // null = đang thêm mới

  async function loadCategories() {
    ADMIN.tableMessage(tbody, 3, "Đang tải chuyên mục...");
    try {
      categories = await api.get("/admin/categories");
      renderCategories();
    } catch (error) {
      ADMIN.tableMessage(tbody, 3, error.message, "error");
    }
  }

  function renderCategories() {
    const keyword = searchInput.value.trim().toLowerCase();
    const list = categories.filter((category) => !keyword ||
      category.name.toLowerCase().includes(keyword) || category.slug.toLowerCase().includes(keyword));

    if (list.length === 0) {
      ADMIN.tableMessage(tbody, 3, keyword ? "Không có chuyên mục phù hợp." : "Chưa có chuyên mục nào. Hãy thêm ở form bên cạnh.");
      return;
    }
    tbody.innerHTML = list.map((category) => {
      const count = category.articles_count || 0;
      return `
        <tr class="${category.id === editingId ? "is-editing" : ""}">
          <td>
            <strong>${escapeHtml(category.name)}</strong>
            <div class="muted mono">/${escapeHtml(category.slug)}</div>
            ${category.description ? `<div class="muted clamp-2">${escapeHtml(category.description)}</div>` : ""}
          </td>
          <td class="text-right"><span class="count-pill${count ? "" : " is-zero"}">${count.toLocaleString("vi-VN")}</span></td>
          <td class="actions">
            <button class="btn btn-small" type="button" data-edit-category="${category.id}">Sửa</button>
            <button class="btn btn-small btn-danger" type="button" data-delete-category="${category.id}">Xóa</button>
          </td>
        </tr>`;
    }).join("");
  }

  // ---------- Thông báo lỗi nổi bật (khi xóa thất bại) ----------
  function showAlert(title, message) {
    document.getElementById("category-alert-title").textContent = title;
    document.getElementById("category-alert-text").textContent = message;
    alertBox.hidden = false;
    alertBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function hideAlert() {
    alertBox.hidden = true;
  }
  document.getElementById("category-alert-close").addEventListener("click", hideAlert);

  // ---------- Thêm / Sửa ----------
  function setNameError(message) {
    document.getElementById("category-name-error").textContent = message;
    form.name.classList.toggle("has-error", Boolean(message));
    if (message) form.name.setAttribute("aria-invalid", "true");
    else form.name.removeAttribute("aria-invalid");
  }

  form.name.addEventListener("input", () => setNameError(""));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = form.name.value.trim();
    if (!name) {
      setNameError("Vui lòng nhập tên chuyên mục.");
      form.name.focus();
      return;
    }
    const duplicate = categories.find((category) =>
      category.id !== editingId && category.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      setNameError("Tên chuyên mục đã tồn tại.");
      form.name.focus();
      return;
    }

    const original = categories.find((category) => category.id === editingId);
    let slug = form.slug.value.trim() || null;
    // Đổi tên nhưng không đụng tới slug cũ -> gửi null để backend tự sinh slug theo tên mới
    if (original && slug === original.slug && name !== original.name) slug = null;

    const data = {
      name,
      slug,
      description: form.description.value.trim() || null,
    };

    await ADMIN.withBusy(submitButton, async () => {
      try {
        if (editingId === null) {
          const created = await api.post("/admin/categories", data);
          showToast(`Đã thêm chuyên mục "${created.name}".`);
        } else {
          const updated = await api.put(`/admin/categories/${editingId}`, data);
          showToast(`Đã cập nhật chuyên mục "${updated.name}".`);
        }
        resetForm();
        hideAlert();
        await loadCategories();
      } catch (error) {
        // Lỗi trùng tên từ backend -> hiện ngay dưới ô nhập
        if (error.status === 400 && /tên/i.test(error.message)) setNameError(error.message);
        else showToast(error.message, "error");
      }
    });
  });

  function startEdit(id) {
    const category = categories.find((item) => item.id === id);
    if (!category) return;
    editingId = id;
    form.name.value = category.name;
    form.slug.value = category.slug;
    form.description.value = category.description || "";
    setNameError("");
    document.getElementById("category-form-title").textContent = `Sửa chuyên mục #${id}`;
    submitButton.textContent = "Lưu thay đổi";
    cancelButton.hidden = false;
    renderCategories();
    form.name.focus();
  }

  function resetForm() {
    editingId = null;
    form.reset();
    setNameError("");
    document.getElementById("category-form-title").textContent = "Thêm chuyên mục";
    submitButton.textContent = "Thêm";
    cancelButton.hidden = true;
    renderCategories();
  }
  cancelButton.addEventListener("click", resetForm);

  // ---------- Xoá ----------
  async function deleteCategory(id, button) {
    const category = categories.find((item) => item.id === id);
    if (!category) return;
    const count = category.articles_count || 0;

    // Đã biết chuyên mục còn bài -> báo lỗi ngay, không cần gọi API
    if (count > 0) {
      showAlert(
        `Không thể xóa chuyên mục "${category.name}"`,
        `Chuyên mục đang có ${count} bài viết. Hãy chuyển các bài viết sang chuyên mục khác (hoặc xóa chúng) trước khi xóa chuyên mục này.`,
      );
      return;
    }

    const confirmed = await ADMIN.confirm({
      title: "Xóa chuyên mục?",
      message: `Chuyên mục "${category.name}" sẽ bị xóa vĩnh viễn. Thao tác này không thể hoàn tác.`,
      confirmText: "Xóa chuyên mục",
      danger: true,
    });
    if (!confirmed) return;

    await ADMIN.withBusy(button, async () => {
      try {
        await api.delete(`/admin/categories/${id}`);
        hideAlert();
        showToast(`Đã xóa chuyên mục "${category.name}".`);
        if (editingId === id) resetForm();
        await loadCategories();
      } catch (error) {
        // Backend chặn (vd: vừa có bài mới được gán vào chuyên mục) -> hiện lỗi nổi bật
        if (error.status === 400 || error.status === 409) {
          showAlert(`Không thể xóa chuyên mục "${category.name}"`, error.message);
          loadCategories(); // cập nhật lại số bài
        } else {
          showToast(error.message, "error");
        }
      }
    });
  }

  // ---------- Sự kiện ----------
  tbody.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-edit-category]");
    if (editButton) {
      startEdit(Number(editButton.dataset.editCategory));
      return;
    }
    const deleteButton = event.target.closest("[data-delete-category]");
    if (deleteButton) deleteCategory(Number(deleteButton.dataset.deleteCategory), deleteButton);
  });
  searchInput.addEventListener("input", renderCategories);

  ADMIN.registerTab("categories", { onShow: loadCategories });
})();
