from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.slug import slugify
from app.models.article import Article
from app.models.category import Category


def list_categories(db: Session) -> list[Category]:
    """Lấy toàn bộ danh mục sắp xếp theo tên."""
    return list(db.scalars(select(Category).order_by(Category.name.asc(), Category.id.asc())))


def get_category_by_id(db: Session, category_id: int) -> Category | None:
    return db.get(Category, category_id)


def get_category_by_name(db: Session, name: str, exclude_id: int | None = None) -> Category | None:
    stmt = select(Category).where(func.lower(Category.name) == name.strip().lower())
    if exclude_id is not None:
        stmt = stmt.where(Category.id != exclude_id)
    return db.scalar(stmt)


def get_category_by_slug(db: Session, slug: str, exclude_id: int | None = None) -> Category | None:
    stmt = select(Category).where(Category.slug == slug.strip().lower())
    if exclude_id is not None:
        stmt = stmt.where(Category.id != exclude_id)
    return db.scalar(stmt)


def get_unique_category_slug(db: Session, base_text: str, current_id: int | None = None) -> str:
    """Tự động sinh slug duy nhất trong bảng categories (thêm hậu tố -1, -2 nếu trùng)."""
    base_slug = slugify(base_text) or "chuyen-muc"
    candidate = base_slug
    counter = 1

    while True:
        stmt = select(Category.id).where(Category.slug == candidate)
        if current_id is not None:
            stmt = stmt.where(Category.id != current_id)
        if db.scalar(stmt) is None:
            return candidate
        candidate = f"{base_slug}-{counter}"
        counter += 1


def count_category_articles(db: Session, category_id: int) -> int:
    """Đếm số bài viết thuộc chuyên mục này."""
    stmt = select(func.count(Article.id)).where(Article.category_id == category_id)
    return db.scalar(stmt) or 0


def list_categories_for_admin(db: Session) -> list[tuple[Category, int]]:
    """Lấy danh sách chuyên mục kèm số lượng bài viết của từng chuyên mục."""
    article_count_subq = (
        select(Article.category_id, func.count(Article.id).label("articles_count"))
        .group_by(Article.category_id)
        .subquery()
    )

    stmt = (
        select(
            Category,
            func.coalesce(article_count_subq.c.articles_count, 0).label("articles_count"),
        )
        .outerjoin(article_count_subq, Category.id == article_count_subq.c.category_id)
        .order_by(Category.name.asc(), Category.id.asc())
    )

    results = db.execute(stmt).all()
    return [(row[0], int(row[1])) for row in results]


def create_category(
    db: Session,
    *,
    name: str,
    slug: str,
    description: str | None = None,
) -> Category:
    category = Category(
        name=name.strip(),
        slug=slug.strip(),
        description=description.strip() if description else None,
    )
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


def update_category(
    db: Session,
    category: Category,
    *,
    name: str | None = None,
    slug: str | None = None,
    description: str | None = None,
) -> Category:
    if name is not None:
        category.name = name.strip()
    if slug is not None:
        category.slug = slug.strip()
    if description is not None:
        category.description = description.strip() if description else None
    db.commit()
    db.refresh(category)
    return category


def delete_category(db: Session, category: Category) -> None:
    db.delete(category)
    db.commit()
