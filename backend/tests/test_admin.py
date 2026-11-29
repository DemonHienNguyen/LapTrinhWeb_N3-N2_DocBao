import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401
from app.core.security import hash_password, require_admin
from app.crud.user import create_user
from app.db.session import Base
from app.models.article import Article
from app.models.category import Category
from app.routers.admin import (
    create_admin_category,
    delete_admin_category,
    get_admin_category,
    get_admin_user_detail,
    list_admin_categories,
    list_admin_users,
    update_admin_category,
    update_admin_user,
    update_admin_user_role,
    update_admin_user_status,
)
from app.schemas.category import (
    CategoryCreateRequest,
    CategoryUpdateRequest,
)
from app.schemas.user import (
    UpdateUserAdminRequest,
    UpdateUserRoleRequest,
    UpdateUserStatusRequest,
)


class AdminRouterTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

        self.admin = create_user(
            self.db,
            full_name="Super Admin",
            email="admin@newspaper.com",
            password_hash=hash_password("AdminPass123"),
            role="admin",
        )
        self.member = create_user(
            self.db,
            full_name="John Doe",
            email="john@example.com",
            password_hash=hash_password("MemberPass123"),
            role="member",
        )

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    # ==========================================
    # 1. Tests Phân Quyền Admin
    # ==========================================
    def test_permission_dependency_check(self):
        with self.assertRaises(HTTPException) as forbidden:
            require_admin(self.member)
        self.assertEqual(forbidden.exception.status_code, 403)
        self.assertEqual(require_admin(self.admin).role, "admin")

    # ==========================================
    # 2. Tests Quản lý User (/admin/users)
    # ==========================================
    def test_list_admin_users_and_filters_and_article_counts(self):
        cat = Category(name="Thời sự", slug="thoi-su")
        self.db.add(cat)
        self.db.commit()
        self.db.refresh(cat)

        art1 = Article(
            title="Bài viết 1",
            slug="bai-viet-1",
            content="Nội dung bài viết 1",
            author_id=self.member.id,
            category_id=cat.id,
            status="published",
        )
        art2 = Article(
            title="Bài viết 2",
            slug="bai-viet-2",
            content="Nội dung bài viết 2",
            author_id=self.member.id,
            category_id=cat.id,
            status="pending",
        )
        self.db.add_all([art1, art2])

        locked_user = create_user(
            self.db,
            full_name="Locked Reader",
            email="locked@test.com",
            password_hash=hash_password("Pass123456"),
            role="member",
        )
        locked_user.status = "locked"
        self.db.commit()

        # Lấy danh sách mặc định
        res = list_admin_users(
            q=None,
            search=None,
            role=None,
            user_status=None,
            page=1,
            page_size=10,
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(res.total, 3)
        user_items = {u.email: u for u in res.items}
        self.assertEqual(user_items["john@example.com"].articles_count, 2)
        self.assertEqual(user_items["admin@newspaper.com"].articles_count, 0)
        self.assertEqual(user_items["locked@test.com"].articles_count, 0)

        # Tìm kiếm theo tên & email
        res_name = list_admin_users(q="John", current_admin=self.admin, db=self.db)
        self.assertEqual(res_name.total, 1)
        self.assertEqual(res_name.items[0].email, "john@example.com")

        res_email = list_admin_users(q="newspaper.com", current_admin=self.admin, db=self.db)
        self.assertEqual(res_email.total, 1)

        # Lọc theo vai trò & trạng thái
        res_role = list_admin_users(role="admin", current_admin=self.admin, db=self.db)
        self.assertEqual(res_role.total, 1)
        res_locked = list_admin_users(user_status="locked", current_admin=self.admin, db=self.db)
        self.assertEqual(res_locked.total, 1)

        # Phân trang
        res_page = list_admin_users(page=1, page_size=2, current_admin=self.admin, db=self.db)
        self.assertEqual(len(res_page.items), 2)
        self.assertEqual(res_page.total, 3)
        self.assertEqual(res_page.total_pages, 2)

    def test_get_user_detail(self):
        detail = get_admin_user_detail(self.member.id, current_admin=self.admin, db=self.db)
        self.assertEqual(detail.email, "john@example.com")
        self.assertEqual(detail.articles_count, 0)

        with self.assertRaises(HTTPException) as not_found:
            get_admin_user_detail(99999, current_admin=self.admin, db=self.db)
        self.assertEqual(not_found.exception.status_code, 404)

    def test_update_user_role(self):
        updated = update_admin_user_role(
            self.member.id,
            UpdateUserRoleRequest(role="admin"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(updated.role, "admin")

        # Chặn tự hạ quyền
        with self.assertRaises(HTTPException) as self_demote:
            update_admin_user_role(
                self.admin.id,
                UpdateUserRoleRequest(role="member"),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(self_demote.exception.status_code, 400)

    def test_lock_and_unlock_user_and_prevent_self_lock(self):
        # Khóa
        locked = update_admin_user_status(
            self.member.id,
            UpdateUserStatusRequest(status="locked"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(locked.status, "locked")

        # Mở khóa
        unlocked = update_admin_user_status(
            self.member.id,
            UpdateUserStatusRequest(status="active"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(unlocked.status, "active")

        # Chặn admin tự khóa chính mình
        with self.assertRaises(HTTPException) as self_lock:
            update_admin_user_status(
                self.admin.id,
                UpdateUserStatusRequest(status="locked"),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(self_lock.exception.status_code, 400)
        self.assertIn("Admin không thể tự khóa tài khoản", self_lock.exception.detail)

        # Chặn tự khóa và tự hạ quyền qua update_admin_user tổng hợp
        with self.assertRaises(HTTPException):
            update_admin_user(
                self.admin.id,
                UpdateUserAdminRequest(status="locked"),
                current_admin=self.admin,
                db=self.db,
            )
        with self.assertRaises(HTTPException):
            update_admin_user(
                self.admin.id,
                UpdateUserAdminRequest(role="member"),
                current_admin=self.admin,
                db=self.db,
            )

    # ==========================================
    # 3. Tests Quản lý Chuyên Mục (/admin/categories)
    # ==========================================
    def test_create_category_and_auto_generate_unique_slug(self):
        cat1 = create_admin_category(
            CategoryCreateRequest(name="Thời sự & Xã hội", description="Tin đời sống"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(cat1.name, "Thời sự & Xã hội")
        self.assertEqual(cat1.slug, "thoi-su-xa-hoi")

        # Chặn trùng tên
        with self.assertRaises(HTTPException) as ctx:
            create_admin_category(
                CategoryCreateRequest(name="  thời sự & xã hội  "),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 400)

        # Trùng slug -> tự thêm suffix -1, -2
        cat2 = create_admin_category(
            CategoryCreateRequest(name="Thời Sự Xã Hội 2026", slug="thoi-su-xa-hoi"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(cat2.slug, "thoi-su-xa-hoi-1")

    def test_update_category_name_and_auto_slug(self):
        cat = create_admin_category(
            CategoryCreateRequest(name="Bóng đá"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(cat.slug, "bong-da")

        # Đổi tên -> slug tự động cập nhật
        updated = update_admin_category(
            cat.id,
            CategoryUpdateRequest(name="Thể thao Quốc tế"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(updated.name, "Thể thao Quốc tế")
        self.assertEqual(updated.slug, "the-thao-quoc-te")

    def test_delete_category_constraint_when_articles_exist(self):
        cat = create_admin_category(
            CategoryCreateRequest(name="Công nghệ"),
            current_admin=self.admin,
            db=self.db,
        )

        article = Article(
            title="Sự bùng nổ của AI",
            slug="su-bung-no-cua-ai",
            content="Nội dung bài viết về AI",
            author_id=self.member.id,
            category_id=cat.id,
            status="published",
        )
        self.db.add(article)
        self.db.commit()

        # Chặn xóa chuyên mục đang có bài viết
        with self.assertRaises(HTTPException) as ctx:
            delete_admin_category(cat.id, current_admin=self.admin, db=self.db)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Không thể xóa chuyên mục này vì đang có 1 bài viết", ctx.exception.detail)

        # Xóa bài viết trước -> xóa chuyên mục thành công
        self.db.delete(article)
        self.db.commit()

        del_res = delete_admin_category(cat.id, current_admin=self.admin, db=self.db)
        self.assertEqual(del_res["message"], "Đã xóa chuyên mục thành công")

    def test_list_and_get_admin_categories(self):
        cat = create_admin_category(
            CategoryCreateRequest(name="Giải trí"),
            current_admin=self.admin,
            db=self.db,
        )
        art = Article(
            title="Phim hay cuối tuần",
            slug="phim-hay-cuoi-tuan",
            content="Top phim hay",
            author_id=self.member.id,
            category_id=cat.id,
            status="published",
        )
        self.db.add(art)
        self.db.commit()

        categories = list_admin_categories(current_admin=self.admin, db=self.db)
        self.assertEqual(len(categories), 1)
        self.assertEqual(categories[0].articles_count, 1)

        detail = get_admin_category(cat.id, current_admin=self.admin, db=self.db)
        self.assertEqual(detail.articles_count, 1)


if __name__ == "__main__":
    unittest.main()
