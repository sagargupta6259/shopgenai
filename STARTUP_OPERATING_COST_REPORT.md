# ShopGen AI — Startup Operating Cost & Unit Economics Report

**Subscription Plan:** ₹299/month INR (29900 paise) · **Free Trial:** 10 days · **Status:** `READY FOR PRIVATE BETA`

## 1. Monthly Fixed Infrastructure Cost (Low-Cost Startup Architecture)

| Component | Recommended Option | Est. Monthly Cost (USD) | Est. Monthly Cost (INR) |
| :--- | :--- | :---: | :---: |
| Compute (Web + API + AI + Worker) | AWS Lightsail 4GB / EC2 `t3.medium` | \$20 – \$30 | ₹1,700 – ₹2,550 |
| Database | Managed PostgreSQL (Lightsail / RDS `db.t4g.micro`) or Docker PostgreSQL with S3 backups | \$15 – \$20 | ₹1,275 – ₹1,700 |
| Redis | Self-hosted Docker Redis (with AOF persistence) | \$0 | ₹0 |
| Object Storage & Backups | AWS S3 (Invoices, Logos, Creatives, DB Backups) | \$1 – \$3 | ₹85 – ₹255 |
| Domain & SSL | Custom Domain + Let's Encrypt / ACM | ~\$1 (amortized) | ~₹85 |
| **Total Fixed Infrastructure** | | **\$37 – \$54/mo** | **₹3,145 – ₹4,590/mo** |

## 2. Variable Per-Business Operating Cost (₹299/mo Plan)

| Variable Cost Driver | Controls Implemented | Est. Cost per Active Shop/mo |
| :--- | :--- | :---: |
| AI Business Advisor & OCR | Per-business monthly token/request caps, tenant-isolated Redis caching, deterministic backend math | ₹15 – ₹45 |
| Transactional Email (OTP, Alerts) | Resend / Brevo / SES free or low-tier pricing | ₹1 – ₹5 |
| Razorpay Payment Gateway | ~2% + GST on ₹299 | ~₹7 |
| WhatsApp Cloud API | Meta per-conversation pricing (business-owned WABA; utility/service templates) | ₹0 – ₹25 (if platform-subsidized) / ₹0 (if BYO WABA) |
| **Estimated Variable Cost / Shop** | | **₹23 – ₹82/mo** |

## 3. Break-Even & Margin Analysis

- **Revenue per Paid Shop:** ₹299/month
- **Gross Margin per Paid Shop (after variable costs):** ~₹217 – ₹276/month (~72% – 92%)
- **Infrastructure Break-Even:** **15 to 21 paying shops** cover the entire ₹3,145 – ₹4,590/month fixed AWS infrastructure cost.
- **Advertising Spend:** 100% separate from ₹299 subscription (charged directly to the business owner's Meta/Google Ads account).

> **Note:** Cost estimates are architectural projections based on standard AWS/SaaS pricing tiers; actual bills depend on usage volume, AI model selection (`AI_MODEL`), and region (`ap-south-1` Mumbai recommended).
