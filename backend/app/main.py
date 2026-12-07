
import os
import json
import re
import secrets
import hashlib
import smtplib
from email.message import EmailMessage
from pathlib import Path
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta

from fastapi import (
    FastAPI,
    Depends,
    HTTPException,
    Request,
    Response,
)
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

from sqlalchemy.orm import Session
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError

from .db import Base, engine, get_db, SessionLocal
from .models import User, Challenge, Solve, Setting, AuditLog
from .schemas import (
    RegisterIn,
    LoginIn,
    ChallengeIn,
    UserRoleIn,
    SettingIn,
    SubmitFlagIn,
    ChallengeUpdateIn,
    VerificationResendIn,
    ProfileUpdateIn,
)
from .security import (
    hash_password,
    verify_password,
    create_token,
    current_user,
    require_roles,
)


# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

# HTTPS production deployments should use secure cookies.
# Set COOKIE_SECURE=false only for local HTTP development.
SECURE_COOKIE = (
    os.getenv("COOKIE_SECURE", "true").lower() == "true"
)

FRONTEND_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS",
        "https://ctf-frontend-jade.vercel.app,https://psychomods-ctf.vercel.app",
    ).split(",")
    if origin.strip()
]

SUPER_ROLES = (
    "super_admin",
)

CONTENT_ROLES = (
    "super_admin",
    "admin",
    "ctf_manager",
    "challenge_author",
)

ADMIN_ROLES = (
    "super_admin",
    "admin",
    "ctf_manager",
    "moderator",
    "support",
)


# --------------------------------------------------
# AUDIT LOGGING
# --------------------------------------------------

def audit(db, actor, action, target="", request=None):
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            action=action,
            target=target[:160],
            ip=(
                request.client.host
                if request and request.client
                else ""
            )[:64],
        )
    )

    db.commit()


# --------------------------------------------------
# DATABASE BOOTSTRAP
# --------------------------------------------------

def bootstrap():
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()

    try:
        email = os.getenv(
            "BOOTSTRAP_ADMIN_EMAIL",
            "psychomods55@gmail.com",
        ).strip().lower()

        username = os.getenv(
            "BOOTSTRAP_ADMIN_USERNAME",
            "psychomods-admin",
        ).strip()

        existing_user = db.scalar(
            select(User).where(User.email == email)
        )

        if existing_user:

            if existing_user.role != "super_admin":
                raise RuntimeError(
                    "BOOTSTRAP_ADMIN_EMAIL already belongs "
                    "to a non-admin account. Configure an "
                    "unused owner-controlled email address."
                )

            existing_user.is_active = True
            existing_user.email_verified = True

            db.commit()

        else:
            password = os.getenv("BOOTSTRAP_ADMIN_PASSWORD")

            if not password or len(password) < 12:
                raise RuntimeError(
                    "Set BOOTSTRAP_ADMIN_PASSWORD to at "
                    "least 12 characters."
                )

            db.add(
                User(
                    username=username,
                    email=email,
                    password_hash=hash_password(password),
                    role="super_admin",
                    is_active=True,
                    email_verified=True,
                )
            )

            try:
                db.commit()

            except IntegrityError:
                db.rollback()

                existing_user = db.scalar(
                    select(User).where(User.email == email)
                )

                if not existing_user:
                    raise

                if existing_user.role != "super_admin":
                    raise RuntimeError(
                        "Bootstrap email is already "
                        "registered to a non-admin account."
                    )

        defaults = {
            "brand": {
                "name": "PSYCHOMODS CTF",
                "tagline": "ENTER. EXPLORE. EXPLOIT.",
                "primary": "#B7FF00",
                "accent": "#5B18FF",
                "background": "#050505",
                "show_logo": True,
            },
            "world": {
                "enabled": True,
                "particles": True,
                "camera_speed": 1,
                "environment": "neon-frontier",
            },
            "site": {
                "registration_open": True,
                "maintenance_mode": False,
            },
            "competition": {
                "title": "GLOBAL COMPETITION",
                "season": "SEASON 01",
                "subtitle": "TOP OPERATORS",
                "description": "The operators leading the arena.",
                "status": "live",
                "starts_at": "",
                "ends_at": "",
                "max_operators": 20,
                "leaderboard_visible": True,
                "show_scores": True,
                "show_solves": True,
                "highlight_top_three": True,
            },
            "interface": {
                "motion_intensity": 75,
                "glow_intensity": 45,
                "density": "comfortable",
                "boot_intro": True,
                "particles": True,
            },
        }

        for key, value in defaults.items():

            if not db.get(Setting, key):
                db.add(
                    Setting(
                        key=key,
                        value=json.dumps(value),
                    )
                )

        db.commit()

    finally:
        db.close()


# --------------------------------------------------
# FASTAPI APPLICATION
# --------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    bootstrap()
    yield


app = FastAPI(
    title="PSYCHOMODS CTF API",
    version="1.0.0",
    lifespan=lifespan,
)


@app.get("/")
def service_root():
    """Small root response for Vercel's deployment probes and operators."""
    return {
        "service": "psychomods-ctf-api",
        "status": "ok",
        "health": "/api/health",
        "docs": "/docs",
    }


# --------------------------------------------------
# CORS
# --------------------------------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_origin_regex=r"https://[a-zA-Z0-9-]+-ashwinjm2005-4318s-projects\.vercel\.app",
    allow_credentials=True,
    allow_methods=[
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
    ],
    allow_headers=[
        "Content-Type",
        "X-CSRF-Token",
        "Authorization",
    ],
)


# --------------------------------------------------
# BROWSER ORIGIN / CSRF GUARD
# --------------------------------------------------

@app.middleware("http")
async def enforce_browser_origin(request: Request, call_next):
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        origin = request.headers.get("origin")
        if origin:
            allowed = origin in FRONTEND_ORIGINS or bool(re.fullmatch(
                r"https://[a-zA-Z0-9-]+-ashwinjm2005-4318s-projects\.vercel\.app", origin
            ))
            if not allowed:
                return Response("Untrusted request origin", status_code=403)
    return await call_next(request)


