# ShopGen AI — Load & Reliability Test Report

**Date:** 2026-12-09 (IST)

- **Local Compiled Baseline (`npm run start`):**
  - `GET /api/health`: `11.92 ms` (`200 OK`, PostgreSQL + Redis connected)
  - `GET http://127.0.0.1:8000/health`: `1.39 ms` (`200 OK`, RapidOCR ready)
  - `GET http://127.0.0.1:3000/`: `26.88 ms` (`200 OK`, gzip enabled)
- **Full 33-Scenario Sequential + Concurrent E2E (`test:e2e`):** `33/33` passed in `16.25 s` with `0` unhandled crashes, including concurrent row-lock return tests and Redis/BullMQ deduplication.
- **Note:** Multi-hundred-user cloud load testing is deferred until staging AWS infrastructure is provisioned.
