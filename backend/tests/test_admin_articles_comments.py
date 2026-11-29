import unittest

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401 - register all models with Base
from app.core.security import hash_password
from app.crud.user import create_user
from app.db.session import Base
from app.models.article import Article
from app.models.category import Category
from app.models.comment import Comment
from app.routers.admin import (
    approve_admin_article,
    delete_admin_article,
    delete_admin_comment,
    feature_admin_article,
    get_admin_article_detail,
    list_admin_articles,
    list_admin_comments,
    reject_admin_article,
    update_admin_article,
)
from app.schemas.admin import AdminArticleFeaturedRequest, AdminArticleRejectRequest
from app.schemas.article import ArticleWriteRequest


class AdminArticleAndCommentTests(unittest.TestCase):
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
        self.author = create_user(
            self.db,
            full_name="Member Author",
            email="author@example.com",
            password_hash=hash_password("MemberPass123"),
            role="member",
        )
        self.other_author = create_user(
            self.db,
            full_name="Other Author",
            email="other@example.com",
            password_hash=hash_password("MemberPass123"),
            role="member",
        )

        self.category = Category(name="Thời sự", slug="thoi-su")
        self.db.add(self.category)
        self.db.commit()
        self.db.refresh(self.category)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _make_article(self, title, slug, *, status_value="pending", author=None, featured=False):
        article = Article(
            title=title,
            slug=slug,
            summary="Sapo bài viết",
            content="<p>Nội dung bài viết</p>",
            author_id=(author or self.author).id,
            category_id=self.category.id,
            status=status_value,
            is_featured=featured,
        )
        self.db.add(article)
        self.db.commit()
        self.db.refresh(article)
        return article

    def _list_articles(self, **overrides):
        params = {
            "q": None,
            "article_status": None,
            "category_id": None,
            "author_id": None,
            "page": 1,
            "page_size": 10,
            "current_admin": self.admin,
            "db": self.db,
        }
        params.update(overrides)
        return list_admin_articles(**params)

    # ==========================================
    # 1. Lọc / tìm kiếm / phân trang
    # ==========================================
    def test_list_admin_articles_filters_by_status_search_and_pagination(self):
        pending = self._make_article("Bài chờ duyệt", "bai-cho-duyet")
        published = self._make_article("Bài đã đăng", "bai-da-dang", status_value="published")
        self._make_article("Bài bị trả", "bai-bi-tra", status_value="rejected")

        all_articles = self._list_articles()
        self.assertEqual(all_articles.total, 3)

        pending_only = self._list_articles(article_status="pending")
        self.assertEqual([a.id for a in pending_only.items], [pending.id])

        published_only = self._list_articles(article_status="published")
        self.assertEqual([a.id for a in published_only.items], [published.id])

        rejected_only = self._list_articles(article_status="rejected")
        self.assertEqual(rejected_only.total, 1)

        searched = self._list_articles(q="đã đăng")
        self.assertEqual([a.slug for a in searched.items], ["bai-da-dang"])

        by_author = self._list_articles(author_id=self.author.id)
        self.assertEqual(by_author.total, 3)

        paged = self._list_articles(page=1, page_size=2)
        self.assertEqual(len(paged.items), 2)
        self.assertEqual(paged.total, 3)
        self.assertEqual(paged.total_pages, 2)

    # ==========================================
    # 2. Duyệt / Từ chối
    # ==========================================
    def test_approve_article_publishes_and_clears_reason(self):
        article = self._make_article("Bài cần duyệt", "bai-can-duyet")
        article.rejection_reason = "Lý do cũ"
        self.db.commit()

        detail = approve_admin_article(article.id, current_admin=self.admin, db=self.db)
        self.assertEqual(detail.status, "published")
        self.assertIsNone(detail.rejection_reason)
        self.assertEqual(detail.slug, "bai-can-duyet")

        listed = self._list_articles(article_status="published")
        self.assertEqual([a.id for a in listed.items], [article.id])

    def test_reject_article_requires_reason_and_unfeatures(self):
        article = self._make_article(
            "Bài nổi bật", "bai-noi-bat", status_value="published", featured=True
        )

        detail = reject_admin_article(
            article.id,
            AdminArticleRejectRequest(reason="  Thiếu   nguồn trích dẫn  "),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(detail.status, "rejected")
        self.assertEqual(detail.rejection_reason, "Thiếu nguồn trích dẫn")
        self.assertFalse(detail.is_featured)

        with self.assertRaises(ValidationError):
            AdminArticleRejectRequest(reason="   ")

        with self.assertRaises(HTTPException) as not_found:
            reject_admin_article(
                99999,
                AdminArticleRejectRequest(reason="Không tồn tại"),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(not_found.exception.status_code, 404)

    # ==========================================
    # 3. Bật / tắt is_featured
    # ==========================================
    def test_toggle_featured_only_for_published_articles(self):
        published = self._make_article("Bài đã đăng", "bai-da-dang", status_value="published")
        featured = feature_admin_article(
            published.id,
            AdminArticleFeaturedRequest(is_featured=True),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertTrue(featured.is_featured)

        unfeatured = feature_admin_article(
            published.id,
            AdminArticleFeaturedRequest(is_featured=False),
            current_admin=self.admin,
            db=self.db,
        )
        self.assertFalse(unfeatured.is_featured)

        pending = self._make_article("Bài chờ duyệt", "bai-cho-duyet")
        with self.assertRaises(HTTPException) as invalid:
            feature_admin_article(
                pending.id,
                AdminArticleFeaturedRequest(is_featured=True),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(invalid.exception.status_code, 400)

    # ==========================================
    # 4. Sửa / Xoá mọi bài
    # ==========================================
    def test_admin_can_update_any_article_and_html_is_sanitized(self):
        article = self._make_article(
            "Bài của người khác",
            "bai-cua-nguoi-khac",
            status_value="published",
            author=self.other_author,
        )

        updated = update_admin_article(
            article.id,
            ArticleWriteRequest(
                title="  Tiêu đề   đã sửa  ",
                sapo="Sapo mới",
                content='<p>Nội dung mới</p><script>alert(1)</script><img src="javascript:alert(1)">',
                category_id=self.category.id,
                tags=["Bóng đá", "bóng đá", "AI"],
            ),
            current_admin=self.admin,
            db=self.db,
        )

        self.assertEqual(updated.title, "Tiêu đề đã sửa")
        self.assertEqual(updated.summary, "Sapo mới")
        self.assertNotIn("<script", updated.content)
        self.assertNotIn("javascript:", updated.content)
        self.assertIn("<p>Nội dung mới</p>", updated.content)
        self.assertEqual(updated.status, "published")
        self.assertEqual(updated.slug, "bai-cua-nguoi-khac")
        self.assertEqual(updated.author.id, self.other_author.id)
        self.assertEqual([tag.name for tag in updated.tags], ["Bóng đá", "AI"])

        # Gán cho tác giả không tồn tại -> 400
        with self.assertRaises(HTTPException) as invalid_author:
            update_admin_article(
                article.id,
                ArticleWriteRequest(
                    title="Tiêu đề",
                    content="<p>Nội dung</p>",
                    category_id=self.category.id,
                    author_id=99999,
                ),
                current_admin=self.admin,
                db=self.db,
            )
        self.assertEqual(invalid_author.exception.status_code, 400)

        detail = get_admin_article_detail(article.id, current_admin=self.admin, db=self.db)
        self.assertEqual(detail.title, "Tiêu đề đã sửa")

    def test_admin_can_delete_any_article(self):
        article = self._make_article(
            "Bài sẽ bị xoá", "bai-se-bi-xoa", author=self.other_author
        )
        result = delete_admin_article(article.id, current_admin=self.admin, db=self.db)
        self.assertEqual(result["id"], article.id)

        with self.assertRaises(HTTPException) as not_found:
            get_admin_article_detail(article.id, current_admin=self.admin, db=self.db)
        self.assertEqual(not_found.exception.status_code, 404)

    # ==========================================
    # 5. Bình luận
    # ==========================================
    def test_list_comments_newest_first_with_filters(self):
        article = self._make_article("Bài có bình luận", "bai-co-binh-luan")
        other_article = self._make_article("Bài khác", "bai-khac")

        first = Comment(article_id=article.id, user_id=self.author.id, content="Bình luận cũ")
        second = Comment(article_id=article.id, user_id=self.other_author.id, content="Bình luận mới")
        third = Comment(article_id=other_article.id, user_id=self.author.id, content="Spam quảng cáo")
        self.db.add_all([first, second, third])
        self.db.commit()
        self.db.refresh(first)
        self.db.refresh(second)
        self.db.refresh(third)

        listing = list_admin_comments(
            q=None,
            article_id=None,
            page=1,
            page_size=10,
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(listing.total, 3)
        self.assertEqual([c.id for c in listing.items], [third.id, second.id, first.id])
        self.assertEqual(listing.items[0].user.email, "author@example.com")
        self.assertEqual(listing.items[0].article.slug, "bai-khac")

        by_article = list_admin_comments(
            q=None,
            article_id=article.id,
            page=1,
            page_size=10,
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual([c.id for c in by_article.items], [second.id, first.id])

        by_keyword = list_admin_comments(
            q="quảng cáo",
            article_id=None,
            page=1,
            page_size=10,
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual([c.id for c in by_keyword.items], [third.id])

        paged = list_admin_comments(
            q=None,
            article_id=None,
            page=1,
            page_size=2,
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(len(paged.items), 2)
        self.assertEqual(paged.total_pages, 2)

    def test_delete_comment_and_missing_comment(self):
        article = self._make_article("Bài có bình luận", "bai-co-binh-luan")
        comment = Comment(article_id=article.id, user_id=self.author.id, content="Nội dung vi phạm")
        self.db.add(comment)
        self.db.commit()
        self.db.refresh(comment)

        result = delete_admin_comment(comment.id, current_admin=self.admin, db=self.db)
        self.assertEqual(result["id"], comment.id)

        listing = list_admin_comments(
            q=None,
            article_id=None,
            page=1,
            page_size=10,
            current_admin=self.admin,
            db=self.db,
        )
        self.assertEqual(listing.total, 0)

        with self.assertRaises(HTTPException) as not_found:
            delete_admin_comment(comment.id, current_admin=self.admin, db=self.db)
        self.assertEqual(not_found.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
