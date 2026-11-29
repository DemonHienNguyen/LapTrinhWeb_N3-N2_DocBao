import math
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.security import require_admin
from app.crud import user as user_crud
from app.db.session import get_db
from app.models.user import User
from app.schemas.user import (
    UpdateUserAdminRequest,
    UpdateUserRoleRequest,
    UpdateUserStatusRequest,
    UserAdminListResponse,
    UserAdminOut,
)

router = APIRouter(prefix="/admin/users", tags=["Admin Users"])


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


@router.get("", response_model=UserAdminListResponse)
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
    search_keyword = q or search
    items_with_count, total = user_crud.list_users_for_admin(
        db,
        q=search_keyword,
        role=role,
        status=user_status,
        page=page,
        page_size=page_size,
    )

    items = [build_user_admin_out(user, count) for user, count in items_with_count]
    total_pages = math.ceil(total / page_size) if total > 0 else 1

    return UserAdminListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get("/{user_id}", response_model=UserAdminOut)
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


@router.patch("/{user_id}/role", response_model=UserAdminOut)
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


@router.patch("/{user_id}/status", response_model=UserAdminOut)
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


@router.patch("/{user_id}", response_model=UserAdminOut)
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
