# ShopGen AI — Cloud Architecture Report

**Date:** 2026-12-09 (IST)

---

## Option A: Low-Cost Startup Architecture (0–250 Customers)
- **Compute:** Single AWS EC2 `t3.small` (2 vCPU, 2 GB RAM) or Lightsail 2 GB running `docker-compose.prod.yml` (`nginx`, `web`, `api` + BullMQ workers, `ai-service`, `postgres:16-alpine`, `redis:7-alpine`).
- **Storage:** Private AWS S3 bucket (`ap-south-1`) for invoices, product images, creatives, and encrypted daily `pg_dump` backups.
- **Estimated Monthly Cost:** ~\$20–\$28 USD/month (~₹1,700–₹2,400/month), profitable at just **7–9 paying ₹299/month customers**.
- **Scaling Limit:** Single-host vertical scaling up to ~250–400 active SMBs before separating DB/Redis.

## Option B: Scalable Production Architecture (250–1,000+ Customers)
- **Frontend & Edge:** AWS CloudFront + ECS Fargate (`web`) or Vercel Pro.
- **Backend & AI:** AWS ECS Fargate (`api` + dedicated BullMQ worker service + `ai-service`) behind Application Load Balancer (ALB) with ACM TLS.
- **Database & Cache:** Amazon RDS PostgreSQL (`db.t4g.small` Multi-AZ) + Amazon ElastiCache Redis (`cache.t4g.micro` TLS).
- **Storage:** Private AWS S3 + CloudFront signed URLs.
- **Estimated Monthly Cost:** ~\$95–\$145 USD/month (~₹8,000–₹12,200/month).
