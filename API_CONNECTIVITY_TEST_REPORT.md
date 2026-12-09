# ShopGen AI — API Connectivity Test Report

**Date:** 2026-12-09

| Check | Type | Result | Details |
| :--- | :--- | :--- | :--- |
| **PostgreSQL (`127.0.0.1:5432`)** | Real Local Connection | **PASS** | `pg_isready` -> `accepting connections` |
| **Redis (`127.0.0.1:6379`)** | Real Local Connection | **PASS** | `redis-cli ping` -> `PONG` |
| **API Integration & Unit Suites** | Mocked / Local Unit | **PASS (`78/78`)** | Covers Razorpay, WhatsApp, Email, BullMQ, AI Advisor, Ads, Security |
| **AI Service Pytest** | Mocked / Local Unit | **PASS (`18/18`)** | Covers OCR, LLM fallback, Advisor metrics |
| **Live External APIs** | Live Network | **BLOCKED** | `.env` not configured with live Razorpay/AI/Email/Meta/Google/S3 keys |
