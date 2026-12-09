# ShopGen AI — CI/CD Pipeline Report

**Date:** 2026-12-09 (IST)  
**Workflow File:** `.github/workflows/ci-cd.yml`

---

## 1. Pipeline Stages
1. **`verify-and-test`:** Secret-leak scan (`git grep`), `npm ci`, `prisma:generate`, `tsc --noEmit` (API & Web), NestJS unit tests (`78` tests), Python AI `pytest` (`18` tests), `build:api`, and `build:web`.
2. **`docker-build`:** Builds `apps/api/Dockerfile`, `apps/web/Dockerfile`, and `apps/ai-service/Dockerfile` via Docker Buildx.
3. **`deploy-staging`:** Runs on `staging` branch pushes under GitHub `staging` environment.
4. **`deploy-production`:** Runs on `main` branch pushes under GitHub `production` environment (**requires manual Founder approval** in GitHub Environments).
