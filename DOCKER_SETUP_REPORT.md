# ShopGen AI — Docker Setup Report

**Date:** 2026-12-09 (IST)

---

## 1. Production Dockerfiles Created

| Service | File | Base Image | Non-Root User | Healthcheck |
|---|---|---|---|---|
| **NestJS API + BullMQ** | `apps/api/Dockerfile` | `node:22-alpine` (multi-stage) | `nestjs` (1001) | `GET /api/health` |
| **Next.js Web** | `apps/web/Dockerfile` | `node:22-alpine` (multi-stage) | `nextjs` (1001) | `GET /` |
| **Python AI & OCR** | `apps/ai-service/Dockerfile` | `python:3.12-slim` | `aiuser` | `GET /health` |

## 2. Production Compose Stack (`docker-compose.prod.yml`)
- **Services:** `postgres` (`postgres:16-alpine`), `redis` (`redis:7-alpine` with `--requirepass` + `--appendonly yes`), `ai-service`, `api`, `web`, `nginx` (`nginx:1.27-alpine`).
- **Network Isolation:** Only `nginx` exposes ports `80` and `443`; PostgreSQL, Redis, API, Web, and AI communicate strictly over `shopgen_internal`.
- **Resource Limits & Graceful Shutdown:** Memory limits configured per service; `STOPSIGNAL SIGTERM` ensures BullMQ workers and Prisma disconnect cleanly.
- **Local Verification Note:** `docker` CLI is not installed on this macOS host (`docker not found`), so container image builds are validated in CI (`.github/workflows/ci-cd.yml`) rather than locally.
