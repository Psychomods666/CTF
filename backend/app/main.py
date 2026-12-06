def bootstrap():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    try:
        email = os.getenv(
            "BOOTSTRAP_ADMIN_EMAIL",
            "psychomods55@gmail.com"
        ).lower()

        username = os.getenv(
            "BOOTSTRAP_ADMIN_USERNAME",
            "psychomods-admin"
        )

        existing_admin = db.scalar(
            select(User).where(User.email == email)
        )

        if existing_admin:
            # The configured bootstrap account already exists.
            # Ensure it has Super Admin access.
            existing_admin.role = "super_admin"
            existing_admin.is_active = True
            existing_admin.email_verified = True
            db.commit()

        else:
            password = os.getenv("BOOTSTRAP_ADMIN_PASSWORD")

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

                # Another startup may have created this account.
                existing_admin = db.scalar(
                    select(User).where(User.email == email)
                )

                if not existing_admin:
                    raise

                existing_admin.role = "super_admin"
                existing_admin.is_active = True
                existing_admin.email_verified = True
                db.commit()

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
