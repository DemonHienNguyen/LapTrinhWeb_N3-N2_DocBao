import math
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.sanitize import clean_html, clean_text, html_has_content
from app.core.security import require_admin
from app.crud import article as article_crud
from app.crud import category as category_crud
from app.crud import comment as comment_crud
from app.crud import user as user_crud
from app.db.session import get_db
from app.models.article import Article
from app.models.user import User
from app.schemas.admin import (
    AdminArticleDetail,
    AdminArticleFeaturedRequest,
    AdminArticleItem,
    AdminArticleListResponse,
    AdminArticleRejectRequest,
    AdminCommentItem,
    AdminCommentListResponse,
)
from app.schemas.article import ArticleWriteRequest
from app.schemas.category import (
    CategoryAdminOut,
    CategoryCreateRequest,
    CategoryUpdateRequest,
)
from app.schemas.user import (
    UpdateUserAdminRequest,
    UpdateUserRoleRequest,
    UpdateUserStatusRequest,
    UserAdminListResponse,
    UserAdminOut,
)

router = APIRouter(
    prefix="/admin",
    tags=["Admin"],
    dependencies=[Depends(require_admin)],
)


# ==========================================
# Helpers
# ==========================================
def build_user_admin_out(user: User, articles_count: int) -> UserAdminOut:
    return UserAdminOut(
        id=user.id,
        name=user.full_name,
        full_name=user.full_name,
        email=user.email,
        avatar_url=user.avatar_url,
        role=user.role,
        status=user.status,
        articles_count=articles_count,
        created_at=user.created_at,
    )


def build_category_admin_out(category, articles_count: int = 0) -> CategoryAdminOut:
    return CategoryAdminOut(
        id=category.id,
        name=category.name,
        slug=category.slug,
        description=category.description,
        articles_count=articles_count,
    )


