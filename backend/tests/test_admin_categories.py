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
from app.routers.admin_categories import (
    create_admin_category,
    delete_admin_category,
    get_admin_category,
    list_admin_categories,
    update_admin_category,
)
from app.schemas.category import (
    CategoryCreateRequest,
    CategoryUpdateRequest,
)


class AdminCategoriesEndpointTests(unittest.TestCase):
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
            full_name="Admin User",
            email="admin@test.com",
            password_hash=hash_password("AdminPass123"),
            role="admin",
        )
        self.member = create_user(
            self.db,
            full_name="Member User",
            email="member@test.com",
            password_hash=hash_password("MemberPass123"),
            role="member",
        )

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_admin_permission_check(self):
        # 1. Member -> 403 Forbidden
        with self.assertRaises(HTTPException) as ctx:
            require_admin(self.member)
        self.assertEqual(ctx.exception.status_code, 403)

        # 2. Admin -> Hợp lệ
        self.assertEqual(require_admin(self.admin).role, "admin")

    def test_create_category_and_auto_generate_unique_slug(self):
        # 1. Thêm mới với tên tiếng Việt có dấu -> tự động sinh slug URL-friendly
        cat1 = create_admin_category(
            CategoryCreateRequest(name="Thời sự & Xã hội", description="Tin tức đời sống"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(cat1.name, "Thời sự & Xã hội")
        self.assertEqual(cat1.slug, "thoi-su-xa-hoi")
        self.assertEqual(cat1.articles_count, 0)

        # 2. Thêm mới với tên trùng lặp -> báo lỗi 400
        with self.assertRaises(HTTPException) as ctx:
            create_admin_category(
                CategoryCreateRequest(name="  thời sự & xã hội  "),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Tên chuyên mục đã tồn tại", ctx.exception.detail)

        # 3. Thêm mới chuyên mục khác nhưng có slug trùng -> tự động đánh hậu tố duy nhất (-1, -2)
        cat2 = create_admin_category(
            CategoryCreateRequest(name="Thời Sự Xã Hội 2026", slug="thoi-su-xa-hoi"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(cat2.slug, "thoi-su-xa-hoi-1")

        cat3 = create_admin_category(
            CategoryCreateRequest(name="Thời Sự Xã Hội Mới", slug="thoi-su-xa-hoi"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(cat3.slug, "thoi-su-xa-hoi-2")

    def test_update_category_name_and_auto_slug(self):
        cat = create_admin_category(
            CategoryCreateRequest(name="Bóng đá", description="Tin bóng đá"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(cat.slug, "bong-da")

        # 1. Đổi tên -> slug tự động cập nhật theo tên mới
        updated = update_admin_category(
            cat.id,
            CategoryUpdateRequest(name="Thể thao Quốc tế"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(updated.name, "Thể thao Quốc tế")
        self.assertEqual(updated.slug, "the-thao-quoc-te")

        # 2. Đổi chỉ description -> slug và name giữ nguyên
        updated_desc = update_admin_category(
            cat.id,
            CategoryUpdateRequest(description="Mô tả mới"),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(updated_desc.slug, "the-thao-quoc-te")
        self.assertEqual(updated_desc.description, "Mô tả mới")

        # 3. Đổi tên trùng với chuyên mục khác -> báo lỗi 400
        create_admin_category(
            CategoryCreateRequest(name="Kinh tế"),
            current_admin=self.admin,
            db=self.db,
        )
        with self.assertRaises(HTTPException) as ctx:
            update_admin_category(
                cat.id,
                CategoryUpdateRequest(name="Kinh tế"),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Tên chuyên mục đã tồn tại", ctx.exception.detail)

        # 4. Sửa chuyên mục không tồn tại -> 404
        with self.assertRaises(HTTPException) as ctx:
            update_admin_category(
                99999,
                CategoryUpdateRequest(name="Test"),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 404)

    def test_delete_category_constraint_when_articles_exist(self):
        cat = create_admin_category(
            CategoryCreateRequest(name="Công nghệ"),
            current_admin=self.admin,
            db=self.db,
        )

        # Gắn 1 bài viết vào chuyên mục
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

        # 1. Xóa chuyên mục đang có bài viết -> Bị từ chối với 400 Bad Request
        with self.assertRaises(HTTPException) as ctx:
            delete_admin_category(cat.id, current_admin=self.admin, db=self.db)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Không thể xóa chuyên mục này vì đang có 1 bài viết", ctx.exception.detail)

        # 2. Xóa bài viết trước, sau đó xóa chuyên mục -> Thành công
        self.db.delete(article)
        self.db.commit()

        del_res = delete_admin_category(cat.id, current_admin=self.admin, db=self.db)
        self.assertEqual(del_res["message"], "Đã xóa chuyên mục thành công")
        self.assertEqual(del_res["id"], cat.id)

        # 3. Xóa chuyên mục không tồn tại -> 404
        with self.assertRaises(HTTPException) as ctx:
            delete_admin_category(99999, current_admin=self.admin, db=self.db)
        self.assertEqual(ctx.exception.status_code, 404)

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

        # 1. Danh sách cho admin
        categories = list_admin_categories(current_admin=self.admin, db=self.db)
        self.assertEqual(len(categories), 1)
        self.assertEqual(categories[0].name, "Giải trí")
        self.assertEqual(categories[0].articles_count, 1)

        # 2. Chi tiết 1 chuyên mục
        detail = get_admin_category(cat.id, current_admin=self.admin, db=self.db)
        self.assertEqual(detail.id, cat.id)
        self.assertEqual(detail.articles_count, 1)


if __name__ == "__main__":
    unittest.main()