# --------------------------------------------------
# EMAIL VERIFICATION DELIVERY
# --------------------------------------------------

def smtp_ready():
    required = ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "API_PUBLIC_URL")
    return all(os.getenv(name) for name in required)


def send_verification_email(email, username, token):
    if not smtp_ready():
        raise RuntimeError("Email verification is not configured. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM and API_PUBLIC_URL.")
    host = os.environ["SMTP_HOST"]
    port = int(os.getenv("SMTP_PORT", "465"))
    frontend_url = os.getenv("FRONTEND_URL", FRONTEND_ORIGINS[0] if FRONTEND_ORIGINS else "")
    verify_url = os.getenv("API_PUBLIC_URL", "").rstrip("/") + "/api/auth/verify?token=" + token
    message = EmailMessage()
    message["Subject"] = "Verify your PSYCHOMODS CTF operator account"
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = email
    message.set_content(
        f"Hello {username},\n\n"
        "Verify your PSYCHOMODS CTF account using the link below. "
        "This link expires in 30 minutes.\n\n"
        f"{verify_url}\n\n"
        "If you did not request this account, you can ignore this email."
    )
    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=15) as server:
            server.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            server.send_message(message)
    else:
        with smtplib.SMTP(host, port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            server.send_message(message)


def issue_verification(db, user):
    # Store only a SHA-256 digest; the raw token exists only in the email.
    for item in db.scalars(select(Setting).where(Setting.key.like("verify_%"))).all():
        try:
            if json.loads(item.value).get("user_id") == user.id:
                db.delete(item)
        except Exception:
            continue
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    expires = datetime.now(timezone.utc) + timedelta(minutes=30)
    db.add(Setting(
        key="verify_" + token_hash,
        value=json.dumps({"user_id": user.id, "expires_at": expires.isoformat()}),
    ))
    db.commit()
    send_verification_email(user.email, user.username, token)


# --------------------------------------------------
# AUTHENTICATION HELPERS
# --------------------------------------------------

def user_dep(
    request: Request,
    db: Session = Depends(get_db),
):
    user = current_user(request, db)
    site = setting_json(db, "site", {})
    if site.get("maintenance_mode") is True and user.role not in set(ADMIN_ROLES) | set(CONTENT_ROLES):
        raise HTTPException(503, "PSYCHOMODS CTF is under maintenance. Please try again soon.")
    return user


def role_dep(*roles):

    def dependency(
        user: User = Depends(user_dep),
    ):
        require_roles(user, *roles)
        return user

    return dependency


def setting_json(db, key, fallback=None):
    item = db.get(Setting, key)

    if not item:
        return fallback

    try:
        return json.loads(item.value)

    except Exception:
        return fallback


def competition_state(db):
    config = setting_json(db, "competition", {})
    status = config.get("status", "live")
    start = end = None
    try:
        if config.get("starts_at"):
            start = datetime.fromisoformat(str(config["starts_at"]).replace("Z", "+00:00"))
            if start.tzinfo is None:
                start = start.replace(tzinfo=timezone.utc)
        if config.get("ends_at"):
            end = datetime.fromisoformat(str(config["ends_at"]).replace("Z", "+00:00"))
            if end.tzinfo is None:
                end = end.replace(tzinfo=timezone.utc)
    except ValueError:
        start = end = None
    now = datetime.now(timezone.utc)
    # Preserve an explicitly configured upcoming state when no start date is set.
    # A live event may still transition automatically from its schedule.
    if status == "live":
        if start and now < start:
            status = "upcoming"
        elif end and now > end:
            status = "completed"
    elif status == "upcoming":
        if end and now > end:
            status = "completed"
        elif start and now >= start:
            status = "live"
    return config, status, start, end


# --------------------------------------------------
# PRIVACY-SAFE WORLD TELEMETRY
# --------------------------------------------------

@app.get("/api/world/activity")
def world_activity(db: Session = Depends(get_db)):
    """Return anonymous, real challenge activity for the live world panel.

    No usernames, email addresses, IPs, precise locations, or account IDs are
    exposed. The map represents challenge-sector activity, not player tracking.
    """
    now = datetime.now(timezone.utc)
    since = now - timedelta(hours=1)
    category_rows = db.execute(
        select(Challenge.category, func.count(Solve.id))
        .join(Solve, Solve.challenge_id == Challenge.id)
        .where(Solve.solved_at >= since)
        .group_by(Challenge.category)
    ).all()
    latest_rows = db.execute(
        select(Challenge.category, Challenge.title, Solve.solved_at)
        .join(Solve, Solve.challenge_id == Challenge.id)
        .where(Solve.solved_at >= since)
        .order_by(Solve.solved_at.desc())
        .limit(8)
    ).all()
    return {
        "window": "1h",
        "generated_at": now.isoformat(),
        "recent_captures": sum(int(row[1]) for row in category_rows),
        "sectors": [
            {"category": str(category), "captures": int(count)}
            for category, count in category_rows
        ],
        "recent_activity": [
            {"category": str(category), "challenge": str(title), "captured_at": solved_at.isoformat()}
            for category, title, solved_at in latest_rows
        ],
        "privacy": "anonymous aggregate activity; no player location tracking",
    }


@app.get("/api/world/telemetry")
def world_telemetry(db: Session = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    captures = db.scalar(
        select(func.count(Solve.id)).where(Solve.solved_at >= since)
    ) or 0
    active_operators = db.scalar(
        select(func.count(func.distinct(Solve.user_id))).where(Solve.solved_at >= since)
    ) or 0
    published = db.scalar(
        select(func.count(Challenge.id)).where(Challenge.published == True)
    ) or 0
    return {
        "window": "24h",
        "captures": int(captures),
        "active_operators": int(active_operators),
        "published_missions": int(published),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


# --------------------------------------------------
# HEALTH
# --------------------------------------------------

@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "psychomods-ctf-api",
    }


# --------------------------------------------------
# AUTH: REGISTER
# --------------------------------------------------

@app.post("/api/auth/register", status_code=201)
def register(
    data: RegisterIn,
    request: Request,
    db: Session = Depends(get_db),
):
    if not smtp_ready():
        raise HTTPException(503, "Account verification email is not configured yet. Please contact the platform administrator.")

    site = setting_json(db, "site", {})

    if site.get("maintenance_mode") is True:
        raise HTTPException(503, "Registration is unavailable during maintenance.")

    if site.get("registration_open") is False:
        raise HTTPException(
            403,
            "Registration is currently closed",
        )

    email = data.email.strip().lower()
    username = data.username.strip()

    existing = db.scalar(
        select(User).where(
            (User.email == email)
            | (User.username == username)
        )
    )

    if existing:
        raise HTTPException(
            409,
            "Username or email already exists",
        )

    user = User(
        username=username,
        email=email,
        password_hash=hash_password(data.password),
        role="player",
        is_active=True,
        email_verified=False,
    )

    db.add(user)

    try:
        db.commit()
        db.refresh(user)

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            409,
            "Username or email already exists",
        )

    try:
        issue_verification(db, user)
    except Exception:
        raise HTTPException(503, "Account created but verification email could not be sent. Use the resend verification option after the mail service is restored.")

    audit(
        db,
        user,
        "account.registered",
        user.username,
        request,
    )

    return {
        "id": user.id,
        "username": user.username,
        "message": "Account created. Check your email to verify it before logging in.",
        "verification_required": True,
    }


# --------------------------------------------------
# AUTH: LOGIN
# --------------------------------------------------

@app.post("/api/auth/login")
def login(
    data: LoginIn,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
):
    identity = data.identity.strip()

    user = db.scalar(
        select(User).where(
            (User.email == identity.lower())
            | (User.username == identity)
        )
    )

    if (
        not user
        or not verify_password(
            data.password,
            user.password_hash,
        )
        or not user.is_active
    ):
        raise HTTPException(
            401,
            "Invalid credentials",
        )

    if not user.email_verified:
        raise HTTPException(403, "Verify your email address before logging in.")

    token = create_token(user)

    response.set_cookie(
        key="pm_session",
        value=token,
        httponly=True,
        secure=SECURE_COOKIE,
        samesite="none" if SECURE_COOKIE else "lax",
        max_age=43200,
        path="/",
    )

    audit(
        db,
        user,
        "auth.login",
        user.username,
        request,
    )

    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
    }