# ==========================================
# 1. Quản lý tài khoản người dùng (/admin/users)
# ==========================================
@router.get("/users", response_model=UserAdminListResponse)
def list_admin_users(
    q: str | None = Query(None, description="Tìm kiếm theo tên hoặc email"),
    search: str | None = Query(None, description="Từ khóa tìm kiếm phụ (tương đương q)"),
    role: Literal["member", "admin"] | None = Query(None, description="Lọc theo vai trò"),
    user_status: Literal["active", "locked"] | None = Query(
        None, alias="status", description="Lọc theo trạng thái"
    ),
    page: int = Query(1, ge=1, description="Số trang"),
    page_size: int = Query(10, ge=1, le=100, description="Số lượng mỗi trang"),
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Lấy danh sách người dùng cho Admin: tìm kiếm, lọc vai trò/trạng thái, phân trang và đếm tổng bài viết."""
    # Trích xuất giá trị thực nếu gọi trực tiếp hàm Python trong unit tests
    search_keyword = q if isinstance(q, str) else (search if isinstance(search, str) else None)
    filter_role = role if isinstance(role, str) else None
    filter_status = user_status if isinstance(user_status, str) else None
    current_page = page if isinstance(page, int) else 1
    current_page_size = page_size if isinstance(page_size, int) else 10

    items_with_count, total = user_crud.list_users_for_admin(
        db,
        q=search_keyword,
        role=filter_role,
        status=filter_status,
        page=current_page,
        page_size=current_page_size,
    )

    items = [build_user_admin_out(user, count) for user, count in items_with_count]
    total_pages = math.ceil(total / current_page_size) if total > 0 else 1

    return UserAdminListResponse(
        items=items,
        total=total,
        page=current_page,
        page_size=current_page_size,
        total_pages=total_pages,
    )


@router.get("/users/{user_id}", response_model=UserAdminOut)
def get_admin_user_detail(
    user_id: int,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Lấy chi tiết một tài khoản kèm số lượng bài viết đã đăng."""
    user = user_crud.get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    articles_count = user_crud.count_user_articles(db, user.id)
    return build_user_admin_out(user, articles_count)


@router.patch("/users/{user_id}/role", response_model=UserAdminOut)
def update_admin_user_role(
    user_id: int,
    data: UpdateUserRoleRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Cập nhật vai trò (member/admin) của người dùng."""
    user = user_crud.get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    if user.id == current_admin.id and data.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Admin không thể tự gỡ quyền admin của chính mình",
        )

    updated_user = user_crud.update_user_role(db, user, data.role)
    articles_count = user_crud.count_user_articles(db, updated_user.id)
    return build_user_admin_out(updated_user, articles_count)


@router.patch("/users/{user_id}/status", response_model=UserAdminOut)
def update_admin_user_status(
    user_id: int,
    data: UpdateUserStatusRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Khóa/mở khóa tài khoản người dùng (chặn Admin tự khóa chính mình)."""
    user = user_crud.get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    if user.id == current_admin.id and data.status == "locked":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Admin không thể tự khóa tài khoản của chính mình",
        )

    updated_user = user_crud.update_user_status(db, user, data.status)
    articles_count = user_crud.count_user_articles(db, updated_user.id)
    return build_user_admin_out(updated_user, articles_count)


@router.patch("/users/{user_id}", response_model=UserAdminOut)
def update_admin_user(
    user_id: int,
    data: UpdateUserAdminRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Cập nhật tổng quát vai trò và/hoặc trạng thái người dùng."""
    user = user_crud.get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    if user.id == current_admin.id:
        if data.status == "locked":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Admin không thể tự khóa tài khoản của chính mình",
            )
        if data.role is not None and data.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Admin không thể tự gỡ quyền admin của chính mình",
            )

    updated_user = user_crud.update_user_admin(
        db,
        user,
        role=data.role,
        status=data.status,
    )
    articles_count = user_crud.count_user_articles(db, updated_user.id)
    return build_user_admin_out(updated_user, articles_count)


# ==========================================
# 2. Quản lý chuyên mục (/admin/categories)
# ==========================================
@router.get("/categories", response_model=list[CategoryAdminOut])
def list_admin_categories(
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Lấy danh sách chuyên mục cho Admin kèm số lượng bài viết."""
    items = category_crud.list_categories_for_admin(db)
    return [build_category_admin_out(cat, count) for cat, count in items]


@router.get("/categories/{category_id}", response_model=CategoryAdminOut)
def get_admin_category(
    category_id: int,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Lấy chi tiết 1 chuyên mục kèm số lượng bài viết."""
    category = category_crud.get_category_by_id(db, category_id)
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chuyên mục không tồn tại",
        )
    count = category_crud.count_category_articles(db, category.id)
    return build_category_admin_out(category, count)


@router.post("/categories", response_model=CategoryAdminOut, status_code=status.HTTP_201_CREATED)
def create_admin_category(
    data: CategoryCreateRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Thêm mới chuyên mục, tự động sinh slug duy nhất từ tên tiếng Việt (nếu chưa có)."""
    # 1. Kiểm tra trùng tên chuyên mục
    if category_crud.get_category_by_name(db, data.name):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tên chuyên mục đã tồn tại",
        )

    # 2. Tự động sinh slug duy nhất
    raw_slug_source = data.slug.strip() if data.slug and data.slug.strip() else data.name
    slug = category_crud.get_unique_category_slug(db, raw_slug_source)

    # 3. Tạo chuyên mục
    try:
        new_category = category_crud.create_category(
            db,
            name=data.name,
            slug=slug,
            description=data.description,
        )
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể tạo chuyên mục do trùng lặp dữ liệu",
        )

    return build_category_admin_out(new_category, articles_count=0)


@router.put("/categories/{category_id}", response_model=CategoryAdminOut)
@router.patch("/categories/{category_id}", response_model=CategoryAdminOut)
def update_admin_category(
    category_id: int,
    data: CategoryUpdateRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Sửa thông tin chuyên mục (sửa tên sẽ tự động cập nhật slug duy nhất tương ứng)."""
    category = category_crud.get_category_by_id(db, category_id)
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chuyên mục không tồn tại",
        )

    new_name = data.name.strip() if data.name is not None else None
    new_slug = None

    # Kiểm tra nếu tên thay đổi
    if new_name is not None and new_name.lower() != category.name.lower():
        if category_crud.get_category_by_name(db, new_name, exclude_id=category.id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tên chuyên mục đã tồn tại",
            )
        # Tự động sinh slug mới tương ứng với tên mới nếu slug không được chỉ định
        if not data.slug:
            new_slug = category_crud.get_unique_category_slug(db, new_name, current_id=category.id)

    # Nếu người dùng có truyền custom slug
    if data.slug is not None and data.slug.strip():
        new_slug = category_crud.get_unique_category_slug(db, data.slug.strip(), current_id=category.id)

    try:
        updated_category = category_crud.update_category(
            db,
            category,
            name=new_name,
            slug=new_slug,
            description=data.description,
        )
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể cập nhật chuyên mục do trùng lặp dữ liệu",
        )

    articles_count = category_crud.count_category_articles(db, updated_category.id)
    return build_category_admin_out(updated_category, articles_count)


@router.delete("/categories/{category_id}", status_code=status.HTTP_200_OK)
def delete_admin_category(
    category_id: int,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Xóa chuyên mục (chặn không cho phép xóa nếu chuyên mục đang có bài viết thuộc về)."""
    category = category_crud.get_category_by_id(db, category_id)
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Chuyên mục không tồn tại",
        )

    # Kiểm tra ràng buộc bài viết thuộc chuyên mục
    articles_count = category_crud.count_category_articles(db, category.id)
    if articles_count > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Không thể xóa chuyên mục này vì đang có {articles_count} bài viết thuộc về chuyên mục",
        )

    try:
        category_crud.delete_category(db, category)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể xóa chuyên mục do ràng buộc dữ liệu trong cơ sở dữ liệu",
        )

    return {"message": "Đã xóa chuyên mục thành công", "id": category_id}


