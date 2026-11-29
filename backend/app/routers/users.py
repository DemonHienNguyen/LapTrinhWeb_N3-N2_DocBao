"""API hồ sơ cá nhân của người đang đăng nhập (/api/users/me).

Gồm: xem/sửa hồ sơ, đổi mật khẩu, tải ảnh đại diện lên server và danh sách
bài viết của chính mình (mọi trạng thái duyệt) cho trang pages/profile.html.
"""

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.core.security import get_current_user, hash_password, verify_password
from app.crud import article as article_crud
from app.db.session import get_db
from app.models.article import Article
from app.models.user import User
from app.routers.uploads import save_uploaded_image
from app.schemas.article import ArticleAuthorOut, ArticleCategoryOut, ArticleTagOut
from app.schemas.user import (
    MyArticleListOut,
    MyArticleOut,
    PasswordChangeRequest,
    UserProfileOut,
    UserProfileUpdate,
)

router = APIRouter(prefix="/users", tags=["Users"])


def _serialize_profile(user: User) -> UserProfileOut:
    return UserProfileOut(
        id=user.id,
        full_name=user.full_name,
        name=user.full_name,
        email=user.email,
        role=user.role,
        status=user.status,
        avatar_url=user.avatar_url,
        created_at=user.created_at,
    )


def _serialize_my_article(article: Article) -> MyArticleOut:
    return MyArticleOut(
        id=article.id,
        title=article.title,
        slug=article.slug,
        summary=article.summary,
        content=article.content,
        thumbnail_url=article.thumbnail_url,
        status=article.status,
        rejection_reason=article.rejection_reason,
        views_count=article.views_count,
        is_featured=article.is_featured,
        created_at=article.created_at,
        updated_at=article.updated_at,
        category=ArticleCategoryOut.model_validate(article.category),
        author=ArticleAuthorOut.model_validate(article.author),
        tags=[ArticleTagOut.model_validate(link.tag) for link in article.tag_links if link.tag],
    )


@router.get("/me", response_model=UserProfileOut)
def get_my_profile(current_user: User = Depends(get_current_user)):
    """Thông tin tài khoản đang đăng nhập."""
    return _serialize_profile(current_user)


@router.put("/me", response_model=UserProfileOut)
@router.patch("/me", response_model=UserProfileOut)
def update_my_profile(
    data: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Sửa họ tên / ảnh đại diện. Field không gửi lên thì giữ nguyên."""
    if data.full_name is not None:
        current_user.full_name = data.full_name
    if "avatar_url" in data.model_fields_set:
        current_user.avatar_url = data.avatar_url

    db.commit()
    db.refresh(current_user)
    return _serialize_profile(current_user)


@router.put("/me/password", status_code=status.HTTP_200_OK)
def change_my_password(
    data: PasswordChangeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Đổi mật khẩu: phải nhập đúng mật khẩu hiện tại."""
    if not verify_password(data.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu hiện tại không đúng",
        )
    if verify_password(data.new_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới phải khác mật khẩu hiện tại",
        )

    current_user.password_hash = hash_password(data.new_password)
    db.commit()
    return {"message": "Đã đổi mật khẩu thành công"}


@router.post("/me/avatar", response_model=UserProfileOut)
@router.put("/me/avatar", response_model=UserProfileOut)
async def upload_my_avatar(
    file: UploadFile | None = File(default=None),
    avatar: UploadFile | None = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Tải ảnh đại diện lên server và lưu URL vào tài khoản.

    Nhận cả field `file` và `avatar` (frontend thử lần lượt) để không phụ thuộc tên field.
    """
    upload = file or avatar
    if upload is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Thiếu file ảnh (field file hoặc avatar)",
        )

    saved = save_uploaded_image(await upload.read())
    current_user.avatar_url = saved["url"]
    db.commit()
    db.refresh(current_user)
    return _serialize_profile(current_user)


@router.get("/me/articles/{article_id}", response_model=MyArticleOut)
def get_my_article(
    article_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Chi tiết một bài của chính mình ở mọi trạng thái.

    Dùng khi mở lại bản nháp đã lưu để lấy đúng nội dung trước khi gửi duyệt.
    """
    article = article_crud.get_article_by_id(db, article_id)
    if article is None or article.author_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy bài viết",
        )
    return _serialize_my_article(article)


@router.get("/me/articles", response_model=MyArticleListOut)
def list_my_articles(
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Bài viết của chính mình ở mọi trạng thái (pending/published/rejected), mới nhất trước."""
    items, total = article_crud.list_articles_for_admin(
        db,
        author_id=current_user.id,
        page=page,
        page_size=limit,
    )
    return MyArticleListOut(
        items=[_serialize_my_article(article) for article in items],
        total=total,
        page=page,
        limit=limit,
    )
