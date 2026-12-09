# ShopGen AI — Custom Domain & SSL Setup Guide

**Date:** 2026-12-09 (IST)

---

## 1. DNS Records (Configurable Placeholders)
| Record | Host | Target |
|---|---|---|
| `A` | `example.com` | `<AWS_ELASTIC_IP>` |
| `A` | `app.example.com` | `<AWS_ELASTIC_IP>` |
| `A` | `api.example.com` | `<AWS_ELASTIC_IP>` |

## 2. Reverse Proxy & Automatic SSL (`deploy/nginx/shopgen.conf`)
- Redirects all HTTP (`80`) traffic to HTTPS (`443`) while preserving `/.well-known/acme-challenge/` for Let's Encrypt Certbot.
- Enforces TLS 1.2/1.3, HSTS, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `client_max_body_size 15m`, and disables proxy buffering on `/api/ai/ask/stream` for SSE.
- **Certbot Renewal:** Schedule `certbot renew --quiet && docker compose -f docker-compose.prod.yml exec nginx nginx -s reload` via daily cron.

## 3. Production Webhook & OAuth Callback URLs
- **Razorpay Webhook:** `https://api.example.com/api/webhooks/razorpay`
- **Razorpay Merchant Invoices Webhook:** `https://api.example.com/api/webhooks/razorpay-invoices/:businessId`
- **Meta WhatsApp Webhook:** `https://api.example.com/api/webhooks/whatsapp`
- **Meta / Google Ads OAuth Redirect:** `https://app.example.com/dashboard/advertising`
