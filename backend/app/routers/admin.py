import math
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import require_admin
from app.crud import category as category_crud
from app.crud import user as user_crud
from app.db.session import get_db
from app.models.user import User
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
