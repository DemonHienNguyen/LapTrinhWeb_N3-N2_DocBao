from datetime import datetime
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ArticleAuthorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    avatar_url: str | None = None


class ArticleCategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str


class ArticleTagOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str


class ArticleSummaryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    slug: str
    summary: str | None = None
    thumbnail_url: str | None = None
    views_count: int
    is_featured: bool
    created_at: datetime
    author: ArticleAuthorOut
    category: ArticleCategoryOut
    tags: list[ArticleTagOut] = []


class ArticleListOut(BaseModel):
    items: list[ArticleSummaryOut]
    total: int
    page: int
    limit: int
    total_pages: int


class ArticleImageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    image_url: str
    caption: str | None = None


class ArticleDetailOut(ArticleSummaryOut):
    content: str
    status: str
    updated_at: datetime
    images: list[ArticleImageOut] = []
    related_articles: list[ArticleSummaryOut] = []


class ArticleWriteRequest(BaseModel):
    """Body dùng chung cho POST /api/articles và PUT /api/articles/{id}.

    `sapo` là tên field phía frontend, được gộp vào `summary` của database.
    `status`: `draft` = lưu nháp (không gửi duyệt), `pending` = gửi duyệt. Bỏ trống thì
    server tự quyết định theo role (admin -> published, member -> pending).
    """

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    title: str = Field(min_length=1, max_length=255)
    sapo: str | None = Field(default=None, max_length=2000)
    summary: str | None = Field(default=None, max_length=2000)
    content: str = Field(min_length=1)
    category_id: int
    thumbnail_url: str | None = Field(default=None, max_length=500)
    tags: list[str] = Field(default_factory=list, max_length=10)
    author_id: int | None = None
    status: Literal["draft", "pending"] | None = Field(
        default=None, description="draft = lưu nháp (không gửi duyệt), pending = gửi duyệt"
    )

    @field_validator("title")
    @classmethod
    def _validate_title(cls, value: str) -> str:
        title = " ".join(value.split())
        if not title:
            raise ValueError("Tiêu đề không được để trống")
        return title

    @field_validator("thumbnail_url")
    @classmethod
    def _validate_thumbnail_url(cls, value: str | None) -> str | None:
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

    @field_validator("tags")
    @classmethod
    def _normalize_tags(cls, value: list[str]) -> list[str]:
        return [tag.strip().lstrip("#").strip() for tag in value]

    @model_validator(mode="after")
    def _merge_sapo_into_summary(self):
        if self.summary is None and self.sapo is not None:
            self.summary = self.sapo
        return self