# --------------------------------------------------
# AUTH: VERIFY / RESEND EMAIL
# --------------------------------------------------

@app.get("/api/auth/verify")
def verify_email(token: str, db: Session = Depends(get_db)):
    if not token or len(token) > 256:
        raise HTTPException(400, "Invalid verification token")
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    key = "verify_" + token_hash
    record = db.get(Setting, key)
    if not record:
        raise HTTPException(400, "Verification link is invalid or has already been used")
    try:
        payload = json.loads(record.value)
        expires = datetime.fromisoformat(payload["expires_at"])
    except Exception:
        db.delete(record)
        db.commit()
        raise HTTPException(400, "Verification link is invalid")
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > expires:
        db.delete(record)
        db.commit()
        raise HTTPException(400, "Verification link expired. Request a new one.")
    user = db.get(User, int(payload["user_id"]))
    if not user:
        db.delete(record)
        db.commit()
        raise HTTPException(404, "Account not found")
    user.email_verified = True
    db.delete(record)
    db.commit()
    return {"message": "Email verified. You can now log in."}


@app.post("/api/auth/verification/resend")
def resend_verification(data: VerificationResendIn, db: Session = Depends(get_db)):
    identity = data.identity.strip()
    user = db.scalar(select(User).where(
        (User.email == identity.lower()) | (User.username == identity)
    ))
    # Avoid disclosing whether an email address or username is registered.
    if not user or user.email_verified or not user.is_active:
        return {"message": "If the account needs verification, a new link will be sent."}
    if not smtp_ready():
        raise HTTPException(503, "Email verification service is temporarily unavailable.")
    try:
        issue_verification(db, user)
    except Exception:
        raise HTTPException(503, "Verification email could not be sent. Try again later.")
    return {"message": "If the account needs verification, a new link will be sent."}


# --------------------------------------------------
# AUTH: LOGOUT
# --------------------------------------------------

@app.post("/api/auth/logout")
def logout(response: Response):

    response.delete_cookie(
        key="pm_session",
        path="/",
        secure=SECURE_COOKIE,
        httponly=True,
        samesite="none" if SECURE_COOKIE else "lax",
    )

    return {
        "message": "Logged out",
    }


# --------------------------------------------------
# AUTH: CURRENT USER
# --------------------------------------------------

@app.get("/api/auth/me")
def me(
    user: User = Depends(user_dep),
):
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "email_verified": user.email_verified,
    }


# --------------------------------------------------
# PUBLIC CONFIGURATION
# --------------------------------------------------

@app.get("/api/public/config")
def public_config(
    db: Session = Depends(get_db),
):
    result = {
        key: setting_json(db, key, {})
        for key in ("brand", "world", "site", "competition", "interface")
    }
    competition, status, _, _ = competition_state(db)
    competition["status"] = status
    result["competition"] = competition
    return result


# --------------------------------------------------
# CHALLENGES
# --------------------------------------------------