# ==========================================
# 3. Duyệt bài viết (/admin/articles)
# ==========================================
def build_admin_article_item(article: Article) -> AdminArticleItem:
    return AdminArticleItem(
        id=article.id,
        title=article.title,
        slug=article.slug,
        summary=article.summary,
        thumbnail_url=article.thumbnail_url,
        status=article.status,
        is_featured=article.is_featured,
        views_count=article.views_count,
        rejection_reason=article.rejection_reason,
        created_at=article.created_at,
        updated_at=article.updated_at,
        author=article.author,
        category=article.category,
        tags=[link.tag for link in article.tag_links if link.tag is not None],
    )


def build_admin_article_detail(article: Article) -> AdminArticleDetail:
    return AdminArticleDetail(
        **build_admin_article_item(article).model_dump(),
        content=article.content,
    )


def _get_article_or_404(db: Session, article_id: int) -> Article:
    article = article_crud.get_article_by_id(db, article_id)
    if article is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy bài viết",
        )
    return article


def _ensure_admin_category(db: Session, category_id: int) -> None:
    if category_crud.get_category_by_id(db, category_id) is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chuyên mục không tồn tại",
        )


def _clean_admin_content(raw_content: str) -> str:
    """Làm sạch HTML chống XSS; nội dung rỗng sau khi lọc bị coi là không hợp lệ."""
    content = clean_html(raw_content)
    if not html_has_content(content):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Nội dung bài viết không hợp lệ hoặc không được để trống",
        )
    return content


