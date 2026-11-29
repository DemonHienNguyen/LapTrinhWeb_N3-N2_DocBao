from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import require_admin
from app.crud import category as category_crud
from app.db.session import get_db
from app.models.user import User
from app.schemas.category import (
    CategoryAdminOut,
    CategoryCreateRequest,
    CategoryUpdateRequest,
)

router = APIRouter(prefix="/admin/categories", tags=["Admin Categories"])


def build_category_admin_out(category, articles_count: int = 0) -> CategoryAdminOut:
    return CategoryAdminOut(
        id=category.id,
        name=category.name,
        slug=category.slug,
        description=category.description,
        articles_count=articles_count,
    )


@router.get("", response_model=list[CategoryAdminOut])
def list_admin_categories(
    current_admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Lấy danh sách chuyên mục cho Admin kèm số lượng bài viết."""
    items = category_crud.list_categories_for_admin(db)
    return [build_category_admin_out(cat, count) for cat, count in items]


@router.get("/{category_id}", response_model=CategoryAdminOut)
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


@router.post("", response_model=CategoryAdminOut, status_code=status.HTTP_201_CREATED)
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


@router.put("/{category_id}", response_model=CategoryAdminOut)
@router.patch("/{category_id}", response_model=CategoryAdminOut)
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


@router.delete("/{category_id}", status_code=status.HTTP_200_OK)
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
