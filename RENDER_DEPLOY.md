# PSYCHOMODS CTF — Free Render deployment

This deployment runs the FastAPI backend and static frontend in one Render Web Service, with PostgreSQL hosted separately on Neon. The same-origin setup is intentional: the browser session cookie remains first-party.

## Render service settings

- Service type: Web Service
- Runtime: Python 3
- Root directory: leave blank (repository root)
- Build command: `pip install -r backend/requirements.txt`
- Start command: `uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port $PORT`
- Instance type: Free
- Health check path: `/api/health`

## Required environment variables

Set these in Render's Environment page. Generate the secrets locally; do not commit them.

- `DATABASE_URL`: Neon pooled PostgreSQL URL, using the SQLAlchemy driver prefix `postgresql+psycopg://` and `?sslmode=require`
- `JWT_SECRET`: at least 32 random bytes, preferably 64 hexadecimal characters
- `COOKIE_SECURE`: `true`
- `BOOTSTRAP_ADMIN_EMAIL`: your private admin email
- `BOOTSTRAP_ADMIN_PASSWORD`: unique password of at least 12 characters
- `BOOTSTRAP_ADMIN_USERNAME`: your chosen initial admin username

The first startup creates the Super Admin only if the database has no users. If a user already exists, changing the bootstrap variables will not reset or replace that account.

## Important free-tier limitations

- Render Free Web Services sleep after 15 minutes without inbound traffic and may take around a minute to wake.
- The service filesystem is ephemeral. Do not store uploads, database files, or important data on it.
- Use the external PostgreSQL database for all persistent application data.
- Render Free PostgreSQL expires after 30 days; do not use it for long-term data.
- This MVP does not run dynamic challenge containers. Do not enable arbitrary challenge execution on the web service.
- Back up the Neon database regularly and test restoration before inviting users.

## Local validation

From the repository root:

```bash
python -m compileall -q backend/app
```

For local runtime testing, configure `DATABASE_URL`, `JWT_SECRET`, and bootstrap variables, then run:

```bash
pip install -r backend/requirements.txt
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000` and check `http://127.0.0.1:8000/api/health`.
