from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.core.slug import slugify
from app.models.article import Article
from app.models.article_tag import ArticleTag
from app.models.category import Category
from app.models.tag import Tag

MAX_TAGS_PER_ARTICLE = 10
MAX_TAG_NAME_LENGTH = 80


def _article_eager_options():
    return (
        selectinload(Article.author),
        selectinload(Article.category),
        selectinload(Article.tag_links).selectinload(ArticleTag.tag),
    )


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def list_featured_articles(db: Session, *, limit: int = 5) -> list[Article]:
    """Lấy danh sách bài viết nổi bật đã xuất bản."""
    stmt = (
        select(Article)
        .options(*_article_eager_options())
        .where(Article.status == "published", Article.is_featured.is_(True))
        .order_by(Article.created_at.desc(), Article.id.desc())
        .limit(limit)
    )
    return list(db.scalars(stmt))


def _article_order(sort: str | None):
    """Thứ tự sắp xếp danh sách bài viết công khai (khớp với frontend)."""
    if sort == "oldest":
        return (Article.created_at.asc(), Article.id.asc())
    if sort == "views":
        return (Article.views_count.desc(), Article.created_at.desc(), Article.id.desc())
    if sort == "title":
        return (Article.title.asc(), Article.id.asc())
    return (Article.created_at.desc(), Article.id.desc())


def list_published_articles(
    db: Session,
    *,
    category_slug: str | None = None,
    tag_slug: str | None = None,
    q: str | None = None,
    is_featured: bool | None = None,
    sort: str = "newest",
    page: int = 1,
    limit: int = 10,
) -> tuple[list[Article], int]:
    """Lấy danh sách bài viết đã xuất bản có lọc, tìm kiếm, sắp xếp và phân trang."""
    filters = [Article.status == "published"]

    if is_featured is not None:
        filters.append(Article.is_featured.is_(is_featured))

    if category_slug:
        filters.append(Article.category.has(Category.slug == category_slug))

    if tag_slug:
        filters.append(
            Article.tag_links.any(ArticleTag.tag.has(Tag.slug == tag_slug))
        )

    if q and q.strip():
        pattern = f"%{_escape_like(q.strip())}%"
        filters.append(
            or_(
                Article.title.ilike(pattern, escape="\\"),
                Article.summary.ilike(pattern, escape="\\"),
                Article.content.ilike(pattern, escape="\\"),
            )
        )

    total = db.scalar(select(func.count(Article.id)).where(*filters)) or 0
    offset = (page - 1) * limit

    stmt = (
        select(Article)
        .options(*_article_eager_options())
        .where(*filters)
        .order_by(*_article_order(sort))
        .offset(offset)
        .limit(limit)
    )
    items = list(db.scalars(stmt))
    return items, total


