from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.models.article import Article
from app.models.user import User


def get_user_by_id(db: Session, user_id: int) -> User | None:
    return db.get(User, user_id)


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email))


def count_user_articles(db: Session, user_id: int) -> int:
    stmt = select(func.count(Article.id)).where(Article.author_id == user_id)
    return db.scalar(stmt) or 0


def create_user(
    db: Session,
    *,
    full_name: str,
    email: str,
    password_hash: str,
    role: str = "member",
) -> User:
    user = User(full_name=full_name, email=email, password_hash=password_hash, role=role)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def list_users_for_admin(
    db: Session,
    *,
    q: str | None = None,
    role: str | None = None,
    status: str | None = None,
    page: int = 1,
    page_size: int = 10,
) -> tuple[list[tuple[User, int]], int]:
    article_count_subq = (
        select(Article.author_id, func.count(Article.id).label("articles_count"))
        .group_by(Article.author_id)
        .subquery()
    )

    base_query = select(
        User,
        func.coalesce(article_count_subq.c.articles_count, 0).label("articles_count"),
    ).outerjoin(article_count_subq, User.id == article_count_subq.c.author_id)

    count_query = select(func.count(User.id))

    filters = []
    if q and q.strip():
        search = f"%{q.strip()}%"
        filters.append(or_(User.full_name.ilike(search), User.email.ilike(search)))
    if role:
        filters.append(User.role == role)
    if status:
        filters.append(User.status == status)

    if filters:
        filter_expr = and_(*filters)
        base_query = base_query.where(filter_expr)
        count_query = count_query.where(filter_expr)

    total = db.scalar(count_query) or 0

    offset = (page - 1) * page_size
    stmt = base_query.order_by(User.id.desc()).offset(offset).limit(page_size)
    results = db.execute(stmt).all()

    items = [(row[0], int(row[1])) for row in results]
    return items, total


def update_user_role(db: Session, user: User, role: str) -> User:
    user.role = role
    db.commit()
    db.refresh(user)
    return user


def update_user_status(db: Session, user: User, status: str) -> User:
    user.status = status
    db.commit()
    db.refresh(user)
    return user


def update_user_admin(
    db: Session,
    user: User,
    *,
    role: str | None = None,
    status: str | None = None,
) -> User:
    if role is not None:
        user.role = role
    if status is not None:
        user.status = status
    db.commit()
    db.refresh(user)
    return user
