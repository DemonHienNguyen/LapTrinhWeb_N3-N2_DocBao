import math

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.sanitize import clean_html, clean_text, html_has_content
from app.core.security import require_member
from app.crud import article as article_crud
from app.crud import category as category_crud
from app.crud import user as user_crud
from app.db.session import get_db
from app.models.article import Article
from app.models.user import User
from app.schemas.article import (
    ArticleDetailOut,
    ArticleListOut,
    ArticleSummaryOut,
    ArticleWriteRequest,
)

router = APIRouter(prefix="/articles", tags=["Articles"])


def _serialize_summary(article: Article) -> ArticleSummaryOut:
    return ArticleSummaryOut(
        id=article.id,
        title=article.title,
        slug=article.slug,
        summary=article.summary,
        thumbnail_url=article.thumbnail_url,
        views_count=article.views_count,
        is_featured=article.is_featured,
        created_at=article.created_at,
        author=article.author,
        category=article.category,
        tags=[link.tag for link in article.tag_links if link.tag is not None],
    )


def _serialize_detail(
    article: Article, related: list[Article] | None = None
) -> ArticleDetailOut:
    return ArticleDetailOut(
        **_serialize_summary(article).model_dump(),
        content=article.content,
        status=article.status,
        updated_at=article.updated_at,
        images=article.images,
        related_articles=[_serialize_summary(item) for item in (related or [])],
    )


def _is_admin(user: User) -> bool:
    return user.role == "admin"


def _clean_article_content(raw_content: str) -> str:
    """Làm sạch HTML chống XSS; nội dung rỗng sau khi lọc bị coi là không hợp lệ."""
    content = clean_html(raw_content)
    if not html_has_content(content):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Nội dung bài viết không hợp lệ hoặc không được để trống",
        )
    return content


def _create_status(requested: str | None, admin: bool) -> str:
    """Trạng thái khi tạo bài: lưu nháp giữ draft, còn lại admin đăng ngay / member chờ duyệt."""
    if (requested or "").lower() == "draft":
        return "draft"
    return "published" if admin else "pending"


def _update_status(requested: str | None) -> str:
    """Trạng thái khi member sửa bài: lưu nháp giữ draft, còn lại đưa về chờ duyệt."""
    return "draft" if (requested or "").lower() == "draft" else "pending"


def _ensure_category_exists(db: Session, category_id: int) -> None:
    if category_crud.get_category_by_id(db, category_id) is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chuyên mục không tồn tại",
        )


@router.get("/featured", response_model=list[ArticleSummaryOut])
def get_featured_articles(
    limit: int = Query(default=5, ge=1, le=20),
    db: Session = Depends(get_db),
):
    """Lấy danh sách bài viết nổi bật cho trang chủ."""
    articles = article_crud.list_featured_articles(db, limit=limit)
    return [_serialize_summary(article) for article in articles]


@router.get("", response_model=ArticleListOut)
def get_articles(
    category_slug: str | None = Query(default=None),
    tag_slug: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
    is_featured: bool | None = Query(default=None),
    sort: str = Query(default="newest", pattern="^(newest|oldest|views|title)$"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=10, ge=1, le=50),
    db: Session = Depends(get_db),
):
    """Lấy danh sách bài viết đã xuất bản, hỗ trợ lọc, tìm kiếm và phân trang."""
    articles, total = article_crud.list_published_articles(
        db,
        category_slug=category_slug,
        tag_slug=tag_slug,
        q=q,
        is_featured=is_featured,
        sort=sort,
        page=page,
        limit=limit,
    )
    total_pages = math.ceil(total / limit) if total > 0 else 0
    return ArticleListOut(
        items=[_serialize_summary(article) for article in articles],
        total=total,
        page=page,
        limit=limit,
        total_pages=total_pages,
    )


@router.get("/{slug}", response_model=ArticleDetailOut)
def get_article_detail(slug: str, db: Session = Depends(get_db)):
    """Lấy chi tiết bài viết theo slug (hoặc id số), tự động tăng lượt xem và kèm bài liên quan."""
    key = slug.strip()
    if key.isdigit():
        # Cho phép link dạng article.html?id=<id> / GET /articles/<id>: đổi id sang slug của bài đã xuất bản
        by_id = article_crud.get_article_by_id(db, int(key))
        if by_id is None or by_id.status != "published":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy bài viết",
            )
        key = by_id.slug

    article, related = article_crud.get_published_article_by_slug(db, key)
    if article is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy bài viết",
        )

    return _serialize_detail(article, related)