@app.get("/api/challenges")
def challenges(
    db: Session = Depends(get_db),
    user: User = Depends(user_dep),
):
    rows = db.scalars(
        select(Challenge)
        .where(Challenge.published == True)
        .order_by(Challenge.id.desc())
    ).all()

    solved = {
        s.challenge_id
        for s in db.scalars(
            select(Solve).where(
                Solve.user_id == user.id
            )
        ).all()
    }

    return [
        {
            "id": c.id,
            "slug": c.slug,
            "title": c.title,
            "category": c.category,
            "difficulty": c.difficulty,
            "points": c.points,
            "description": c.description,
            "tags": (setting_json(db, f"challenge_meta_{c.id}", {}) or {}).get("tags", []),
            "hints_available": len((setting_json(db, f"challenge_meta_{c.id}", {}) or {}).get("hints", [])),
            "solved": c.id in solved,
        }
        for c in rows
    ]


# --------------------------------------------------
# SUBMIT FLAG
# --------------------------------------------------

@app.post("/api/challenges/{challenge_id}/submit")
def submit(
    challenge_id: int,
    data: SubmitFlagIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(user_dep),
):
    competition, competition_status, _, _ = competition_state(db)
    if competition_status != "live":
        raise HTTPException(403, f"Competition is {competition_status}; flag submissions are paused.")

    challenge = db.get(Challenge, challenge_id)

    if not challenge or not challenge.published:
        raise HTTPException(
            404,
            "Challenge not found",
        )

    already_solved = db.scalar(
        select(Solve).where(
            Solve.user_id == user.id,
            Solve.challenge_id == challenge.id,
        )
    )

    if already_solved:
        return {
            "correct": True,
            "already_solved": True,
            "message": "Already solved",
        }

    candidate = hashlib.sha256(
        data.flag.strip().encode()
    ).hexdigest()

    if not secrets.compare_digest(
        candidate,
        challenge.flag_hash,
    ):
        audit(
            db,
            user,
            "challenge.flag_incorrect",
            challenge.slug,
            request,
        )

        raise HTTPException(
            400,
            "Incorrect flag",
        )

    meta = setting_json(db, f"challenge_meta_{challenge.id}", {}) or {}
    hint_prefix = f"hint_{user.id}_{challenge.id}_"
    unlocked_hints = db.scalars(
        select(Setting).where(Setting.key.like("hint_%"))
    ).all()
    penalty = sum(
        int(json.loads(item.value).get("penalty", 0))
        for item in unlocked_hints
        if item.key.startswith(hint_prefix)
    )
    awarded_points = max(0, challenge.points - penalty)

    db.add(
        Solve(
            user_id=user.id,
            challenge_id=challenge.id,
            points_awarded=awarded_points,
        )
    )

    try:
        db.commit()
    except IntegrityError:
        # A parallel submission may have won the unique user/challenge race.
        db.rollback()
        already_solved = db.scalar(
            select(Solve).where(
                Solve.user_id == user.id,
                Solve.challenge_id == challenge.id,
            )
        )
        if already_solved:
            return {
                "correct": True,
                "already_solved": True,
                "message": "Already solved",
            }
        raise

    audit(
        db,
        user,
        "challenge.solved",
        challenge.slug,
        request,
    )

    return {
        "correct": True,
        "points": awarded_points,
        "hint_penalty": penalty,
        "message": "Flag captured",
    }


# --------------------------------------------------
# LEADERBOARD
# --------------------------------------------------

@app.get("/api/leaderboard")
def leaderboard(
    db: Session = Depends(get_db),
):
    competition, status, starts_at, ends_at = competition_state(db)
    if competition.get("leaderboard_visible") is False:
        return []

    solve_join = Solve.user_id == User.id
    if starts_at:
        solve_join = solve_join & (Solve.solved_at >= starts_at)
    if ends_at:
        solve_join = solve_join & (Solve.solved_at <= ends_at)

    rows = db.execute(
        select(
            User.username,
            func.coalesce(
                func.sum(Solve.points_awarded),
                0,
            ).label("score"),
            func.count(Solve.id).label("solves"),
        )
        .outerjoin(
            Solve,
            solve_join,
        )
        .where(
            User.is_active == True,
            User.role == "player",
        )
        .group_by(User.id)
        .order_by(
            func.coalesce(func.sum(Solve.points_awarded), 0).desc(),
            func.count(Solve.id).desc(),
            User.username.asc(),
        )
        .limit(max(3, min(100, int(competition.get("max_operators", 20)))))
    ).all()

    result = []
    for i, row in enumerate(rows):
        entry = {"rank": i + 1, "username": row.username}
        if competition.get("show_scores") is not False:
            entry["score"] = int(row.score or 0)
        if competition.get("show_solves") is not False:
            entry["solves"] = int(row.solves or 0)
        result.append(entry)
    return result


# --------------------------------------------------
# PLAYER PROFILE AND PERSONAL ACTIVITY
# --------------------------------------------------

@app.get("/api/me/profile")
def player_profile(
    db: Session = Depends(get_db),
    user: User = Depends(user_dep),
):
    solve_rows = db.execute(
        select(
            func.count(Solve.id),
            func.coalesce(func.sum(Solve.points_awarded), 0),
            func.max(Solve.solved_at),
        ).where(Solve.user_id == user.id)
    ).one()
    total_challenges = db.scalar(
        select(func.count(Challenge.id)).where(Challenge.published == True)
    ) or 0
    rank_query = (
        select(
            User.id.label("user_id"),
            func.coalesce(func.sum(Solve.points_awarded), 0).label("score"),
        )
        .outerjoin(Solve, Solve.user_id == User.id)
        .where(User.is_active == True, User.role == "player")
        .group_by(User.id)
        .subquery()
    )
    score = int(solve_rows[1] or 0)
    rank = db.scalar(
        select(func.count()).select_from(rank_query).where(rank_query.c.score > score)
    ) or 0
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "email_verified": user.email_verified,
        "joined_at": user.created_at.isoformat(),
        "solves": int(solve_rows[0] or 0),
        "score": score,
        "rank": int(rank) + 1,
        "published_challenges": int(total_challenges),
        "last_solve_at": solve_rows[2].isoformat() if solve_rows[2] else None,
    }


