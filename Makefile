.PHONY: up down logs ps build
up:
	docker compose up -d --build
down:
	docker compose down
logs:
	docker compose logs -f
ps:
	docker compose ps
build:
	docker compose build --no-cache
