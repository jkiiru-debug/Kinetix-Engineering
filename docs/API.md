# Kinetix Universal Engineering Studio — API Reference

## Authentication & RBAC
- `GET /api/auth/status` — Current session & admin bootstrap state.
- `POST /api/auth/claim-admin` — Bootstrap first admin account (gated by `ADMIN_BOOTSTRAP_PASSCODE` if set).
- `POST /api/auth/register` / `POST /api/auth/login` / `POST /api/auth/logout`

## Registries & Materials
- `GET /api/materials` | `POST /api/materials/custom`
- `GET /api/standards`
- `GET /api/disciplines` | `POST /api/disciplines/custom`
- `GET /api/plugins` | `POST /api/plugins` | `POST /api/plugins/:id/toggle`

## Projects, Intake, Workflow & Revisions
- `GET /api/projects?includeArchived=false`
- `GET /api/projects/:id`
- `POST /api/intake/parse-files` — Safe multi-file parser (STEP/IGES/STL/OBJ/DXF/IFC/CSV/XLSX/PDF/JSON).
- `POST /api/projects/parse-assignment` — Universal multidisciplinary interpretation + discipline discovery.
- `POST /api/projects` — Create project & execute dynamic workflow (with optional `runInternetResearch` & `researchIntensity`).
- `POST /api/projects/:id/parameters` — Parametric update + dependent recalculation revision.
- `POST /api/projects/:id/optimize` — Closed-loop multi-objective optimization.
- `POST /api/projects/:id/workflow/:jobId/cancel` — Cancel active workflow job.
- `PATCH /api/projects/:id/archive` — Archive or restore project.
- `GET /api/projects/:id/revisions/compare?revA=&revB=` — Side-by-side metric & parameter diff.
- `POST /api/projects/:id/revisions/:revNum/activate` — Non-destructive revision rollback.
- `POST /api/projects/:id/review` — Independent review & production release gate.
- `GET/POST /api/projects/:id/comments` & `GET/POST/PATCH /api/projects/:id/tasks`

## Internet Intelligence & Knowledge Acquisition
- `GET /api/research/settings` | `PUT /api/research/settings` — Intensity (`standard|deep|extensive|maximum`), concurrency, byte caps, timeouts, `robots.txt` toggle.
- `GET /api/research/analytics` — Cache hit rate, provider breakdown, KB document count.
- `POST /api/projects/:id/research` — Execute 7-agent live internet research for project.
- `GET /api/projects/:id/research` — Retrieve latest & historical research reports.
- `GET /api/knowledge/search?q=` — TF-IDF semantic & keyword search over acquired knowledge repository.
- `POST /api/projects/:id/research/apply-parameter` — Engineer-confirmed parameter application with source provenance & audit logging.

## Exports & Backup
- `GET /api/projects/:id/export/:format` — Supports `step`, `iges`, `dxf`, `stl`, `obj`, `ifc`, `svg`, `bom-csv`, `bim-csv`, `dossier`, `kcad`.
- `POST /api/admin/backup` | `POST /api/admin/restore`
