from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.article import ArticleAuthorOut, ArticleCategoryOut, ArticleTagOut

ArticleStatus = Literal["pending", "published", "rejected"]


class AdminArticleItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    slug: str
    summary: str | None = None
    thumbnail_url: str | None = None
    status: ArticleStatus
    is_featured: bool
    views_count: int
    rejection_reason: str | None = None
    created_at: datetime
    updated_at: datetime
    author: ArticleAuthorOut
    category: ArticleCategoryOut
    tags: list[ArticleTagOut] = []


class AdminArticleDetail(AdminArticleItem):
    content: str


class AdminArticleListResponse(BaseModel):
    items: list[AdminArticleItem]
    total: int
    page: int
    page_size: int
    total_pages: int


class AdminArticleRejectRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=500)

    @field_validator("reason")
    @classmethod
    def _normalize_reason(cls, value: str) -> str:
        reason = " ".join(value.split())
        if not reason:
            raise ValueError("Lý do từ chối không được để trống")
        return reason


class AdminArticleFeaturedRequest(BaseModel):
    is_featured: bool


class AdminCommentUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    avatar_url: str | None = None


class AdminCommentArticleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    slug: str
    status: str


class AdminCommentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    content: str
    created_at: datetime
    user: AdminCommentUserOut
    article: AdminCommentArticleOut


class AdminCommentListResponse(BaseModel):
    items: list[AdminCommentItem]
    total: int
    page: int
    page_size: int
    total_pages: int
