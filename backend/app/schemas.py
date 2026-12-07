from pydantic import BaseModel, EmailStr, Field
from typing import Literal

class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_-]+$")
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)

class LoginIn(BaseModel):
    identity: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)

class ChallengeIn(BaseModel):
    slug: str = Field(min_length=3, max_length=80, pattern=r"^[a-z0-9-]+$")
    title: str = Field(min_length=2, max_length=120)
    category: str = Field(min_length=2, max_length=40)
    difficulty: Literal["easy", "medium", "hard", "insane"] = "easy"
    points: int = Field(ge=1, le=10000)
    description: str = Field(min_length=5, max_length=10000)
    flag: str = Field(min_length=4, max_length=256)
    published: bool = False

class UserRoleIn(BaseModel):
    role: Literal["admin", "ctf_manager", "challenge_author", "moderator", "support", "player"]
    is_active: bool = True

class SettingIn(BaseModel):
    value: dict | list | str | int | bool

class SubmitFlagIn(BaseModel):
    flag: str = Field(min_length=1, max_length=256)


class ChallengeUpdateIn(BaseModel):
    slug: str = Field(min_length=3, max_length=80, pattern=r"^[a-z0-9-]+$")
    title: str = Field(min_length=2, max_length=120)
    category: str = Field(min_length=2, max_length=40)
    difficulty: Literal["easy", "medium", "hard", "insane"] = "easy"
    points: int = Field(ge=1, le=10000)
    description: str = Field(min_length=5, max_length=10000)
    flag: str | None = Field(default=None, min_length=4, max_length=256)
    published: bool = False


class VerificationResendIn(BaseModel):
    identity: str = Field(min_length=3, max_length=255)


class ProfileUpdateIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    username: str | None = Field(default=None, min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_-]+$")
    email: EmailStr | None = None
    new_password: str | None = Field(default=None, min_length=12, max_length=128)
