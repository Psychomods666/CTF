import os, jwt
from datetime import datetime, timedelta, timezone
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException, Request
from .models import User

ph = PasswordHasher()
JWT_SECRET = os.getenv("JWT_SECRET", "")
ALGORITHM = "HS256"

def hash_password(password: str) -> str:
    return ph.hash(password)

def verify_password(password: str, hashed: str) -> bool:
    try:
        return ph.verify(hashed, password)
    except (VerifyMismatchError, Exception):
        return False

def create_token(user: User) -> str:
    if len(JWT_SECRET) < 32:
        raise RuntimeError("JWT_SECRET must contain at least 32 characters")
    payload = {"sub": str(user.id), "role": user.role,
               "exp": datetime.now(timezone.utc) + timedelta(hours=12)}
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGORITHM)

def current_user(request: Request, db):
    token = request.cookies.get("pm_session")
    if not token:
        raise HTTPException(401, "Authentication required")
    try:
        data = jwt.decode(token, JWT_SECRET, algorithms=[ALGORITHM])
        user = db.get(User, int(data["sub"]))
    except Exception:
        raise HTTPException(401, "Session expired or invalid")
    if not user or not user.is_active:
        raise HTTPException(401, "Account unavailable")
    return user

def require_roles(user: User, *roles):
    if user.role not in roles:
        raise HTTPException(403, "Insufficient permissions")
