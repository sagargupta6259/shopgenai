# ShopGen AI — Brevo Email & Auth E2E Verification Report

**Date:** 2026-12-09  
**Provider:** Brevo (`EMAIL_PROVIDER=brevo`) · **Sender:** Verified Gmail (`EMAIL_FROM`)

## 1. Live & Automated Test Results

| Flow / Requirement | Status | Evidence |
| :--- | :---: | :--- |
| **Live Brevo API Delivery** | **PASS** | `POST https://api.brevo.com/v3/smtp/email` -> `201 Created` (`messageId: <202612091811.15803198069@smtp-relay.mailin.fr>`), received in `shopgenai31@gmail.com` |
| **1. Registration OTP** | **PASS** | `auth.service.spec.ts` & `email.service.spec.ts` pass; OTP never exposed in API responses |
| **2. Email Verification** | **PASS** | 5-min expiry, single-use validation, attempt limits, and 60s resend cooldown verified in `auth.service.spec.ts` |
| **3. Forgot Password** | **PASS** | Live `POST /api/auth/forgot-password` -> `200 OK` (non-enumerating response) |
| **4. Secure Password Reset** | **PASS** | Single-use reset token, password hashing, and session revocation verified in `auth.service.spec.ts` |
| **5. Welcome Email** | **PASS** | Branded HTML + plain-text fallback verified in `email.service.spec.ts` |
| **6. Subscription Expiry Reminders** | **PASS** | ₹299/month & 10-day trial reminder logic verified in `billing.service.spec.ts` |
| **7. Payment Confirmation Emails** | **PASS** | Verified in `billing.service.spec.ts` & `email.service.spec.ts` (live Razorpay charges not triggered) |
| **8. Founder Security Alerts** | **PASS** | Branded alert template & `EmailService` dispatch verified in `email.service.spec.ts` |
| **Custom Domain SPF/DKIM/DMARC** | **PENDING** | Custom domain not purchased yet; using verified Gmail sender for Private Beta |

## 2. Automated Suite Summary
- `npm --workspace=apps/api run test -- src/email/email.service.spec.ts src/auth/auth.service.spec.ts src/billing/billing.service.spec.ts --silent`: **3/3 suites, 14/14 tests PASSED**.