@app.put("/api/me/profile")
def update_my_profile(
    data: ProfileUpdateIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(user_dep),
):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(403, "Current password is incorrect")

    changed = []
    if data.username is not None:
        username = data.username.strip()
        duplicate = db.scalar(select(User).where(User.username == username, User.id != user.id))
        if duplicate:
            raise HTTPException(409, "Username is already in use")
        if username != user.username:
            user.username = username
            changed.append("username")

    if data.email is not None:
        email = str(data.email).strip().lower()
        duplicate = db.scalar(select(User).where(User.email == email, User.id != user.id))
        if duplicate:
            raise HTTPException(409, "Email address is already in use")
        if email != user.email:
            if not smtp_ready():
                raise HTTPException(503, "Email verification service is not configured; email cannot be changed yet")
            user.email = email
            user.email_verified = False
            changed.append("email")

    if data.new_password:
        if data.new_password == data.current_password:
            raise HTTPException(400, "Choose a new password different from the current password")
        user.password_hash = hash_password(data.new_password)
        changed.append("password")

    db.commit()
    if "email" in changed:
        try:
            issue_verification(db, user)
        except Exception:
            raise HTTPException(503, "Profile saved, but verification email could not be sent. Use resend verification after mail service is restored.")

    audit(db, user, "profile.updated", ",".join(changed) or "no changes", request)
    return {"message": "Profile updated" + ("; verify your new email before your next login" if "email" in changed else ""), "email_verified": user.email_verified}


@app.get("/api/me/activity")
def player_activity(
    limit: int = 20,
    db: Session = Depends(get_db),
    user: User = Depends(user_dep),
):
    limit = max(1, min(50, limit))
    rows = db.execute(
        select(Solve, Challenge.title, Challenge.category)
        .join(Challenge, Challenge.id == Solve.challenge_id)
        .where(Solve.user_id == user.id)
        .order_by(Solve.solved_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            "type": "challenge.solved",
            "challenge": title,
            "category": category,
            "points": solve.points_awarded,
            "created_at": solve.solved_at.isoformat(),
        }
        for solve, title, category in rows
    ]


# --------------------------------------------------
# ADMIN OVERVIEW
# --------------------------------------------------

@app.get("/api/admin/overview")
def overview(
    db: Session = Depends(get_db),
    user: User = Depends(role_dep(*ADMIN_ROLES)),
):
    return {
        "users": db.scalar(
            select(func.count(User.id))
        ),
        "challenges": db.scalar(
            select(func.count(Challenge.id))
        ),
        "published": db.scalar(
            select(func.count(Challenge.id)).where(
                Challenge.published == True
            )
        ),
        "solves": db.scalar(
            select(func.count(Solve.id))
        ),
    }


@app.get("/api/admin/analytics")
def admin_analytics(
    days: int = 30,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*ADMIN_ROLES)),
):
    days = max(7, min(90, days))
    since = datetime.now(timezone.utc) - timedelta(days=days)
    users = db.scalars(select(User).where(User.created_at >= since)).all()
    solves = db.scalars(select(Solve).where(Solve.solved_at >= since)).all()
    daily = {}
    for offset in range(days):
        day = (since + timedelta(days=offset)).date().isoformat()
        daily[day] = {"date": day, "signups": 0, "solves": 0}
    for user_row in users:
        key = user_row.created_at.date().isoformat()
        if key in daily:
            daily[key]["signups"] += 1
    for solve_row in solves:
        key = solve_row.solved_at.date().isoformat()
        if key in daily:
            daily[key]["solves"] += 1
    active_since = datetime.now(timezone.utc) - timedelta(days=7)
    active_ids = {
        row.user_id for row in db.scalars(
            select(Solve).where(Solve.solved_at >= active_since)
        ).all()
    }
    return {
        "period_days": days,
        "totals": {
            "users": db.scalar(select(func.count(User.id))) or 0,
            "verified_users": db.scalar(select(func.count(User.id)).where(User.email_verified == True)) or 0,
            "active_players_7d": len(active_ids),
            "challenges": db.scalar(select(func.count(Challenge.id))) or 0,
            "published_challenges": db.scalar(select(func.count(Challenge.id)).where(Challenge.published == True)) or 0,
            "solves": db.scalar(select(func.count(Solve.id))) or 0,
            "solves_in_period": len(solves),
            "new_users_in_period": len(users),
        },
        "daily": list(daily.values()),
    }


# --------------------------------------------------
# ADMIN USERS
# --------------------------------------------------

@app.get("/api/admin/users")
def list_users(
    db: Session = Depends(get_db),
    user: User = Depends(role_dep(*ADMIN_ROLES)),
):
    return [
        {
            "id": u.id,
            "username": u.username,
            "email": u.email,
            "role": u.role,
            "active": u.is_active,
            "verified": u.email_verified,
            "created_at": u.created_at.isoformat(),
        }
        for u in db.scalars(
            select(User).order_by(User.id.desc())
        ).all()
    ]


@app.patch("/api/admin/users/{user_id}")
def update_user(
    user_id: int,
    data: UserRoleIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*SUPER_ROLES)),
):
    target = db.get(User, user_id)

    if not target:
        raise HTTPException(
            404,
            "User not found",
        )

    if target.role == "super_admin":
        raise HTTPException(
            403,
            "Super Admin cannot be modified through this endpoint",
        )

    target.role = data.role
    target.is_active = data.is_active

    db.commit()

    audit(
        db,
        actor,
        "user.updated",
        target.username,
        request,
    )

    return {
        "message": "User updated",
    }


@app.delete("/api/admin/users/{user_id}")
def delete_user(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*SUPER_ROLES)),
):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    if target.id == actor.id:
        raise HTTPException(403, "You cannot delete the account currently in use")
    if target.role == "super_admin":
        raise HTTPException(403, "The Super Admin account is protected")

    username = target.username
    # Anonymize rather than physically delete: retain FK integrity, historic captures,
    # rankings and audit attribution while making the account impossible to use.
    target.username = f"deleted-{target.id}"
    target.email = f"deleted-{target.id}@users.invalid"
    target.password_hash = hash_password(secrets.token_urlsafe(48))
    target.role = "player"
    target.is_active = False
    target.email_verified = False
    db.flush()
    audit(db, actor, "user.anonymized", username, request)
    return {"message": "Account anonymized and disabled. Historical captures and audit records were preserved."}


