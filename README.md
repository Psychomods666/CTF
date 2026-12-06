# PSYCHOMODS CTF

A self-hosted CTF platform starter with a responsive cyber-themed player portal, interactive canvas world, challenge/flag engine, leaderboard, role-based administration, appearance settings and Docker deployment.

## What is included

- Public player registration and cookie-based login/logout
- Argon2id password hashing
- One bootstrap Super Admin
- Restricted admin creation and role assignment
- Roles: `super_admin`, `admin`, `ctf_manager`, `challenge_author`, `moderator`, `support`, `player`
- Challenge creation, publishing, deletion and server-side SHA-256 flag verification
- Per-user solve uniqueness and leaderboard
- Persistent brand, world and site configuration
- Audit events for account creation, logins, flag submissions and admin changes
- Responsive frontend with animated canvas network, interactive sector filters and reduced-motion CSS
- Docker Compose with PostgreSQL, FastAPI and Nginx

## Important scope notes

This is a working **MVP foundation**, not a finished enterprise competition suite. The first release includes core player, challenge and admin workflows. Competition scheduling, team scoring, email delivery/verification, MFA, file attachments, dynamic challenge containers, visual drag-and-drop page building, 3D model upload/scene editing, and full configuration version rollback are not implemented yet. Do not advertise those as available until implemented and tested.

The world currently uses a lightweight animated canvas network and selectable category nodes, not a full Three.js 3D scene. This keeps the first release performant on mobile and provides a stable base for the later 3D scene editor.

## Requirements

- Linux VPS or local Docker host
- Docker Engine and Docker Compose plugin
- A domain and TLS reverse proxy for public production use

## Quick start

1. Copy environment template:

   ```bash
   cp .env.example .env
   ```

2. Generate strong secrets. For example:

   ```bash
   openssl rand -hex 32
   ```

   Put the result into `JWT_SECRET`. Set a unique long `POSTGRES_PASSWORD` and a strong `BOOTSTRAP_ADMIN_PASSWORD`.

3. Start:

   ```bash
   docker compose up -d --build
   ```

4. Open:

   `http://YOUR_SERVER_IP:8080`

5. Log in using the bootstrap email/password from `.env`. Change the initial password immediately after first login (password change UI is not included in this MVP; until it is added, use a secure password manager and rotate by updating the user through a controlled maintenance procedure).

6. Check API health:

   `http://YOUR_SERVER_IP:8080/api/health`

## Production deployment checklist

- Put Nginx, Caddy or Traefik in front and enable HTTPS.
- Set `COOKIE_SECURE=true` in `.env`.
- Set `HTTP_PORT` to a loopback-only port if a reverse proxy runs on the host.
- Use unique secrets and never commit `.env`.
- Restrict database access to the internal Docker network.
- Configure firewall rules; expose only HTTPS.
- Back up PostgreSQL regularly and test restores.
- Monitor container logs and disk usage.
- Keep Docker images and host packages updated.
- Add MFA, email verification and password recovery before opening public registration at scale.
- Apply database migrations (Alembic) before evolving production schemas; current MVP uses SQLAlchemy `create_all` for initial bootstrap only.

## Admin access model

- The first account created on an empty database becomes `super_admin`.
- Only Super Admin can create administrators and change user roles.
- Admin and Super Admin can edit global appearance settings.
- Challenge content permissions are assigned by role.
- Super Admin cannot be modified using the normal user-role endpoint.

## API overview

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/auth/register` | Public |
| POST | `/api/auth/login` | Public |
| POST | `/api/auth/logout` | Authenticated cookie |
| GET | `/api/auth/me` | Authenticated |
| GET | `/api/public/config` | Public |
| GET | `/api/challenges` | Authenticated |
| POST | `/api/challenges/{id}/submit` | Authenticated |
| GET | `/api/leaderboard` | Public |
| GET | `/api/admin/overview` | Admin roles |
| GET | `/api/admin/users` | Admin roles |
| PATCH | `/api/admin/users/{id}` | Super Admin |
| POST | `/api/admin/challenges` | Content roles |
| PUT | `/api/admin/challenges/{id}` | Content roles |
| DELETE | `/api/admin/challenges/{id}` | Super Admin/Admin/CTF Manager |
| GET/PUT | `/api/admin/settings` | Super Admin/Admin |
| GET | `/api/admin/audit` | Super Admin/Admin |
| GET/POST | `/api/admin/admins` | Super Admin |

## Security notes

- Flags are never returned by challenge listing endpoints; only SHA-256 hashes are stored.
- Challenge execution is deliberately not provided. Never run untrusted challenge binaries inside the API container or on the host.
- Add a dedicated isolated challenge worker service before supporting dynamic instances.
- The current cookie auth is same-origin and uses SameSite=Lax. Add a robust CSRF token flow and rate limiting before a high-risk public launch.
- Email verification is not implemented: registration creates unverified accounts, but this MVP does not yet enforce verification on login.
- No MFA or password-reset flow is included yet.
- Add automated tests and a migration framework before production schema changes.

## Useful commands

```bash
docker compose ps
docker compose logs -f api
docker compose logs -f web
docker compose down
docker compose down            # preserves database volume
docker compose down -v         # DELETES database volume and all data
```

## License

Choose and add a license before publishing this repository.
