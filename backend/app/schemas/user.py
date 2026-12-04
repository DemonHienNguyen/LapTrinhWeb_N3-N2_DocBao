from datetime import datetime
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.schemas.article import ArticleAuthorOut, ArticleCategoryOut, ArticleTagOut


class UserAdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    full_name: str
    email: EmailStr
    avatar_url: str | None = None
    role: Literal["member", "admin"]
    status: Literal["active", "locked"]
    articles_count: int = 0
    created_at: datetime


class UserAdminListResponse(BaseModel):
    items: list[UserAdminOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class UpdateUserRoleRequest(BaseModel):
    role: Literal["member", "admin"]


class UpdateUserStatusRequest(BaseModel):
    status: Literal["active", "locked"]


class UpdateUserAdminRequest(BaseModel):
    role: Literal["member", "admin"] | None = None
    status: Literal["active", "locked"] | None = None


class UserProfileOut(BaseModel):
    """Hồ sơ tài khoản đang đăng nhập (trả cả `name` cho frontend cũ)."""

    id: int
    full_name: str
    name: str
    email: EmailStr
    role: str
    status: str
    avatar_url: str | None = None
    created_at: datetime


class UserProfileUpdate(BaseModel):
    """Body cho PUT/PATCH /api/users/me. Field không gửi lên thì giữ nguyên."""

    full_name: str | None = Field(default=None, max_length=100)
    avatar_url: str | None = Field(default=None, max_length=500)

    @field_validator("full_name")
    @classmethod
    def _normalize_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        name = " ".join(value.split())
        if len(name) < 2:
            raise ValueError("Họ và tên phải có ít nhất 2 ký tự")
        return name

    @field_validator("avatar_url")
    @classmethod
    def _validate_avatar_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        url = value.strip()
        if not url:
            return None
        if url.startswith("/"):
            return url
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("Ảnh đại diện phải là URL http/https hoặc đường dẫn /uploads/...")
        return url


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str | None = None

    @model_validator(mode="after")
    def _check_confirm(self):
        if self.confirm_password is not None and self.confirm_password != self.new_password:
            raise ValueError("Mật khẩu xác nhận không khớp")
        return self


class MyArticleOut(BaseModel):
    """Bài viết của chính người dùng (mọi trạng thái duyệt)."""

    id: int
    title: str
    slug: str
    summary: str | None = None
    content: str
    thumbnail_url: str | None = None
    status: str
    rejection_reason: str | None = None
    views_count: int
    is_featured: bool
    created_at: datetime
    updated_at: datetime
    category: ArticleCategoryOut
    author: ArticleAuthorOut
    tags: list[ArticleTagOut] = []


class MyArticleListOut(BaseModel):
    items: list[MyArticleOut]
    total: int
    page: int
    limit: int