@router.get("/articles", response_model=AdminArticleListResponse)
def list_admin_articles(
    q: str | None = Query(None, max_length=200, description="Tìm theo tiêu đề hoặc sapo"),
    article_status: Literal["pending", "published", "rejected"] | None = Query(
        None, alias="status", description="Lọc theo trạng thái duyệt"
    ),
    category_id: int | None = Query(None, description="Lọc theo chuyên mục"),
    author_id: int | None = Query(None, description="Lọc theo tác giả"),
    page: int = Query(1, ge=1, description="Số trang"),
    page_size: int = Query(10, ge=1, le=100, description="Số lượng mỗi trang"),
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Danh sách bài viết ở mọi trạng thái, mới nhất trước (lọc pending/published/rejected)."""
    keyword = q if isinstance(q, str) else None
    status_filter = article_status if isinstance(article_status, str) else None
    filter_category = category_id if isinstance(category_id, int) else None
    filter_author = author_id if isinstance(author_id, int) else None
    current_page = page if isinstance(page, int) else 1
    current_page_size = page_size if isinstance(page_size, int) else 10

    items, total = article_crud.list_articles_for_admin(
        db,
        status=status_filter,
        q=keyword,
        category_id=filter_category,
        author_id=filter_author,
        exclude_drafts=True,
        page=current_page,
        page_size=current_page_size,
    )
    total_pages = math.ceil(total / current_page_size) if total > 0 else 1

    return AdminArticleListResponse(
        items=[build_admin_article_item(article) for article in items],
        total=total,
        page=current_page,
        page_size=current_page_size,
        total_pages=total_pages,
    )


@router.get("/articles/{article_id}", response_model=AdminArticleDetail)
def get_admin_article_detail(
    article_id: int,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Chi tiết bài viết (kèm nội dung) để Admin xem/sửa ở mọi trạng thái."""
    return build_admin_article_detail(_get_article_or_404(db, article_id))


@router.patch("/articles/{article_id}/approve", response_model=AdminArticleDetail)
def approve_admin_article(
    article_id: int,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Duyệt bài: chuyển bài sang `published` và xoá lý do từ chối cũ."""
    article = _get_article_or_404(db, article_id)
    updated = article_crud.set_article_status(db, article, status="published")
    return build_admin_article_detail(updated)


@router.patch("/articles/{article_id}/reject", response_model=AdminArticleDetail)
def reject_admin_article(
    article_id: int,
    data: AdminArticleRejectRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Từ chối bài kèm lý do; bài bị từ chối tự động bỏ gắn nổi bật."""
    article = _get_article_or_404(db, article_id)
    updated = article_crud.set_article_status(
        db,
        article,
        status="rejected",
        rejection_reason=data.reason,
    )
    return build_admin_article_detail(updated)


@router.patch("/articles/{article_id}/featured", response_model=AdminArticleDetail)
def feature_admin_article(
    article_id: int,
    data: AdminArticleFeaturedRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Bật/tắt bài viết nổi bật (chỉ gắn nổi bật cho bài đã xuất bản)."""
    article = _get_article_or_404(db, article_id)
    if data.is_featured and article.status != "published":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chỉ có thể gắn nổi bật cho bài viết đã xuất bản",
        )
    updated = article_crud.set_article_featured(db, article, data.is_featured)
    return build_admin_article_detail(updated)


@router.put("/articles/{article_id}", response_model=AdminArticleDetail)
def update_admin_article(
    article_id: int,
    data: ArticleWriteRequest,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Sửa mọi bài viết của bất kỳ tác giả nào (giữ nguyên trạng thái duyệt)."""
    article = _get_article_or_404(db, article_id)
    _ensure_admin_category(db, data.category_id)

    author_id = None
    if data.author_id is not None and data.author_id != article.author_id:
        if user_crud.get_user_by_id(db, data.author_id) is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tác giả không tồn tại",
            )
        author_id = data.author_id

    updated = article_crud.update_article(
        db,
        article,
        title=data.title,
        summary=clean_text(data.summary),
        content=_clean_admin_content(data.content),
        thumbnail_url=data.thumbnail_url,
        category_id=data.category_id,
        status=article.status,
        author_id=author_id,
        tags=data.tags,
    )
    return build_admin_article_detail(updated)


@router.delete("/articles/{article_id}", status_code=status.HTTP_200_OK)
def delete_admin_article(
    article_id: int,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Xoá bất kỳ bài viết nào (kèm tag, ảnh và bình luận của bài)."""
    article = _get_article_or_404(db, article_id)
    article_crud.delete_article(db, article)
    return {"message": "Đã xóa bài viết thành công", "id": article_id}


# ==========================================
# 4. Kiểm duyệt bình luận (/admin/comments)
# ==========================================
@router.get("/comments", response_model=AdminCommentListResponse)
def list_admin_comments(
    q: str | None = Query(None, max_length=200, description="Tìm theo nội dung hoặc tiêu đề bài"),
    article_id: int | None = Query(None, description="Lọc theo bài viết"),
    page: int = Query(1, ge=1, description="Số trang"),
    page_size: int = Query(20, ge=1, le=100, description="Số lượng mỗi trang"),
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Danh sách bình luận mới nhất (kèm người gửi và bài viết) để kiểm duyệt."""
    keyword = q if isinstance(q, str) else None
    filter_article = article_id if isinstance(article_id, int) else None
    current_page = page if isinstance(page, int) else 1
    current_page_size = page_size if isinstance(page_size, int) else 20

    items, total = comment_crud.list_comments_for_admin(
        db,
        q=keyword,
        article_id=filter_article,
        page=current_page,
        page_size=current_page_size,
    )
    total_pages = math.ceil(total / current_page_size) if total > 0 else 1

    return AdminCommentListResponse(
        items=[AdminCommentItem.model_validate(comment) for comment in items],
        total=total,
        page=current_page,
        page_size=current_page_size,
        total_pages=total_pages,
    )


@router.delete("/comments/{comment_id}", status_code=status.HTTP_200_OK)
def delete_admin_comment(
    comment_id: int,
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Xoá bình luận vi phạm."""
    comment = comment_crud.get_comment_by_id(db, comment_id)
    if comment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bình luận không tồn tại",
        )

    comment_crud.delete_comment(db, comment)
    return {"message": "Đã xóa bình luận thành công", "id": comment_id}
