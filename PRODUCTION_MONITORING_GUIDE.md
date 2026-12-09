# ShopGen AI — Production Monitoring & Alerting Guide

**Date:** 2026-12-09 (IST)

---

## 1. Built-In Health & Observability Endpoints
- **API + DB + Redis Health:** `GET /api/health` (`200 OK` with `database: connected`, `redis: connected`, `uptimeSeconds`).
- **AI Microservice Health:** `GET http://ai-service:8000/health` (OCR & LLM status).
- **Founder Super Admin Health:** `GET /api/founder/health` (DB, Redis, AI, Razorpay, Email, WhatsApp, Webhook & 24h BullMQ/Automation stats).
- **Secret Redaction:** `GlobalExceptionFilter` & `PrismaExceptionFilter` mask DB URLs, passwords, OTPs, and API keys from all logs.

## 2. CloudWatch / Uptime Alerts to Configure
1. **HTTP Uptime:** External monitor (UptimeRobot / Route53 Health Check) polling `https://api.example.com/api/health` every 60s.
2. **Host Metrics (CloudWatch Agent):** Alert on CPU > 80% (5m), RAM > 85%, Disk > 80%.
3. **SSL Expiry:** Alert 14 days before Let's Encrypt certificate expiration.