@router.post("", response_model=ArticleDetailOut, status_code=status.HTTP_201_CREATED)
def create_article(
    data: ArticleWriteRequest,
    current_user: User = Depends(require_member),
    db: Session = Depends(get_db),
):
    """Tạo bài viết mới.

    - HTML nội dung được làm sạch bằng bleach (chống XSS).
    - Tag chưa tồn tại sẽ được tạo tự động và gắn vào bài.
    - Member: bài luôn ở trạng thái `pending` (chờ duyệt), trừ khi gửi `status="draft"`
      (lưu nháp, không gửi duyệt).
    - Admin: bài được `published` ngay, trừ khi lưu nháp.
    - `author_id` nếu có phải là chính mình (admin được gán cho người khác).
    """
    _ensure_category_exists(db, data.category_id)

    author_id = current_user.id
    if data.author_id is not None and data.author_id != current_user.id:
        if not _is_admin(current_user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Bạn không thể tạo bài viết cho tác giả khác",
            )
        if user_crud.get_user_by_id(db, data.author_id) is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tác giả không tồn tại",
            )
        author_id = data.author_id

    article = article_crud.create_article(
        db,
        title=data.title,
        slug=article_crud.get_unique_article_slug(db, data.title),
        summary=clean_text(data.summary),
        content=_clean_article_content(data.content),
        thumbnail_url=data.thumbnail_url,
        author_id=author_id,
        category_id=data.category_id,
        status=_create_status(data.status, _is_admin(current_user)),
        tags=data.tags,
    )
    return _serialize_detail(article)


@router.put("/{article_id}", response_model=ArticleDetailOut)
def update_article(
    article_id: int,
    data: ArticleWriteRequest,
    current_user: User = Depends(require_member),
    db: Session = Depends(get_db),
):
    """Cập nhật bài viết (ghi đè toàn bộ nội dung).

    - Chỉ tác giả hoặc admin mới được sửa (`author_id` phải khớp).
    - Member sửa bài đã duyệt -> bài tự động quay về `pending` và tạm ẩn khỏi trang tin.
    - HTML được làm sạch lại, tag được thay bằng danh sách mới.
    """
    article = article_crud.get_article_by_id(db, article_id)
    if article is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy bài viết",
        )

    admin = _is_admin(current_user)
    if not admin and article.author_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn chỉ có thể sửa bài viết của chính mình",
        )

    author_id = None
    if data.author_id is not None and data.author_id != article.author_id:
        if not admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Bạn không thể chuyển bài viết cho tác giả khác",
            )
        if user_crud.get_user_by_id(db, data.author_id) is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tác giả không tồn tại",
            )
        author_id = data.author_id

    _ensure_category_exists(db, data.category_id)

    updated = article_crud.update_article(
        db,
        article,
        title=data.title,
        summary=clean_text(data.summary),
        content=_clean_article_content(data.content),
        thumbnail_url=data.thumbnail_url,
        category_id=data.category_id,
        # Member sửa bài (kể cả bài đã duyệt) -> quay về chờ duyệt, trừ khi lưu nháp
        status=article.status if admin else _update_status(data.status),
        author_id=author_id,
        tags=data.tags,
    )
    return _serialize_detail(updated)


@router.delete("/{article_id}", status_code=status.HTTP_200_OK)
def delete_article(
    article_id: int,
    current_user: User = Depends(require_member),
    db: Session = Depends(get_db),
):
    """Xóa bài viết: tác giả xóa bài của mình, admin xóa được mọi bài."""
    article = article_crud.get_article_by_id(db, article_id)
    if article is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy bài viết",
        )

    if not _is_admin(current_user) and article.author_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn chỉ có thể xóa bài viết của chính mình",
        )

    article_crud.delete_article(db, article)
    return {"message": "Đã xóa bài viết thành công", "id": article_id}
