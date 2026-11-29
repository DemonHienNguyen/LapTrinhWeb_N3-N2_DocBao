from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr


class UserAdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    full_name: str
    email: EmailStr
    avatar_url: str | None = None
    role: Literal["member", "admin"]
    status: Literal["active", "locked"]
    articles_count: int = 0
    created_at: datetime


class UserAdminListResponse(BaseModel):
    items: list[UserAdminOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class UpdateUserRoleRequest(BaseModel):
    role: Literal["member", "admin"]


class UpdateUserStatusRequest(BaseModel):
    status: Literal["active", "locked"]


class UpdateUserAdminRequest(BaseModel):
    role: Literal["member", "admin"] | None = None
    status: Literal["active", "locked"] | None = None
