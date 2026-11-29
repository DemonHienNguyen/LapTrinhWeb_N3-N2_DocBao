import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401 - register all models with Base
from app.core.security import hash_password
from app.crud import article as article_crud
from app.db.session import Base
from app.models.category import Category
from app.models.user import User
from app.routers import users as users_router


class MyArticleDetailTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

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
        self.db.add_all([self.member, self.other, self.category])
        self.db.commit()

        self.draft = article_crud.create_article(
            self.db,
            title="Bản nháp đang viết",
            slug="ban-nhap-dang-viet",
            summary="Tóm tắt bản nháp",
            content="<p>Nội dung bản nháp còn dang dở</p>",
            thumbnail_url=None,
            author_id=self.member.id,
            category_id=self.category.id,
            status="draft",
            tags=[],
        )

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_owner_gets_draft_content(self):
        result = users_router.get_my_article(
            article_id=self.draft.id, current_user=self.member, db=self.db
        )
        self.assertEqual(result.status, "draft")
        self.assertEqual(result.content, "<p>Nội dung bản nháp còn dang dở</p>")
        self.assertEqual(result.author.id, self.member.id)

    def test_other_user_cannot_read_article(self):
        with self.assertRaises(HTTPException) as ctx:
            users_router.get_my_article(
                article_id=self.draft.id, current_user=self.other, db=self.db
            )
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