# --------------------------------------------------
# ADMIN: CHALLENGE INVENTORY
# --------------------------------------------------

@app.get("/api/admin/challenges")
def admin_challenges(
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*CONTENT_ROLES)),
):
    return [
        {
            "id": c.id,
            "slug": c.slug,
            "title": c.title,
            "category": c.category,
            "difficulty": c.difficulty,
            "points": c.points,
            "description": c.description,
            "tags": (setting_json(db, f"challenge_meta_{c.id}", {}) or {}).get("tags", []),
            "hints": (setting_json(db, f"challenge_meta_{c.id}", {}) or {}).get("hints", []),
            "published": c.published,
            "solve_count": db.scalar(
                select(func.count(Solve.id)).where(
                    Solve.challenge_id == c.id
                )
            ) or 0,
        }
        for c in db.scalars(
            select(Challenge).order_by(Challenge.id.desc())
        ).all()
    ]


# --------------------------------------------------
# ADMIN: CREATE CHALLENGE
# --------------------------------------------------

@app.post("/api/admin/challenges", status_code=201)
def create_challenge(
    data: ChallengeIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*CONTENT_ROLES)),
):
    if db.scalar(
        select(Challenge).where(
            Challenge.slug == data.slug
        )
    ):
        raise HTTPException(
            409,
            "Challenge slug already exists",
        )

    challenge = Challenge(
        slug=data.slug,
        title=data.title,
        category=data.category,
        difficulty=data.difficulty,
        points=data.points,
        description=data.description,
        flag_hash=hashlib.sha256(
            data.flag.strip().encode()
        ).hexdigest(),
        published=data.published,
    )

    db.add(challenge)

    try:
        db.commit()
        db.refresh(challenge)

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            409,
            "Challenge slug already exists",
        )

    audit(
        db,
        actor,
        "challenge.created",
        challenge.slug,
        request,
    )

    return {
        "id": challenge.id,
        "message": "Challenge created",
    }


# --------------------------------------------------
# ADMIN: UPDATE CHALLENGE
# --------------------------------------------------

@app.put("/api/admin/challenges/{challenge_id}")
def update_challenge(
    challenge_id: int,
    data: ChallengeUpdateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*CONTENT_ROLES)),
):
    challenge = db.get(Challenge, challenge_id)

    if not challenge:
        raise HTTPException(
            404,
            "Challenge not found",
        )

    duplicate = db.scalar(
        select(Challenge).where(
            Challenge.slug == data.slug,
            Challenge.id != challenge.id,
        )
    )

    if duplicate:
        raise HTTPException(
            409,
            "Challenge slug already exists",
        )

    challenge.slug = data.slug
    challenge.title = data.title
    challenge.category = data.category
    challenge.difficulty = data.difficulty
    challenge.points = data.points
    challenge.description = data.description
    challenge.published = data.published

    if data.flag and data.flag.strip():
        challenge.flag_hash = hashlib.sha256(
            data.flag.strip().encode()
        ).hexdigest()

    db.commit()

    audit(
        db,
        actor,
        "challenge.updated",
        challenge.slug,
        request,
    )

    return {
        "message": "Challenge updated",
    }


# --------------------------------------------------
# CHALLENGE TAGS AND HINTS
# --------------------------------------------------

@app.put("/api/admin/challenges/{challenge_id}/metadata")
def update_challenge_metadata(
    challenge_id: int,
    data: SettingIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*CONTENT_ROLES)),
):
    challenge = db.get(Challenge, challenge_id)
    if not challenge:
        raise HTTPException(404, "Challenge not found")
    value = data.value
    if not isinstance(value, dict) or set(value) - {"tags", "hints"}:
        raise HTTPException(400, "Metadata must contain only tags and hints")
    tags = value.get("tags", [])
    hints = value.get("hints", [])
    if not isinstance(tags, list) or len(tags) > 20 or any(not isinstance(tag, str) or not 1 <= len(tag.strip()) <= 32 for tag in tags):
        raise HTTPException(400, "Tags must be up to 20 strings of 1-32 characters")
    if not isinstance(hints, list) or len(hints) > 10:
        raise HTTPException(400, "A challenge can have up to 10 hints")
    clean_hints = []
    for hint in hints:
        if not isinstance(hint, dict) or not isinstance(hint.get("text"), str):
            raise HTTPException(400, "Each hint needs text and an optional penalty")
        text_value = hint["text"].strip()
        try:
            penalty_value = int(hint.get("penalty", 0))
        except (TypeError, ValueError):
            raise HTTPException(400, "Hint penalties must be whole numbers")
        if not 3 <= len(text_value) <= 1000 or not 0 <= penalty_value <= 10000:
            raise HTTPException(400, "Hint text must be 3-1000 characters and penalty 0-10000")
        clean_hints.append({"text": text_value, "penalty": penalty_value})
    key = f"challenge_meta_{challenge.id}"
    item = db.get(Setting, key)
    if not item:
        item = Setting(key=key, value="{}")
        db.add(item)
    item.value = json.dumps({"tags": list(dict.fromkeys(tag.strip() for tag in tags)), "hints": clean_hints})
    db.commit()
    audit(db, actor, "challenge.metadata_updated", challenge.slug, request)
    return {"message": "Challenge tags and hints saved"}


