import unittest
from datetime import datetime, timedelta, timezone

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401 - register all models with Base
from app.core.config import settings
from app.core.security import JWT_ALGORITHM, create_access_token, hash_password
from app.db.session import Base, get_db
from app.main import app
from app.models.article import Article
from app.models.category import Category
from app.models.comment import Comment
from app.models.user import User


class CommentEndpointTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(
            bind=self.engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )
        self.db: Session = self.SessionLocal()

        def override_get_db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

        self.author = User(
            full_name="Editor",
            email="editor@example.com",
            password_hash=hash_password("StrongPass123"),
            role="member",
            status="active",
        )
        self.other_user = User(
            full_name="Reader",
            email="reader@example.com",
            password_hash=hash_password("StrongPass123"),
            role="member",
            status="active",
        )
        self.admin_user = User(
            full_name="Admin",
            email="admin@example.com",
            password_hash=hash_password("StrongPass123"),
            role="admin",
            status="active",
        )
        self.locked_user = User(
            full_name="Locked User",
            email="locked@example.com",
            password_hash=hash_password("StrongPass123"),
            role="member",
            status="locked",
        )
        self.category = Category(name="Công nghệ", slug="cong-nghe")
        self.db.add_all(
            [self.author, self.other_user, self.admin_user, self.locked_user, self.category]
        )
        self.db.flush()

        self.article = Article(
            title="Bài viết công nghệ",
            slug="bai-viet-cong-nghe",
            summary="Tóm tắt",
            content="<p>Nội dung</p>",
            author_id=self.author.id,
            category_id=self.category.id,
            status="published",
        )
        self.other_article = Article(
            title="Bài viết thứ hai",
            slug="bai-viet-thu-hai",
            summary="Tóm tắt 2",
            content="<p>Nội dung 2</p>",
            author_id=self.author.id,
            category_id=self.category.id,
            status="published",
        )
        self.pending_article = Article(
            title="Bài chờ duyệt",
            slug="bai-cho-duyet",
            summary="Chờ duyệt",
            content="<p>Pending</p>",
            author_id=self.author.id,
            category_id=self.category.id,
            status="pending",
        )
        self.rejected_article = Article(
            title="Bài bị từ chối",
            slug="bai-bi-tu-choi",
            summary="Từ chối",
            content="<p>Rejected</p>",
            author_id=self.author.id,
            category_id=self.category.id,
            status="rejected",
        )
        self.db.add_all(
            [
                self.article,
                self.other_article,
                self.pending_article,
                self.rejected_article,
            ]
        )
        self.db.commit()

        self.author_token = create_access_token(self.author)
        self.other_token = create_access_token(self.other_user)
        self.admin_token = create_access_token(self.admin_user)
        self.locked_token = create_access_token(self.locked_user)

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()
        self.engine.dispose()

    def _auth_header(self, token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    # ==========================================
    # GET /api/articles/{article_id}/comments
    # ==========================================
    def test_get_comments_success_order_isolation_and_no_sensitive_fields(self):
        t1 = datetime(2026, 1, 1, 10, 0, 0)
        t2 = datetime(2026, 1, 1, 11, 0, 0)
        c1 = Comment(
            article_id=self.article.id,
            user_id=self.author.id,
            content="Bình luận cũ",
            created_at=t1,
        )
        c2 = Comment(
            article_id=self.article.id,
            user_id=self.other_user.id,
            content="Bình luận mới",
            created_at=t2,
        )
        c_other = Comment(
            article_id=self.other_article.id,
            user_id=self.author.id,
            content="Bình luận bài khác",
            created_at=t2,
        )
        self.db.add_all([c1, c2, c_other])
        self.db.commit()

        response = self.client.get(f"/api/articles/{self.article.id}/comments")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data), 2)
        # Mới nhất trước
        self.assertEqual([item["id"] for item in data], [c2.id, c1.id])
        self.assertEqual(data[0]["content"], "Bình luận mới")
        self.assertEqual(data[0]["user"]["full_name"], "Reader")
        # Không chứa dữ liệu nhạy cảm
        self.assertNotIn("password_hash", data[0]["user"])
        self.assertNotIn("email", data[0]["user"])

    def test_get_comments_not_found_or_unpublished_returns_404(self):
        self.assertEqual(self.client.get("/api/articles/999999/comments").status_code, 404)
        self.assertEqual(
            self.client.get(f"/api/articles/{self.pending_article.id}/comments").status_code,
            404,
        )
        self.assertEqual(
            self.client.get(f"/api/articles/{self.rejected_article.id}/comments").status_code,
            404,
        )

    # ==========================================
    # POST /api/articles/{article_id}/comments
    # ==========================================
    def test_post_comment_requires_valid_active_jwt(self):
        url = f"/api/articles/{self.article.id}/comments"

        # Không có token -> 401
        res_no_token = self.client.post(url, json={"content": "Xin chào"})
        self.assertEqual(res_no_token.status_code, 401)

        # Token không hợp lệ -> 401
        res_bad_token = self.client.post(
            url,
            json={"content": "Xin chào"},
            headers=self._auth_header("invalid.jwt.token"),
        )
        self.assertEqual(res_bad_token.status_code, 401)

        # Token hết hạn -> 401
        expired_token = jwt.encode(
            {
                "sub": str(self.other_user.id),
                "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
            },
            settings.JWT_SECRET_KEY,
            algorithm=JWT_ALGORITHM,
        )
        res_expired = self.client.post(
            url,
            json={"content": "Xin chào"},
            headers=self._auth_header(expired_token),
        )
        self.assertEqual(res_expired.status_code, 401)

        # Tài khoản bị khóa -> 403
        res_locked = self.client.post(
            url,
            json={"content": "Xin chào"},
            headers=self._auth_header(self.locked_token),
        )
        self.assertEqual(res_locked.status_code, 403)

    def test_post_comment_not_found_or_unpublished_returns_404(self):
        headers = self._auth_header(self.other_token)
        self.assertEqual(
            self.client.post(
                "/api/articles/999999/comments",
                json={"content": "Hợp lệ"},
                headers=headers,
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                f"/api/articles/{self.pending_article.id}/comments",
                json={"content": "Hợp lệ"},
                headers=headers,
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                f"/api/articles/{self.rejected_article.id}/comments",
                json={"content": "Hợp lệ"},
                headers=headers,
            ).status_code,
            404,
        )

    def test_post_comment_validation_xss_and_spoof_user_id(self):
        url = f"/api/articles/{self.article.id}/comments"
        headers = self._auth_header(self.other_token)

        # Rỗng, chỉ khoảng trắng, vượt 1000 ký tự -> 422
        for bad_content in ["", "   \n\t  ", "a" * 1001]:
            res = self.client.post(url, json={"content": bad_content}, headers=headers)
            self.assertEqual(res.status_code, 422)

        # XSS payload + cố tình gửi user_id giả mạo -> lưu user_id từ JWT và escape XSS
        res_ok = self.client.post(
            url,
            json={
                "content": "  <script>alert(1)</script> Hay quá!  ",
                "user_id": self.author.id,
            },
            headers=headers,
        )
        self.assertEqual(res_ok.status_code, 201)
        body = res_ok.json()
        self.assertEqual(body["user_id"], self.other_user.id)
        self.assertEqual(body["user"]["id"], self.other_user.id)
        self.assertEqual(body["user"]["full_name"], "Reader")
        self.assertEqual(
            body["content"],
            "&lt;script&gt;alert(1)&lt;/script&gt; Hay quá!",
        )
        self.assertNotIn("<script>", body["content"])

    # ==========================================
    # DELETE /api/comments/{comment_id}
    # ==========================================
    def test_delete_comment_permissions_and_admin_separation(self):
        create_res = self.client.post(
            f"/api/articles/{self.article.id}/comments",
            json={"content": "Bình luận cần kiểm tra xóa"},
            headers=self._auth_header(self.other_token),
        )
        self.assertEqual(create_res.status_code, 201)
        comment_id = create_res.json()["id"]

        # Không có token -> 401
        self.assertEqual(
            self.client.delete(f"/api/comments/{comment_id}").status_code,
            401,
        )

        # Bình luận không tồn tại -> 404
        self.assertEqual(
            self.client.delete(
                "/api/comments/999999",
                headers=self._auth_header(self.other_token),
            ).status_code,
            404,
        )

        # Người khác xóa -> 403
        self.assertEqual(
            self.client.delete(
                f"/api/comments/{comment_id}",
                headers=self._auth_header(self.author_token),
            ).status_code,
            403,
        )

        # Admin không xóa qua endpoint cá nhân của user -> 403 (Admin dùng /api/admin/comments/{id})
        self.assertEqual(
            self.client.delete(
                f"/api/comments/{comment_id}",
                headers=self._auth_header(self.admin_token),
            ).status_code,
            403,
        )

        # Chủ bình luận xóa thành công -> 204
        del_ok = self.client.delete(
            f"/api/comments/{comment_id}",
            headers=self._auth_header(self.other_token),
        )
        self.assertEqual(del_ok.status_code, 204)

        # Sau khi xóa, GET không còn trả bình luận đó
        list_after = self.client.get(f"/api/articles/{self.article.id}/comments")
        self.assertEqual(list_after.status_code, 200)
        self.assertEqual(list_after.json(), [])

        # Admin xóa qua endpoint quản trị /api/admin/comments/{id} vẫn hoạt động bình thường
        create_res_2 = self.client.post(
            f"/api/articles/{self.article.id}/comments",
            json={"content": "Bình luận để admin xóa"},
            headers=self._auth_header(self.other_token),
        )
        comment_id_2 = create_res_2.json()["id"]
        admin_del = self.client.delete(
            f"/api/admin/comments/{comment_id_2}",
            headers=self._auth_header(self.admin_token),
        )
        self.assertEqual(admin_del.status_code, 200)


if __name__ == "__main__":
    unittest.main()
