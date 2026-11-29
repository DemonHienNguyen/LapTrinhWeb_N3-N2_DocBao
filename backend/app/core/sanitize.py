"""Làm sạch dữ liệu người dùng gửi lên bằng bleach để chống XSS.

Nội dung bài viết do trình soạn thảo (Quill) tạo ra nên cần giữ các thẻ định dạng,
nhưng phải loại bỏ <script>, <iframe>, thuộc tính sự kiện (onclick, onerror...) và
các URL nguy hiểm (javascript:, data:...). Tiêu đề/sapo là văn bản thuần nên bỏ hết thẻ.
"""
import bleach

# Các thẻ Quill và định dạng bài báo thường dùng
ALLOWED_TAGS = [
    "p", "br", "hr", "div", "span",
    "strong", "b", "em", "i", "u", "s", "strike", "sub", "sup", "mark",
    "h1", "h2", "h3", "h4", "blockquote", "pre", "code",
    "ul", "ol", "li", "a", "img", "figure", "figcaption",
    "table", "thead", "tbody", "tr", "th", "td",
]

ALLOWED_ATTRIBUTES = {
    "*": ["class"],
    "a": ["href", "title", "target", "rel"],
    "img": ["src", "alt", "title", "width", "height"],
    "th": ["colspan", "rowspan"],
    "td": ["colspan", "rowspan"],
}

ALLOWED_PROTOCOLS = ["http", "https", "mailto"]


def clean_html(value: str | None) -> str:
    """Loại bỏ mọi thẻ/thuộc tính không nằm trong danh sách cho phép."""
    if not value:
        return ""
    return bleach.clean(
        value,
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRIBUTES,
        protocols=ALLOWED_PROTOCOLS,
        strip=True,
        strip_comments=True,
    )


def clean_text(value: str | None) -> str | None:
    """Bỏ toàn bộ HTML của một trường văn bản thuần (tiêu đề, sapo)."""
    if value is None:
        return None
    cleaned = bleach.clean(
        value,
        tags=[],
        attributes={},
        strip=True,
        strip_comments=True,
    ).strip()
    return cleaned or None


def html_has_content(value: str) -> bool:
    """True nếu HTML còn chữ hoặc ít nhất một ảnh sau khi làm sạch."""
    if not value:
        return False
    text = bleach.clean(value, tags=[], attributes={}, strip=True).strip()
    return bool(text) or "<img" in value.lower()
