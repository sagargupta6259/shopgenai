# ShopGen AI — AWS Deployment Guide

**Date:** 2026-12-09 (IST)  
**Target Region:** `ap-south-1` (Mumbai) — lowest latency for Indian SMBs, Razorpay INR, and Meta India.

---

## 1. Recommended Startup Server Preparation (Option A: EC2 `t3.small` / Lightsail 2 GB)

1. **Provision Instance:** Ubuntu 24.04 LTS (`t3.small`, 2 vCPU, 2 GB RAM, 30 GB gp3 EBS).
2. **Security Group (Firewall):**
   - Allow `80/tcp` (HTTP -> HTTPS redirect) and `443/tcp` (HTTPS) from `0.0.0.0/0`.
   - Allow `22/tcp` (SSH) **only** from Founder static IP (prefer AWS SSM Session Manager).
   - **Never** expose `5432` (PostgreSQL), `6379` (Redis), `4000` (API), or `8000` (AI) publicly.
3. **IAM Role:** Least-privilege EC2 instance profile with `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` scoped to `arn:aws:s3:::shopgen-ai-assets/*` and `ssm:GetParameter` for secrets.
4. **Install Docker & Compose:**
   ```bash
   sudo apt-get update && sudo apt-get install -y docker.io docker-compose-plugin
   sudo usermod -aG docker ubuntu
   ```
5. **Deploy Stack:**
   ```bash
   cp .env.example .env   # Populate production secrets
   docker compose -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.prod.yml exec api npm --workspace=apps/api run prisma:deploy
   ```
6. **Bootstrap Founder Super Admin:**
   ```bash
   docker compose -f docker-compose.prod.yml exec api npm --workspace=apps/api run bootstrap:founder
   ```

*(No AWS resources were purchased or provisioned during this local preparation.)*
