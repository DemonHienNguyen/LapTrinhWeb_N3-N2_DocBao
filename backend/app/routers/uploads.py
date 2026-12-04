
from __future__ import annotations

import io
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from PIL import Image

from app.core.security import get_optional_user

# Thư mục ẩn (.uploads): Live Server bỏ qua các thư mục bắt đầu bằng dấu chấm,
# nên upload ảnh không làm trang đang sửa tự tải lại.
UPLOAD_DIR = Path(__file__).resolve().parents[2] / ".uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_FILE_SIZE = 5 * 1024 * 1024  # 5 MB
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
EXTENSION_BY_FORMAT = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}
CONTENT_TYPE_BY_FORMAT = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}

MAX_DIMENSION = 1600
JPEG_QUALITY = 85
WEBP_QUALITY = 85


def _validate_and_process(data: bytes) -> tuple[bytes, str, str]:
    """Kiểm tra ảnh"""
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File r?ng.")
    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Dung lượng vượt quá 5MB.",
        )

    try:
        image = Image.open(io.BytesIO(data))
        image.load()  
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ảnh không hợp lệ hoặc bị hỏng",
        )

    fmt = (image.format or "").upper()
    if fmt not in ALLOWED_FORMATS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Chỉ chấp nhận ảnh: JPG, JPEG, PNG, WEBP.",
        )

    if fmt == "JPEG" and image.mode not in ("RGB", "L"):
        image = image.convert("RGB")
    elif fmt == "WEBP" and image.mode not in ("RGB", "RGBA", "L"):
        image = image.convert("RGB")

    if image.width > MAX_DIMENSION or image.height > MAX_DIMENSION:
        image.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.LANCZOS)

    output = io.BytesIO()
    save_kwargs = {"format": fmt, "optimize": True}
    if fmt == "JPEG":
        save_kwargs["quality"] = JPEG_QUALITY
    elif fmt == "WEBP":
        save_kwargs["quality"] = WEBP_QUALITY
    image.save(output, **save_kwargs)
    processed = output.getvalue()

    if len(processed) >= len(data):
        processed = data

    return processed, fmt, CONTENT_TYPE_BY_FORMAT[fmt]


router = APIRouter(tags=["Upload"])


def save_uploaded_image(data: bytes) -> dict:
    """Kiểm tra, nén và ghi ảnh vào thư mục uploads; trả về URL công khai.

    Dùng chung cho API upload và API ảnh đại diện.
    """
    processed, fmt, _ = _validate_and_process(data)

    filename = f"{uuid.uuid4().hex}{EXTENSION_BY_FORMAT[fmt]}"
    destination = UPLOAD_DIR / filename
    destination.write_bytes(processed)

    return {
        "url": f"/uploads/{filename}",
        "filename": filename,
        "format": fmt.lower(),
        "size": len(processed),
    }


async def _handle_upload(file: UploadFile, user: Optional[object]) -> dict:
    return save_uploaded_image(await file.read())


@router.post("/upload")
async def upload_image(
    file: UploadFile = File(...),
    user=Depends(get_optional_user),
):
    return await _handle_upload(file, user)


@router.post("/uploads")
async def upload_image_alias(
    file: UploadFile = File(...),
    user=Depends(get_optional_user),
):
    return await _handle_upload(file, user)
