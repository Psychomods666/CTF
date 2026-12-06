import os, json, re, secrets, hashlib
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pathlib import Path
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from .db import Base, engine, get_db, SessionLocal
from .models import User, Challenge, Solve, Setting, AuditLog
from .schemas import RegisterIn, LoginIn, ChallengeIn, UserRoleIn, SettingIn, SubmitFlagIn
from .security import hash_password, verify_password, create_token, current_user, require_roles

SECURE_COOKIE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
SUPER_ROLES = ("super_admin",)
CONTENT_ROLES = ("super_admin", "admin", "ctf_manager", "challenge_author")
ADMIN_ROLES = ("super_admin", "admin", "ctf_manager", "moderator", "support")

def audit(db, actor, action, target="", request=None):
    db.add(AuditLog(actor_id=actor.id if actor else None, action=action,
                    target=target[:160], ip=(request.client.host if request and request.client else "")[:64]))
    db.commit()


def bootstrap():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.scalar(select(func.count(User.id))) == 0:
            email = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "psychomods55@gmail.com").lower()
            password = os.getenv("BOOTSTRAP_ADMIN_PASSWORD")
            username = os.getenv("BOOTSTRAP_ADMIN_USERNAME", "psychomods-admin")

            if not password or len(password) < 12:
                raise RuntimeError(
                    "Set BOOTSTRAP_ADMIN_PASSWORD to at least 12 characters"
                )

            db.add(User(
                username=username,
                email=email,
                password_hash=hash_password(password),
                role="super_admin",
                is_active=True,
                email_verified=True
            ))

            try:
                db.commit()
            except IntegrityError:
                db.rollback()

                existing_admin = db.scalar(
                    select(User).where(
                        User.email == email,
                        User.role == "super_admin"
                    )
                )

                if not existing_admin:
                    raise

        defaults = {
            "brand": {
                "name": "PSYCHOMODS CTF",
                "tagline": "ENTER. EXPLORE. EXPLOIT.",
                "primary": "#B7FF00",
                "accent": "#5B18FF",
                "background": "#050505"
            },
            "world": {
                "enabled": True,
                "particles": True,
                "camera_speed": 1,
                "environment": "neon-frontier"
            },
            "site": {
                "registration_open": True,
                "maintenance_mode": False
            }
        }

        for key, value in defaults.items():
            if not db.get(Setting, key):
                db.add(Setting(key=key, value=json.dumps(value)))

        db.commit()
    finally:
        db.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    bootstrap()
    yield