@app.post("/api/challenges/{challenge_id}/hints/{hint_index}/unlock")
def unlock_challenge_hint(
    challenge_id: int,
    hint_index: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(user_dep),
):
    challenge = db.get(Challenge, challenge_id)
    if not challenge or not challenge.published:
        raise HTTPException(404, "Challenge not found")
    meta = setting_json(db, f"challenge_meta_{challenge.id}", {}) or {}
    hints = meta.get("hints", [])
    if hint_index < 0 or hint_index >= len(hints):
        raise HTTPException(404, "Hint not found")
    hint = hints[hint_index]
    key = f"hint_{user.id}_{challenge.id}_{hint_index}"
    unlocked = db.get(Setting, key)
    if not unlocked:
        unlocked = Setting(key=key, value=json.dumps({"penalty": int(hint.get("penalty", 0))}))
        db.add(unlocked)
        db.commit()
        audit(db, user, "challenge.hint_unlocked", challenge.slug, request)
    return {"hint": hint["text"], "penalty": int(hint.get("penalty", 0)), "unlocked": True}


# --------------------------------------------------
# ADMIN: DELETE CHALLENGE
# --------------------------------------------------

@app.delete("/api/admin/challenges/{challenge_id}")
def delete_challenge(
    challenge_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(
        role_dep(
            "super_admin",
            "admin",
            "ctf_manager",
        )
    ),
):
    challenge = db.get(Challenge, challenge_id)

    if not challenge:
        raise HTTPException(
            404,
            "Challenge not found",
        )

    # Preserve solve history: removing a challenge from the public arena
    # unpublishes it instead of deleting its solves or database record.
    challenge.published = False
    db.commit()

    audit(
        db,
        actor,
        "challenge.archived",
        challenge.slug,
        request,
    )

    return {
        "message": "Challenge archived and hidden from players. Solve history preserved.",
    }


@app.delete("/api/admin/challenges/{challenge_id}/permanent")
def permanently_delete_challenge(
    challenge_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*SUPER_ROLES)),
):
    challenge = db.get(Challenge, challenge_id)
    if not challenge:
        raise HTTPException(404, "Challenge not found")
    solves = db.scalar(select(func.count(Solve.id)).where(Solve.challenge_id == challenge_id)) or 0
    if solves:
        raise HTTPException(409, f"This challenge has {solves} solve record(s). Archive it instead to preserve competition history.")
    slug = challenge.slug
    meta = db.get(Setting, f"challenge_meta_{challenge_id}")
    if meta:
        db.delete(meta)
    for item in db.scalars(select(Setting).where(Setting.key.like(f"hint_%_{challenge_id}_%"))).all():
        if item.key.startswith("hint_") and item.key.split("_")[2:3] == [str(challenge_id)]:
            db.delete(item)
    db.delete(challenge)
    db.flush()
    audit(db, actor, "challenge.permanently_deleted", slug, request)
    return {"message": "Challenge permanently deleted. No solve history existed."}


# --------------------------------------------------
# ADMIN SETTINGS
# --------------------------------------------------

@app.get("/api/admin/settings")
def get_settings(
    db: Session = Depends(get_db),
    actor: User = Depends(
        role_dep("super_admin", "admin")
    ),
):
    return {
        key: setting_json(db, key, {})
        for key in ("brand", "world", "site", "competition", "interface")
    }


@app.put("/api/admin/settings/{key}")
def put_setting(
    key: str,
    data: SettingIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(
        role_dep("super_admin", "admin")
    ),
):
    if key not in ("brand", "world", "site", "competition", "interface"):
        raise HTTPException(
            400,
            "Unsupported setting group",
        )

    value = data.value

    if not isinstance(value, dict):
        raise HTTPException(
            400,
            "Setting value must be an object",
        )

    allowed = {
        "brand": {
            "name",
            "tagline",
            "primary",
            "accent",
            "background",
            "show_logo",
        },
        "world": {
            "enabled",
            "particles",
            "camera_speed",
            "environment",
        },
        "site": {
            "registration_open",
            "maintenance_mode",
        },
        "competition": {
            "title", "season", "subtitle", "description", "status",
            "starts_at", "ends_at", "max_operators", "leaderboard_visible",
            "show_scores", "show_solves", "highlight_top_three",
        },
        "interface": {
            "motion_intensity", "glow_intensity", "density",
            "boot_intro", "particles",
        },
    }[key]

    if set(value) - allowed:
        raise HTTPException(
            400,
            "Unsupported setting field",
        )

    if key == "brand":

        for color in (
            "primary",
            "accent",
            "background",
        ):
            if color in value and not re.fullmatch(
                r"#[0-9A-Fa-f]{6}",
                str(value[color]),
            ):
                raise HTTPException(
                    400,
                    "Colors must be six-digit hex values",
                )

        if "name" in value and not (
            2 <= len(str(value["name"])) <= 50
        ):
            raise HTTPException(
                400,
                "Brand name must be 2-50 characters",
            )

    if key == "world" and "camera_speed" in value:
        try:
            speed = float(value["camera_speed"])
        except (TypeError, ValueError):
            raise HTTPException(400, "Camera speed must be a number")
        if not 0.2 <= speed <= 3:
            raise HTTPException(400, "Camera speed must be between 0.2 and 3")

    if key == "competition":
        if value.get("status", "live") not in ("upcoming", "live", "paused", "completed"):
            raise HTTPException(400, "Invalid competition status")
        if "max_operators" in value:
            try:
                max_operators = int(value["max_operators"])
            except (TypeError, ValueError):
                raise HTTPException(400, "Top Operators must be a whole number")
            if not 3 <= max_operators <= 100:
                raise HTTPException(400, "Top Operators must be between 3 and 100")
        for field in ("title", "season", "subtitle"):
            if field in value and not 2 <= len(str(value[field]).strip()) <= 80:
                raise HTTPException(400, f"{field} must be 2-80 characters")
        if "description" in value and len(str(value["description"])) > 500:
            raise HTTPException(400, "Competition description must be 500 characters or fewer")
        try:
            start_value = datetime.fromisoformat(str(value["starts_at"]).replace("Z", "+00:00")) if value.get("starts_at") else None
            end_value = datetime.fromisoformat(str(value["ends_at"]).replace("Z", "+00:00")) if value.get("ends_at") else None
        except ValueError:
            raise HTTPException(400, "Competition dates must be valid ISO-8601 values")
        if start_value and end_value:
            if start_value.tzinfo is None:
                start_value = start_value.replace(tzinfo=timezone.utc)
            if end_value.tzinfo is None:
                end_value = end_value.replace(tzinfo=timezone.utc)
            if end_value <= start_value:
                raise HTTPException(400, "Competition end must be after its start")

    if key == "interface":
        for field, label in (("motion_intensity", "Motion"), ("glow_intensity", "Glow")):
            if field in value:
                try:
                    amount = int(value[field])
                except (TypeError, ValueError):
                    raise HTTPException(400, f"{label} intensity must be a whole number")
                if not 0 <= amount <= 100:
                    raise HTTPException(400, f"{label} intensity must be 0-100")
        if value.get("density", "comfortable") not in ("comfortable", "compact"):
            raise HTTPException(400, "Invalid interface density")

    item = db.get(Setting, key)

    if not item:
        item = Setting(
            key=key,
            value="{}",
        )
        db.add(item)

    item.value = json.dumps(value)

    db.commit()

    audit(
        db,
        actor,
        "settings.updated",
        key,
        request,
    )

    return {
        "message": "Settings saved",
    }


