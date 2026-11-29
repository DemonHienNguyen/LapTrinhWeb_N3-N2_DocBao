import re
import unicodedata


def slugify(text: str) -> str:
    """Chuyển chuỗi tiếng Việt thành slug URL-friendly.
    Ví dụ: 'Thời sự 24h & Đời sống' -> 'thoi-su-24h-doi-song'
    """
    if not text:
        return ""
    # Chuyển ký tự Đ/đ trước khi decompose Unicode
    text = text.replace("đ", "d").replace("Đ", "d")
    # Decompose NFD để tách các dấu thanh, dấu mũ
    text = unicodedata.normalize("NFKD", text)
    # Loại bỏ các ký tự kết hợp (combining marks / dấu)
    text = "".join(c for c in text if not unicodedata.combining(c))
    # Chuyển về chữ thường
    text = text.lower()
    # Thay thế các ký tự không phải chữ cái và số bằng dấu gạch ngang
    text = re.sub(r"[^a-z0-9]+", "-", text)
    # Xóa dấu gạch ngang ở đầu và cuối
    return text.strip("-")
