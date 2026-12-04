# Kinetix Engineering Studio — Deployment & Operations Guide

## Environment Variables
See `.env.example`:
- `GEMINI_API_KEY`: Server-side key for Gemini AI interpretation & Google Search Grounding. Never expose to frontend.
- `ADMIN_BOOTSTRAP_PASSCODE`: Optional passcode required for initial admin claim in shared environments.
- `DB_CLIENT` / `DATA_DIR` / `DATABASE_URL`: Embedded local mode defaults to SQLite (`DATA_DIR/kinetix.db`). Set `DB_CLIENT="postgres"` and `DATABASE_URL` when provisioning a multi-user PostgreSQL deployment.
- `PORT`: Listening HTTP/WebSocket port (default `3000`).
- `NODE_ENV`: `production` serves compiled Vite assets from `dist/`.

## Local / Bare-Metal Run
```bash
npm ci
npm run build
npm start
```

## Docker / Cloud Run Deployment
```bash
docker compose up --build -d
```
Persistent SQLite database (`data/kinetix.db`) is mounted at `/app/data`. Transient database journal/WAL files (`*.db-wal`, `*.db-shm`) and generated archive zips (`public/downloads/*.zip`) are excluded from version control via `.gitignore`.

## Database Migrations & Backups
- Schema upgrades run automatically and idempotently on boot via `schema_migrations` (`data/kinetix.db` is never wiped).
- Administrators can export a full JSON workspace snapshot via `POST /api/admin/backup` or the **System & RBAC** panel and restore non-destructively via `POST /api/admin/restore`.