app = FastAPI(title="PSYCHOMODS CTF API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=[], allow_credentials=True, allow_methods=["GET","POST","PUT","PATCH","DELETE"], allow_headers=["Content-Type","X-CSRF-Token"])

def user_dep(request: Request, db: Session = Depends(get_db)):
    return current_user(request, db)

def role_dep(*roles):
    def dependency(user: User = Depends(user_dep)):
        require_roles(user, *roles)
        return user
    return dependency

def setting_json(db, key, fallback=None):
    item = db.get(Setting, key)
    if not item: return fallback
    try: return json.loads(item.value)
    except Exception: return fallback

@app.get("/api/health")
def health():
    return {"status":"ok","service":"psychomods-ctf-api"}

@app.post("/api/auth/register", status_code=201)
def register(data: RegisterIn, request: Request, db: Session = Depends(get_db)):
    site = setting_json(db, "site", {})
    if site.get("registration_open") is False:
        raise HTTPException(403, "Registration is currently closed")
    if db.scalar(select(User).where((User.email == data.email.lower()) | (User.username == data.username))):
        raise HTTPException(409, "Username or email already exists")
    user = User(username=data.username, email=data.email.lower(), password_hash=hash_password(data.password),
                role="player", email_verified=False)
    db.add(user); db.commit(); db.refresh(user)
    audit(db, user, "account.registered", user.username, request)
    return {"id":user.id,"username":user.username,"message":"Account created. Email verification is not configured yet; contact an administrator to verify your account."}

@app.post("/api/auth/login")
def login(data: LoginIn, response: Response, request: Request, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where((User.email == data.identity.lower()) | (User.username == data.identity)))
    if not user or not verify_password(data.password, user.password_hash) or not user.is_active:
        raise HTTPException(401, "Invalid credentials")
    token = create_token(user)
    response.set_cookie("pm_session", token, httponly=True, secure=SECURE_COOKIE,
                        samesite="lax", max_age=43200, path="/")
    audit(db, user, "auth.login", user.username, request)
    return {"id":user.id,"username":user.username,"role":user.role}

@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie("pm_session", path="/")
    return {"message":"Logged out"}

@app.get("/api/auth/me")
def me(user: User = Depends(user_dep)):
    return {"id":user.id,"username":user.username,"email":user.email,"role":user.role,
            "email_verified":user.email_verified}

@app.get("/api/public/config")
def public_config(db: Session = Depends(get_db)):
    return {key:setting_json(db,key,{}) for key in ("brand","world","site")}

@app.get("/api/challenges")
def challenges(db: Session = Depends(get_db), user: User = Depends(user_dep)):
    rows = db.scalars(select(Challenge).where(Challenge.published == True).order_by(Challenge.id.desc())).all()
    solved = {s.challenge_id for s in db.scalars(select(Solve).where(Solve.user_id == user.id)).all()}
    return [{"id":c.id,"slug":c.slug,"title":c.title,"category":c.category,"difficulty":c.difficulty,
             "points":c.points,"description":c.description,"solved":c.id in solved} for c in rows]

@app.post("/api/challenges/{challenge_id}/submit")
def submit(challenge_id: int, data: SubmitFlagIn, request: Request,
           db: Session = Depends(get_db), user: User = Depends(user_dep)):
    challenge = db.get(Challenge, challenge_id)
    if not challenge or not challenge.published:
        raise HTTPException(404, "Challenge not found")
    if db.scalar(select(Solve).where(Solve.user_id==user.id, Solve.challenge_id==challenge.id)):
        return {"correct":True,"already_solved":True,"message":"Already solved"}
    candidate = hashlib.sha256(data.flag.strip().encode()).hexdigest()
    if not secrets.compare_digest(candidate, challenge.flag_hash):
        audit(db, user, "challenge.flag_incorrect", challenge.slug, request)
        raise HTTPException(400, "Incorrect flag")
    db.add(Solve(user_id=user.id, challenge_id=challenge.id, points_awarded=challenge.points))
    db.commit()
    audit(db, user, "challenge.solved", challenge.slug, request)
    return {"correct":True,"points":challenge.points,"message":"Flag captured"}

@app.get("/api/leaderboard")
def leaderboard(db: Session = Depends(get_db)):
    rows = db.execute(select(User.username, func.coalesce(func.sum(Solve.points_awarded),0).label("score"),
                             func.count(Solve.id).label("solves"))
                      .outerjoin(Solve, Solve.user_id==User.id)
                      .where(User.is_active==True, User.role=="player")
                      .group_by(User.id).order_by(func.sum(Solve.points_awarded).desc())).all()
    return [{"rank":i+1,"username":r.username,"score":int(r.score or 0),"solves":r.solves} for i,r in enumerate(rows)]

@app.get("/api/admin/overview")
def overview(db: Session = Depends(get_db), user: User = Depends(role_dep(*ADMIN_ROLES))):
    return {"users":db.scalar(select(func.count(User.id))),"challenges":db.scalar(select(func.count(Challenge.id))),
            "published":db.scalar(select(func.count(Challenge.id)).where(Challenge.published==True)),
            "solves":db.scalar(select(func.count(Solve.id)))}

@app.get("/api/admin/users")
def list_users(db: Session = Depends(get_db), user: User = Depends(role_dep(*ADMIN_ROLES))):
    return [{"id":u.id,"username":u.username,"email":u.email,"role":u.role,"active":u.is_active,
             "verified":u.email_verified,"created_at":u.created_at.isoformat()} for u in db.scalars(select(User).order_by(User.id.desc())).all()]

@app.patch("/api/admin/users/{user_id}")
def update_user(user_id: int, data: UserRoleIn, request: Request,
                db: Session = Depends(get_db), actor: User = Depends(role_dep(*SUPER_ROLES))):
    target = db.get(User, user_id)
    if not target: raise HTTPException(404,"User not found")
    if target.role == "super_admin": raise HTTPException(403,"Super Admin cannot be modified through this endpoint")
    target.role=data.role; target.is_active=data.is_active
    db.commit(); audit(db,actor,"user.updated",target.username,request)
    return {"message":"User updated"}

@app.post("/api/admin/challenges", status_code=201)
def create_challenge(data: ChallengeIn, request: Request,
                     db: Session = Depends(get_db), actor: User = Depends(role_dep(*CONTENT_ROLES))):
    if db.scalar(select(Challenge).where(Challenge.slug==data.slug)):
        raise HTTPException(409,"Challenge slug already exists")
    c=Challenge(slug=data.slug,title=data.title,category=data.category,difficulty=data.difficulty,
                points=data.points,description=data.description,
                flag_hash=hashlib.sha256(data.flag.strip().encode()).hexdigest(),published=data.published)
    db.add(c); db.commit(); db.refresh(c); audit(db,actor,"challenge.created",c.slug,request)
    return {"id":c.id,"message":"Challenge created"}

@app.put("/api/admin/challenges/{challenge_id}")
def update_challenge(challenge_id: int, data: ChallengeIn, request: Request,
                     db: Session = Depends(get_db), actor: User = Depends(role_dep(*CONTENT_ROLES))):
    c=db.get(Challenge,challenge_id)
    if not c: raise HTTPException(404,"Challenge not found")
    if db.scalar(select(Challenge).where(Challenge.slug==data.slug,Challenge.id!=c.id)):
        raise HTTPException(409,"Challenge slug already exists")
    c.slug=data.slug;c.title=data.title;c.category=data.category;c.difficulty=data.difficulty
    c.points=data.points;c.description=data.description;c.published=data.published
    if data.flag.strip(): c.flag_hash=hashlib.sha256(data.flag.strip().encode()).hexdigest()
    db.commit();audit(db,actor,"challenge.updated",c.slug,request)
    return {"message":"Challenge updated"}

@app.delete("/api/admin/challenges/{challenge_id}")
def delete_challenge(challenge_id: int, request: Request,
                     db: Session = Depends(get_db), actor: User = Depends(role_dep("super_admin","admin","ctf_manager"))):
    c=db.get(Challenge,challenge_id)
    if not c: raise HTTPException(404,"Challenge not found")
    db.query(Solve).filter(Solve.challenge_id==c.id).delete()
    db.delete(c);db.commit();audit(db,actor,"challenge.deleted",str(challenge_id),request)
    return {"message":"Challenge deleted"}

@app.get("/api/admin/settings")
def get_settings(db: Session = Depends(get_db), actor: User = Depends(role_dep("super_admin","admin"))):
    return {k:setting_json(db,k,{}) for k in ("brand","world","site")}

@app.put("/api/admin/settings/{key}")
def put_setting(key: str, data: SettingIn, request: Request,
                db: Session = Depends(get_db), actor: User = Depends(role_dep("super_admin","admin"))):
    if key not in ("brand","world","site"):
        raise HTTPException(400,"Unsupported setting group")
    value=data.value
    if not isinstance(value,dict): raise HTTPException(400,"Setting value must be an object")
    allowed={
      "brand":{"name","tagline","primary","accent","background"},
      "world":{"enabled","particles","camera_speed","environment"},
      "site":{"registration_open","maintenance_mode"}
    }[key]
    if set(value)-allowed: raise HTTPException(400,"Unsupported setting field")
    if key=="brand":
        for color in ("primary","accent","background"):
            if color in value and not re.fullmatch(r"#[0-9A-Fa-f]{6}",str(value[color])):
                raise HTTPException(400,"Colors must be six-digit hex values")
        if "name" in value and not 2 <= len(str(value["name"])) <= 50:
            raise HTTPException(400,"Brand name must be 2-50 characters")
    item=db.get(Setting,key)
    if not item: item=Setting(key=key,value="{}");db.add(item)
    item.value=json.dumps(value)
    db.commit();audit(db,actor,"settings.updated",key,request)
    return {"message":"Settings saved"}

@app.get("/api/admin/audit")
def audit_logs(db: Session = Depends(get_db), actor: User = Depends(role_dep("super_admin","admin"))):
    logs=db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(100)).all()
    return [{"id":x.id,"actor_id":x.actor_id,"action":x.action,"target":x.target,
             "ip":x.ip,"created_at":x.created_at.isoformat()} for x in logs]