# --------------------------------------------------
# ADMIN AUDIT LOGS
# --------------------------------------------------

@app.get("/api/admin/audit")
def audit_logs(
    date_from: str | None = None,
    date_to: str | None = None,
    actor_name: str | None = None,
    action: str | None = None,
    target: str | None = None,
    page: int = 1,
    page_size: int = 50,
    db: Session = Depends(get_db),
    actor: User = Depends(
        role_dep("super_admin", "admin")
    ),
):
    page = max(1, page)
    page_size = min(100, max(1, page_size))
    stmt = (
        select(AuditLog, User.username)
        .outerjoin(User, AuditLog.actor_id == User.id)
    )

    if date_from:
        try:
            start = datetime.fromisoformat(date_from.replace("Z", "+00:00"))
        except ValueError:
            raise HTTPException(400, "Invalid date_from; use ISO-8601")
        stmt = stmt.where(AuditLog.created_at >= start)

    if date_to:
        try:
            end = datetime.fromisoformat(date_to.replace("Z", "+00:00"))
        except ValueError:
            raise HTTPException(400, "Invalid date_to; use ISO-8601")
        stmt = stmt.where(AuditLog.created_at <= end)

    if actor_name:
        stmt = stmt.where(User.username.ilike(f"%{actor_name.strip()}%"))
    if action:
        stmt = stmt.where(AuditLog.action.ilike(f"%{action.strip()}%"))
    if target:
        stmt = stmt.where(AuditLog.target.ilike(f"%{target.strip()}%"))

    total = db.scalar(
        select(func.count()).select_from(stmt.subquery())
    ) or 0

    rows = db.execute(
        stmt.order_by(AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "items": [
            {
                "id": item.id,
                "actor_id": item.actor_id,
                "actor": username or "SYSTEM",
                "action": item.action,
                "target": item.target,
                "ip": item.ip,
                "created_at": item.created_at.isoformat(),
            }
            for item, username in rows
        ],
        "page": page,
        "page_size": page_size,
        "total": total,
        "pages": (total + page_size - 1) // page_size,
    }


# --------------------------------------------------
# ADMIN: CREATE ADMIN
# --------------------------------------------------

@app.post("/api/admin/admins", status_code=201)
def create_admin(
    data: RegisterIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*SUPER_ROLES)),
):
    if not smtp_ready():
        raise HTTPException(503, "Administrator invitation email is not configured.")
    email = data.email.strip().lower()
    username = data.username.strip()

    existing = db.scalar(
        select(User).where(
            (User.email == email)
            | (User.username == username)
        )
    )

    if existing:
        raise HTTPException(
            409,
            "Username or email already exists",
        )

    new_admin = User(
        username=username,
        email=email,
        password_hash=hash_password(data.password),
        role="admin",
        is_active=True,
        email_verified=False,
    )

    db.add(new_admin)

    try:
        db.commit()

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            409,
            "Username or email already exists",
        )

    try:
        issue_verification(db, new_admin)
    except Exception:
        raise HTTPException(503, "Administrator account was created, but the invitation email failed. Resend after restoring SMTP.")

    audit(
        db,
        actor,
        "admin.created",
        new_admin.username,
        request,
    )

    return {
        "message": "Administrator created. The invited operator must verify their email before logging in.",
    }


@app.get("/api/admin/admins")
def list_admins(
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*SUPER_ROLES)),
):
    return [
        {
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "role": user.role,
            "active": user.is_active,
        }
        for user in db.scalars(
            select(User)
            .where(User.role != "player")
            .order_by(User.id)
        ).all()
    ]


@app.delete("/api/admin/admins/{user_id}")
def revoke_admin(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(role_dep(*SUPER_ROLES)),
):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(404, "Administrator not found")
    if target.role == "super_admin":
        raise HTTPException(403, "The Super Admin account is protected")
    if target.id == actor.id:
        raise HTTPException(403, "You cannot revoke your own administrator access")

    previous_role = target.role
    target.role = "player"
    db.commit()

    audit(
        db,
        actor,
        "admin.access_revoked",
        f"{target.username} ({previous_role} -> player)",
        request,
    )
    return {
        "message": "Administrator access revoked. The account remains available as a player.",
    }


# --------------------------------------------------
# FRONTEND STATIC FILES
# --------------------------------------------------

FRONTEND_DIR = (
    Path(__file__).resolve().parents[2]
    / "frontend"
    / "public"
)

if FRONTEND_DIR.is_dir():
    app.mount(
        "/",
        StaticFiles(
            directory=str(FRONTEND_DIR),
            html=True,
        ),
        name="frontend",
    )
