import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401 - register all models with Base
from app.core.security import hash_password
from app.db.session import Base
from app.models.article import Article
from app.models.category import Category
from app.models.tag import Tag
from app.models.user import User
from app.routers import articles as articles_router
from app.schemas.article import ArticleWriteRequest


class ArticleWriteEndpointTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

        self.admin = User(
            full_name="Admin",
            email="admin@example.com",
            password_hash=hash_password("AdminPass123"),
            role="admin",
        )
        self.member = User(
            full_name="Member",
            email="member@example.com",
            password_hash=hash_password("MemberPass123"),
            role="member",
        )
        self.other = User(
            full_name="Other",
            email="other@example.com",
            password_hash=hash_password("OtherPass123"),
            role="member",
        )
        self.category = Category(name="Công nghệ", slug="cong-nghe")
        self.db.add_all([self.admin, self.member, self.other, self.category])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _payload(self, **overrides) -> ArticleWriteRequest:
        data = {
            "title": "Tiêu đề bài viết mới",
            "sapo": "Sapo ngắn gọn",
            "content": "<p>Nội dung <strong>bài viết</strong></p>",
            "category_id": self.category.id,
            "tags": ["AI", "ai", "Python"],
        }
        data.update(overrides)
        return ArticleWriteRequest(**data)

    def test_member_create_is_pending_sanitized_and_auto_tagged(self):
        payload = self._payload(
            content=(
                '<p onclick="steal()">Nội dung</p>'
                '<script>alert(1)</script>'
                '<img src="https://example.com/a.png" onerror="alert(2)">'
                '<a href="javascript:alert(3)">link</a>'
            )
        )
        result = articles_router.create_article(
            data=payload, current_user=self.member, db=self.db
        )

        self.assertEqual(result.status, "pending")
        self.assertEqual(result.author.id, self.member.id)
        self.assertNotIn("<script", result.content)
        self.assertNotIn("onclick", result.content)
        self.assertNotIn("onerror", result.content)
        self.assertNotIn("javascript:", result.content)
        self.assertIn("<p>Nội dung</p>", result.content)
        self.assertIn('<img src="https://example.com/a.png">', result.content)

        # Tag trùng (không phân biệt hoa/thường) chỉ tạo 1 lần
        self.assertEqual(sorted(tag.name for tag in result.tags), ["AI", "Python"])
        tag_names = list(self.db.scalars(select(Tag.name).order_by(Tag.name)))
        self.assertEqual(sorted(tag_names), ["AI", "Python"])
        self.assertEqual(result.summary, "Sapo ngắn gọn")
        self.assertEqual(result.slug, "tieu-de-bai-viet-moi")

    def test_admin_create_is_published_and_can_assign_author(self):
        result = articles_router.create_article(
            data=self._payload(author_id=self.member.id),
            current_user=self.admin,
            db=self.db,
        )
        self.assertEqual(result.status, "published")
        self.assertEqual(result.author.id, self.member.id)

    def test_member_cannot_create_for_another_author(self):
        with self.assertRaises(HTTPException) as ctx:
            articles_router.create_article(
                data=self._payload(author_id=self.other.id),
                current_user=self.member,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 403)

    def test_unknown_category_is_rejected(self):
        with self.assertRaises(HTTPException) as ctx:
            articles_router.create_article(
                data=self._payload(category_id=9999),
                current_user=self.member,
                db=self.db,
            )
        self.assertEqual(ctx.exception.status_code, 400)

    def _create_published_article(self, author: User, slug: str = "bai-da-duyet") -> Article:
        article = Article(
            title="Bài đã duyệt",
            slug=slug,
            summary="Sapo cũ",
            content="<p>Nội dung cũ</p>",
            author_id=author.id,
            category_id=self.category.id,
            status="published",
        )
        self.db.add(article)
        self.db.commit()
        return article

    def test_member_editing_published_article_moves_it_back_to_pending(self):
        article = self._create_published_article(self.member)

        result = articles_router.update_article(
            article.id,
            data=self._payload(
                title="Bài đã sửa",
                content='<p>Sửa nội dung</p><script>alert(1)</script>',
                tags=["FastAPI"],
            ),
            current_user=self.member,
            db=self.db,
        )

        self.assertEqual(result.status, "pending")
        self.assertNotIn("<script", result.content)
        self.assertEqual([tag.name for tag in result.tags], ["FastAPI"])
        # Slug giữ nguyên để không phá vỡ đường dẫn cũ
        self.assertEqual(result.slug, article.slug)

    def test_admin_editing_published_article_keeps_status(self):
        article = self._create_published_article(self.member)

        result = articles_router.update_article(
            article.id,
            data=self._payload(),
            current_user=self.admin,
            db=self.db,
        )
        self.assertEqual(result.status, "published")

    def test_member_cannot_edit_or_delete_others_article(self):
        article = self._create_published_article(self.other, slug="bai-cua-nguoi-khac")

        with self.assertRaises(HTTPException) as update_ctx:
            articles_router.update_article(
                article.id,
                data=self._payload(),
                current_user=self.member,
                db=self.db,
            )
        self.assertEqual(update_ctx.exception.status_code, 403)

        with self.assertRaises(HTTPException) as delete_ctx:
            articles_router.delete_article(
                article.id, current_user=self.member, db=self.db
            )
        self.assertEqual(delete_ctx.exception.status_code, 403)

        # Admin được sửa bài của member khác
        updated = articles_router.update_article(
            article.id,
            data=self._payload(title="Admin sửa"),
            current_user=self.admin,
            db=self.db,
        )
        self.assertEqual(updated.title, "Admin sửa")

    def test_delete_own_article_and_missing_article(self):
        article = self._create_published_article(self.member, slug="bai-se-xoa")
        result = articles_router.delete_article(
            article.id, current_user=self.member, db=self.db
        )
        self.assertEqual(result["id"], article.id)
        self.assertIsNone(self.db.get(Article, article.id))

        with self.assertRaises(HTTPException) as ctx:
            articles_router.delete_article(
                article.id, current_user=self.member, db=self.db
            )
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
