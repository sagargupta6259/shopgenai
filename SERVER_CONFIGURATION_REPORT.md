# ShopGen AI — Server Configuration Report

**Recommended Architecture (Startup):**
- **Region:** `ap-south-1` (Mumbai, India)
- **Compute:** AWS Lightsail 4GB RAM / 2 vCPU or EC2 `t3.medium` (Ubuntu 24.04 LTS)
- **Public Ports:** `22` (SSH key-only, restricted IP), `80` (HTTP->HTTPS redirect), `443` (HTTPS via Nginx/Caddy)
- **Private Ports (Never Exposed):** `5432` (PostgreSQL), `6379` (Redis), `8000` (Python AI Service), `3001` (NestJS API internal)
- **Status:** `CONFIGURATION READY` — awaiting Founder-provisioned server IP and SSH access.