@app.post("/api/admin/admins", status_code=201)
def create_admin(data: RegisterIn, request: Request,
                 db: Session = Depends(get_db), actor: User = Depends(role_dep(*SUPER_ROLES))):
    if db.scalar(select(User).where((User.email==data.email.lower())|(User.username==data.username))):
        raise HTTPException(409,"Username or email already exists")
    new=User(username=data.username,email=data.email.lower(),password_hash=hash_password(data.password),
             role="admin",is_active=True,email_verified=True)
    db.add(new);db.commit();audit(db,actor,"admin.created",new.username,request)
    return {"message":"Restricted admin created"}

@app.get("/api/admin/admins")
def list_admins(db: Session = Depends(get_db), actor: User = Depends(role_dep(*SUPER_ROLES))):
    return [{"id":u.id,"username":u.username,"email":u.email,"role":u.role,"active":u.is_active}
            for u in db.scalars(select(User).where(User.role!="player").order_by(User.id)).all()]


# Serve the frontend from the same origin as the API. This keeps the session cookie
# first-party and avoids cross-origin cookie/CORS problems on Render.
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend" / "public"

if FRONTEND_DIR.is_dir():
    app.mount(
        "/",
        StaticFiles(directory=str(FRONTEND_DIR), html=True),
        name="frontend"
    )
