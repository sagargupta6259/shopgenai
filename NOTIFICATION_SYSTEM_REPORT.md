# Notification & Transactional Alert Architecture Report

**Report Date:** 2026-12-09  
**Scope:** Multi-channel In-App + Email notification pipeline (`Notification` + `EmailService` + BullMQ `email-delivery` queue)

## 1. Covered Transactional & Business Lifecycle Notifications
| Event / Flow | Trigger Point | Delivery Channel(s) |
| --- | --- | --- |
| Registration 6-Digit Email OTP | `AuthService.register`, `AuthService.resendVerificationOtp` | Branded HTML + Text Email (`EMAIL_VERIFICATION_OTP`) |
| Email Verified Welcome & 10-Day Trial | `AuthService.verifyEmail` | In-App `Notification` + Welcome Email (`WELCOME_TRIAL_ACTIVATED`) + Founder notification |
| Forgot Password Recovery OTP / Link | `AuthService.forgotPassword` | Branded HTML + Text Email (`PASSWORD_RESET`) |
| Password Changed Security Confirmation | `AuthService.resetPassword` | Branded HTML + Text Email (`PASSWORD_CHANGED_CONFIRMATION`) + Audit Log |
| Trial Expiry (3d / 1d / 0d), Renewal, ₹299 Subscription Activation & Failed Payment | `BillingService`, `BillingLifecycleService` | In-App `Notification` + Email via `IntegrationDiagnosticsService.sendTransactionalEmailIfReady` -> `EmailService` |
| Daily Business Summary Digest | `AiDailySummaryService` | Dashboard `Notification` + Email (`EmailService`) |
| Invoice Payment Recovery Reminders | `InvoicesService` | WhatsApp Cloud API + Email fallback (`EmailService`) |

## 2. Reliability & Observability Controls
- Dedicated BullMQ `email-delivery` worker with exponential backoff (`3` attempts, `4000ms` delay) when `REDIS_URL` is configured, gracefully falling back to synchronous delivery cleanly.
- Every outbound email creates an auditable `EmailDeliveryLog` row reflecting real status (`SENT`, `DELIVERED`, `BOUNCED`, `FAILED`, `CONFIG_PENDING`, `SUPPRESSED_BOUNCED`).
- Hard-bounced and spam-complained addresses are suppressed automatically to protect sender reputation.