def list_articles_for_admin(
    db: Session,
    *,
    status: str | None = None,
    q: str | None = None,
    category_id: int | None = None,
    author_id: int | None = None,
    exclude_drafts: bool = False,
    page: int = 1,
    page_size: int = 10,
) -> tuple[list[Article], int]:
    """Lấy danh sách bài viết ở mọi trạng thái cho Admin kèm lọc và phân trang."""
    filters = []

    if status:
        filters.append(Article.status == status)
    elif exclude_drafts:
        # Bản nháp là việc riêng của tác giả, không đưa vào danh sách kiểm duyệt
        filters.append(Article.status != "draft")
    if category_id is not None:
        filters.append(Article.category_id == category_id)
    if author_id is not None:
        filters.append(Article.author_id == author_id)
    if q and q.strip():
        pattern = f"%{_escape_like(q.strip())}%"
        filters.append(
            or_(
                Article.title.ilike(pattern, escape="\\"),
                Article.summary.ilike(pattern, escape="\\"),
            )
        )

    total = db.scalar(select(func.count(Article.id)).where(*filters)) or 0

    stmt = (
        select(Article)
        .options(*_article_eager_options())
        .where(*filters)
        .order_by(Article.created_at.desc(), Article.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return list(db.scalars(stmt)), total


def get_article_by_id(db: Session, article_id: int) -> Article | None:
    """Lấy bài viết theo id (mọi trạng thái, kèm author/category/tags/images)."""
    stmt = (
        select(Article)
        .options(*_article_eager_options(), selectinload(Article.images))
        .where(Article.id == article_id)
    )
    return db.scalar(stmt)


def get_unique_article_slug(db: Session, base_text: str, current_id: int | None = None) -> str:
    """Sinh slug duy nhất cho bài viết (thêm hậu tố -1, -2 nếu trùng)."""
    base_slug = slugify(base_text)[:270] or "bai-viet"
    candidate = base_slug
    counter = 1
    while True:
        stmt = select(Article.id).where(Article.slug == candidate)
        if current_id is not None:
            stmt = stmt.where(Article.id != current_id)
        if db.scalar(stmt) is None:
            return candidate
        candidate = f"{base_slug}-{counter}"
        counter += 1


def _normalize_tag_names(names: list[str] | None) -> list[str]:
    """Chuẩn hoá tên tag và bỏ trùng (không phân biệt hoa/thường)."""
    normalized: dict[str, str] = {}
    for raw in names or []:
        name = " ".join(str(raw).split()).lstrip("#").strip()
        if not name:
            continue
        name = name[:MAX_TAG_NAME_LENGTH]
        normalized.setdefault(name.casefold(), name)
    return list(normalized.values())[:MAX_TAGS_PER_ARTICLE]


def _unique_tag_slug(db: Session, name: str) -> str:
    base_slug = slugify(name)[:90] or "tag"
    candidate = base_slug
    counter = 1
    while db.scalar(select(Tag.id).where(Tag.slug == candidate)) is not None:
        candidate = f"{base_slug}-{counter}"
        counter += 1
    return candidate


def get_or_create_tags(db: Session, names: list[str] | None) -> list[Tag]:
    """Tự động tạo tag còn thiếu và trả về danh sách Tag tương ứng."""
    tags: list[Tag] = []
    for name in _normalize_tag_names(names):
        tag = db.scalar(select(Tag).where(func.lower(Tag.name) == name.lower()))
        if tag is None:
            tag = Tag(name=name, slug=_unique_tag_slug(db, name))
            db.add(tag)
            db.flush()
        tags.append(tag)
    return tags


def _replace_article_tags(db: Session, article: Article, names: list[str] | None) -> None:
    """Gắn lại toàn bộ tag của bài viết theo danh sách tên mới."""
    for link in list(article.tag_links):
        article.tag_links.remove(link)
    db.flush()
    for tag in get_or_create_tags(db, names):
        article.tag_links.append(ArticleTag(tag=tag))


def create_article(
    db: Session,
    *,
    title: str,
    slug: str,
    summary: str | None,
    content: str,
    author_id: int,
    category_id: int,
    status: str,
    thumbnail_url: str | None = None,
    tags: list[str] | None = None,
) -> Article:
    """Tạo bài viết mới kèm tag (tag chưa có sẽ được tạo tự động)."""
    article = Article(
        title=title,
        slug=slug,
        summary=summary,
        content=content,
        thumbnail_url=thumbnail_url,
        author_id=author_id,
        category_id=category_id,
        status=status,
    )
    db.add(article)
    db.flush()
    _replace_article_tags(db, article, tags)
    db.commit()
    return get_article_by_id(db, article.id)


def update_article(
    db: Session,
    article: Article,
    *,
    title: str,
    summary: str | None,
    content: str,
    category_id: int,
    status: str,
    thumbnail_url: str | None = None,
    author_id: int | None = None,
    tags: list[str] | None = None,
) -> Article:
    """Cập nhật toàn bộ nội dung bài viết và gắn lại tag."""
    article.title = title
    article.summary = summary
    article.content = content
    article.category_id = category_id
    article.status = status
    article.thumbnail_url = thumbnail_url
    if author_id is not None:
        article.author_id = author_id
    # Chỉ bài bị từ chối mới giữ lý do; gửi lại/sửa bài khác thì xoá lý do cũ
    if status != "rejected":
        article.rejection_reason = None
    _replace_article_tags(db, article, tags)
    db.commit()
    return get_article_by_id(db, article.id)


def set_article_status(
    db: Session,
    article: Article,
    *,
    status: str,
    rejection_reason: str | None = None,
) -> Article:
    """Đổi trạng thái duyệt bài; bài chưa xuất bản không thể ở trạng thái nổi bật."""
    article.status = status
    article.rejection_reason = rejection_reason if status == "rejected" else None
    if status != "published":
        article.is_featured = False
    db.commit()
    return get_article_by_id(db, article.id)


def set_article_featured(db: Session, article: Article, is_featured: bool) -> Article:
    article.is_featured = is_featured
    db.commit()
    return get_article_by_id(db, article.id)


def delete_article(db: Session, article: Article) -> None:
    db.delete(article)
    db.commit()


def get_published_article_by_slug(
    db: Session,
    slug: str,
    *,
    increment_views: bool = True,
    related_limit: int = 4,
) -> tuple[Article | None, list[Article]]:
    """Lấy chi tiết bài viết đã xuất bản theo slug, tăng lượt xem và trả về bài liên quan."""
    stmt = (
        select(Article)
        .options(*_article_eager_options(), selectinload(Article.images))
        .where(Article.slug == slug, Article.status == "published")
    )
    article = db.scalar(stmt)
    if article is None:
        return None, []

    if increment_views:
        db.execute(
            update(Article)
            .where(Article.id == article.id)
            .values(views_count=Article.views_count + 1)
        )
        db.commit()
        db.refresh(article)

    related_stmt = (
        select(Article)
        .options(*_article_eager_options())
        .where(
            Article.status == "published",
            Article.category_id == article.category_id,
            Article.id != article.id,
        )
        .order_by(Article.created_at.desc(), Article.id.desc())
        .limit(related_limit)
    )
    related_articles = list(db.scalars(related_stmt))
    return article, related_articles
