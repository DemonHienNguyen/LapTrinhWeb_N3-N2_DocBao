// Lưu bài viết để đọc lại ("Tin đã lưu").
// Hiện lưu trên trình duyệt (localStorage) và tách riêng theo tài khoản đang đăng nhập.
// Nếu sau này backend có API lưu bài thì chỉ cần thay phần đọc/ghi trong file này.

const SAVED = (() => {
  const KEY_PREFIX = "baoz_saved_articles_v1";
  const MAX_ITEMS = 200;

  function storageKey() {
    const session = AUTH.getSession();
    const userId = session.status === "authenticated"
      ? String((session.payload || {}).sub ?? (session.payload || {}).id ?? "user")
      : "guest";
    return `${KEY_PREFIX}_${userId}`;
  }

  function read() {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey()) || "[]");
      return Array.isArray(parsed) ? parsed.filter((item) => item && (item.slug || item.id !== undefined)) : [];
    } catch {
      return [];
    }
  }

  function write(items) {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(items.slice(0, MAX_ITEMS)));
      return true;
    } catch {
      return false;
    }
  }

  function keyOf(article) {
    if (!article) return "";
    return article.slug ? `slug:${article.slug}` : `id:${article.id}`;
  }

  function normalize(article) {
    return {
      key: keyOf(article),
      id: article.id,
      slug: article.slug || "",
      title: article.title || "",
      summary: article.summary || "",
      thumbnail: article.thumbnail || "",
      category: article.category || { name: "", slug: "" },
      author: article.author || "",
      createdAt: article.createdAt || article.created_at || new Date().toISOString(),
      dateText: article.dateText || "",
      readTime: article.readTime || "",
      views: article.views ?? article.views_count ?? 0,
      savedAt: new Date().toISOString(),
    };
  }

  function list() {
    return read();
  }

  function count() {
    return read().length;
  }

  function has(article) {
    const key = keyOf(article);
    return Boolean(key) && read().some((item) => item.key === key);
  }

  // Trả về true nếu bài đang được lưu sau khi gọi (đã thêm mới), false nếu vừa bỏ lưu.
  function toggle(article) {
    const key = keyOf(article);
    if (!key) return false;
    const items = read();
    const index = items.findIndex((item) => item.key === key);
    if (index >= 0) {
      items.splice(index, 1);
      write(items);
      return false;
    }
    items.unshift(normalize(article));
    write(items);
    return true;
  }

  function remove(key) {
    const items = read().filter((item) => item.key !== key);
    write(items);
    return items;
  }

  function clear() {
    write([]);
  }

  return { list, count, has, toggle, remove, clear, normalize, keyOf };
})();
