import asyncio
import unittest

import jwt
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401 - register all models with Base
from app.core.config import settings
from app.core.security import (
    create_access_token,
    extract_token_claims,
    get_current_user,
    get_optional_user,
    hash_password,
    require_admin,
    require_guest,
    require_member,
    require_roles,
    roles_required,
    verify_password,
)
from app.crud.user import create_user, get_user_by_email
from app.db.session import Base
from app.routers.auth import login, logout, register
from app.schemas.auth import LoginRequest, RegisterRequest


class AuthEndpointTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_public_registration_creates_member_and_returns_signed_token(self):
        data = RegisterRequest.model_validate({
            "name": "  News Reader  ",
            "email": "Reader@Example.com",
            "password": "StrongPass123",
            "role": "admin",
        })

        result = register(data, self.db)

        self.assertEqual(result.user.role, "member")
        self.assertEqual(result.user.name, "News Reader")
        self.assertEqual(result.user.email, "reader@example.com")
        user = get_user_by_email(self.db, "reader@example.com")
        self.assertEqual(user.full_name, "News Reader")
        self.assertEqual(user.status, "active")
        self.assertIsNone(user.avatar_url)
        self.assertNotEqual(user.password_hash, "StrongPass123")
        self.assertTrue({
            "users",
            "categories",
            "articles",
            "article_images",
            "comments",
            "tags",
            "article_tags",
            "revoked_tokens",
        }.issubset(Base.metadata.tables))
        claims = jwt.decode(result.access_token, settings.JWT_SECRET_KEY, algorithms=["HS256"])
        self.assertEqual(claims["role"], "member")
        self.assertEqual(claims["sub"], str(user.id))
        self.assertIn("jti", claims)

    def test_login_checks_password_and_duplicate_email_is_rejected(self):
        register(RegisterRequest(
            name="Member",
            email="member@example.com",
            password="StrongPass123",
        ), self.db)

        result = login(LoginRequest(email="MEMBER@example.com", password="StrongPass123"), self.db)
        self.assertEqual(result.user.role, "member")

        with self.assertRaises(HTTPException) as bad_password:
            login(LoginRequest(email="member@example.com", password="WrongPass123"), self.db)
        self.assertEqual(bad_password.exception.status_code, 401)

        with self.assertRaises(HTTPException) as duplicate:
            register(RegisterRequest(
                name="Another",
                email="member@example.com",
                password="AnotherPass123",
            ), self.db)
        self.assertEqual(duplicate.exception.status_code, 409)

    def test_login_and_token_check_account_status_active_and_locked(self):
        register(RegisterRequest(
            name="Locked User",
            email="locked@example.com",
            password="StrongPass123",
        ), self.db)

        user = get_user_by_email(self.db, "locked@example.com")
        self.assertIsNotNone(user)
        # Khóa tài khoản
        user.status = "locked"
        self.db.commit()

        # Đăng nhập với tài khoản bị khóa -> 403 Forbidden
        with self.assertRaises(HTTPException) as ctx:
            login(LoginRequest(email="locked@example.com", password="StrongPass123"), self.db)
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertIn("Tài khoản của bạn đã bị khóa", ctx.exception.detail)

        # Truy cập với token của tài khoản bị khóa -> 403 Forbidden
        token = create_access_token(user)
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        with self.assertRaises(HTTPException) as token_ctx:
            get_current_user(creds, self.db)
        self.assertEqual(token_ctx.exception.status_code, 403)
        self.assertIn("Tài khoản đã bị khóa", token_ctx.exception.detail)

    def test_logout_revokes_token_session(self):
        res = register(RegisterRequest(
            name="Logout User",
            email="logout@example.com",
            password="StrongPass123",
        ), self.db)
        token = res.access_token
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)

        user = get_current_user(creds, self.db)
        self.assertIsNotNone(user)

        # Hủy phiên khi đăng xuất
        logout_res = logout(creds, user, self.db)
        self.assertEqual(logout_res["message"], "Đăng xuất thành công")

        # Thử sử dụng lại token đã đăng xuất -> 401 Unauthorized
        with self.assertRaises(HTTPException) as ctx:
            get_current_user(creds, self.db)
        self.assertEqual(ctx.exception.status_code, 401)
        self.assertIn("thu hồi", ctx.exception.detail)

    def test_me_requires_valid_token_and_admin_dependency_checks_database_role(self):
        member_response = register(RegisterRequest(
            name="Member",
            email="member@example.com",
            password="StrongPass123",
        ), self.db)
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer",
            credentials=member_response.access_token,
        )
        member = get_current_user(credentials, self.db)
        self.assertEqual(member.role, "member")
        with self.assertRaises(HTTPException) as forbidden:
            require_admin(member)
        self.assertEqual(forbidden.exception.status_code, 403)

        with self.assertRaises(HTTPException) as unauthorized:
            get_current_user(None, self.db)
        self.assertEqual(unauthorized.exception.status_code, 401)

        token_without_expiration = jwt.encode(
            {"sub": str(member.id)},
            settings.JWT_SECRET_KEY,
            algorithm="HS256",
        )
        with self.assertRaises(HTTPException) as missing_expiration:
            get_current_user(
                HTTPAuthorizationCredentials(
                    scheme="Bearer",
                    credentials=token_without_expiration,
                ),
                self.db,
            )
        self.assertEqual(missing_expiration.exception.status_code, 401)

        admin = create_user(
            self.db,
            full_name="Admin",
            email="admin@example.com",
            password_hash=hash_password("AdminStrongPass123"),
            role="admin",
        )
        self.assertEqual(require_admin(admin).role, "admin")

    def test_role_dependencies_and_decorators(self):
        member = create_user(
            self.db,
            full_name="Member One",
            email="m1@example.com",
            password_hash=hash_password("MemberPass123"),
            role="member",
        )
        admin = create_user(
            self.db,
            full_name="Admin One",
            email="a1@example.com",
            password_hash=hash_password("AdminPass123"),
            role="admin",
        )

        # 1. Dependency require_guest
        self.assertIsNone(require_guest(None))
        with self.assertRaises(HTTPException) as ctx:
            require_guest(member)
        self.assertEqual(ctx.exception.status_code, 400)

        # 2. Dependency require_member (chấp nhận member và admin)
        self.assertEqual(require_member(member).id, member.id)
        self.assertEqual(require_member(admin).id, admin.id)

        # 3. Dependency require_admin (chỉ admin)
        self.assertEqual(require_admin(admin).id, admin.id)
        with self.assertRaises(HTTPException) as ctx:
            require_admin(member)
        self.assertEqual(ctx.exception.status_code, 403)

        # 4. Decorator @roles_required
        @roles_required("admin")
        def admin_action(user=None):
            return f"admin:{user.email}"

        @roles_required("member")
        def member_action(user=None):
            return f"member:{user.email}"

        @roles_required("guest")
        def guest_action(user=None):
            return "guest:ok"

        self.assertEqual(admin_action(user=admin), "admin:a1@example.com")
        with self.assertRaises(HTTPException):
            admin_action(user=member)

        self.assertEqual(member_action(user=member), "member:m1@example.com")
        self.assertEqual(member_action(user=admin), "member:a1@example.com")

        self.assertEqual(guest_action(user=None), "guest:ok")
        with self.assertRaises(HTTPException):
            guest_action(user=member)

        # Async function with decorator
        @roles_required("admin")
        async def async_admin(user=None):
            return "async-admin-ok"

        coro = async_admin(user=admin)
        self.assertTrue(asyncio.iscoroutine(coro))
        coro.close()

    def test_register_validation_input_constraints(self):
        # 1. Password must be at least 8 characters
        with self.assertRaises(ValidationError) as ctx:
            RegisterRequest(name="User", email="test@example.com", password="short")
        self.assertIn("Mật khẩu phải có tối thiểu 8 ký tự", str(ctx.exception))

        # 2. Email format validation
        with self.assertRaises(ValidationError):
            RegisterRequest(name="User", email="invalid-email-format", password="ValidPassword123")

        # 3. Empty or whitespace name validation
        with self.assertRaises(ValidationError) as ctx:
            RegisterRequest(name="   ", email="test@example.com", password="ValidPassword123")
        self.assertIn("Tên không được để trống", str(ctx.exception))

    def test_register_hashes_with_argon2_and_defaults_to_member_role(self):
        res = register(
            RegisterRequest(
                name="New Member",
                email="newmember@example.com",
                password="SecurePassword123",
            ),
            self.db,
        )
        self.assertEqual(res.user.role, "member")

        user = get_user_by_email(self.db, "newmember@example.com")
        self.assertIsNotNone(user)
        self.assertEqual(user.role, "member")
        # Password hashed with Argon2
        self.assertTrue(user.password_hash.startswith("$argon2id$"))
        # Verify hash matches original password
        self.assertTrue(verify_password("SecurePassword123", user.password_hash))
        self.assertFalse(verify_password("WrongPassword123", user.password_hash))


if __name__ == "__main__":
    unittest.main()
