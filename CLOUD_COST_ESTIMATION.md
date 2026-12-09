# ShopGen AI — Cloud Cost Estimation (₹299/Month SaaS Model)

**Date:** 2026-12-09 (IST)  
**Assumptions:** AWS `ap-south-1` (Mumbai), `1 USD ≈ ₹84`, ₹299/month All Access plan, AI token cap `250,000` tokens/org/month (`gpt-4o-mini` / `gemini-2.0-flash`), Razorpay ~2% fee (~₹6/txn), transactional email ~₹0–₹0.08/email, WhatsApp utility templates ~₹0.12/msg.

| Customer Scale | Gross MRR (₹) | Infra (AWS) | AI + Email + WA + Razorpay | Total Est. Cost (₹) | Est. Gross Margin |
|---:|---:|---:|---:|---:|---:|
| **10** | ₹2,990 | ₹1,850 (`t3.small` + S3) | ₹250 | **₹2,100** | ~30% |
| **50** | ₹14,950 | ₹2,200 (`t3.small` + S3/backups) | ₹1,250 | **₹3,450** | ~77% |
| **100** | ₹29,900 | ₹3,600 (`t3.medium` + S3) | ₹2,500 | **₹6,100** | ~80% |
| **500** | ₹1,49,500 | ₹10,500 (ECS/RDS/ElastiCache) | ₹12,500 | **₹23,000** | ~85% |
| **1,000** | ₹2,99,000 | ₹16,500 (Scaled ECS/RDS/Redis) | ₹25,000 | **₹41,500** | ~86% |

- **AWS Budget Alert:** Configure AWS Budgets for `$30/mo` (alert at 80% / 100%) on startup host.
