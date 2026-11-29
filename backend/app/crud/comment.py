from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.article import Article
from app.models.comment import Comment


def _comment_eager_options():
    return (selectinload(Comment.user), selectinload(Comment.article))


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def list_comments_for_admin(
    db: Session,
    *,
    q: str | None = None,
    article_id: int | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Comment], int]:
    """Lấy bình luận mới nhất cho Admin, lọc theo bài viết hoặc từ khoá."""
    filters = []

    if article_id is not None:
        filters.append(Comment.article_id == article_id)

    if q and q.strip():
        pattern = f"%{_escape_like(q.strip())}%"
        filters.append(
            or_(
                Comment.content.ilike(pattern, escape="\\"),
                Comment.article.has(Article.title.ilike(pattern, escape="\\")),
            )
        )

    total = db.scalar(select(func.count(Comment.id)).where(*filters)) or 0

    stmt = (
        select(Comment)
        .options(*_comment_eager_options())
        .where(*filters)
        .order_by(Comment.created_at.desc(), Comment.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return list(db.scalars(stmt)), total


def get_comment_by_id(db: Session, comment_id: int) -> Comment | None:
    stmt = select(Comment).options(*_comment_eager_options()).where(Comment.id == comment_id)
    return db.scalar(stmt)


def delete_comment(db: Session, comment: Comment) -> None:
    db.delete(comment)
    db.commit()
