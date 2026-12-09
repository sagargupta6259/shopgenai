# ShopGen AI — Production AI Payment Recovery Report

**Date:** 2026-12-09
**Module Scope:** Invoice & OCR Pipeline, Configurable BullMQ Reminder Engine, 9-Category Bilingual AI Reply Understanding, Separated Business Merchant Payment Links & Reconciliation, PDF Receipts, and Recovery Dashboard.

---

## 1. Summary of Implementation
Extended the existing Payment Recovery, Invoice OCR, BullMQ queue worker, and Python AI microservice into a cohesive end-to-end collections workflow with strict tenant isolation, RBAC enforcement, customer consent compliance, and strict financial separation between merchant customer invoice payments and ShopGen AI SaaS billing.

---

## 2. Features Delivered

### A. Invoice Workflow, OCR & PDFs (`apps/ai-service/` & `apps/api/src/invoices/`)
- **Customer Phone Extraction (`apps/ai-service/invoice_parser.py` & `invoices.service.ts`)**: Extracts Indian `+91XXXXXXXXXX` phone numbers via OCR/text without fabricating missing digits (`null` when missing or partial).
- **Review-Before-Save Flow**: Uploaded PDF/PNG/JPG/TXT/CSV invoices are parsed into editable staged values (`customerName`, `customerPhone`, `invoiceNumber`, `amount`, `dueDate`, `ocrConfidence`, validation warnings) before database persistence.
- **Lifecycle Statuses**: Tracks `UNPAID`, `PARTIAL`, `PAID`, `OVERDUE`, `DISPUTED`, and newly added `CANCELLED` (via `PATCH /api/invoices/:id/cancel` with `cancelledAt`).
- **Invoice PDF & Payment Receipt PDF (`invoices.controller.ts` & `invoices.service.ts`)**:
  - `GET /api/invoices/:id/pdf` generates downloadable `application/pdf` invoice statements.
  - `GET /api/invoices/:id/payments/:paymentId/receipt.pdf` generates itemized `application/pdf` payment receipts.
  - `POST /api/invoices/:id/share-whatsapp` shares the generated invoice PDF directly via the business's connected WhatsApp Cloud API (or provides a `wa.me` direct-share link when credentials are pending).

### B. Configurable Automatic Payment Recovery Engine (`payment-recovery-queue.service.ts`)
- **Configurable Schedule Presets (`AutomationRule.conditionJson`)**: Supports toggles for `before3Days` (3 days before due), `onDueDate`, `after3Days`, `after7Days`, and `customFollowUpDays` plus custom follow-up date/time scheduling (`POST /api/invoices/:id/schedule-reminder`).
- **Sending Hours & Frequency Caps**: Enforces `Asia/Kolkata` configurable sending hours (`startHour`–`endHour`) and `maxReminders` per-invoice limits.
- **Contextual Messages**: Automatically injects business name, customer name, invoice number, outstanding balance, due date, and payment link URL (when configured).
- **Safe Termination & Lifecycle Controls**:
  - Automatically cancels queued Redis/BullMQ jobs and active drafts (`PAID_CANCELLED`, `OPTED_OUT_CANCELLED`, `PAUSED_CANCELLED`, `INVOICE_CANCELLED`) when an invoice is paid, disputed, opted out, paused, or cancelled.
  - Supports manual send/approval (`POST /api/invoices/reminders/:id/approve`), cancellation (`POST /api/invoices/reminders/:id/cancel`), reply human review (`POST /api/invoices/reminders/:id/review`), and organization-wide automation pause/resume (`PATCH /api/invoices/automation/policy`).
  - Tracks retry counts (`retryCount`, `maxRetries`) and failed delivery messages rather than masking errors as success.

### C. 9-Category Bilingual AI Reply Classifier (`apps/ai-service/main.py` & `whatsapp.service.ts`)
- Supports **English, Hindi, and Hinglish** customer replies across all 9 required categories:
  1. `promise_to_pay` -> `ReplyClass.PROMISE_TO_PAY` (resolves relative dates such as `"kal"`, `"parso"`, `"tomorrow"`, weekdays in `Asia/Kolkata`, sets `promiseDate`, and stages a follow-up draft reminder)
  2. `claims_paid` -> `ReplyClass.CLAIMS_PAID` (**never** auto-marks the invoice as paid; notifies/flags for owner verification)
  3. `need_more_time` -> `ReplyClass.NEED_TIME`
  4. `partial_payment` -> `ReplyClass.PARTIAL_PAYMENT`
  5. `payment_dispute` -> `ReplyClass.DISPUTE` (**auto-pauses** automated reminders and flags dispute)
  6. `payment_link_requested` -> `ReplyClass.PAYMENT_LINK_REQUESTED`
  7. `opt_out` -> `ReplyClass.OPT_OUT` (**immediately** disables `whatsappOptIn`, stamps `whatsappOptOutAt`, and cancels queued BullMQ reminders)
  8. `general_question` -> `ReplyClass.GENERAL_QUESTION`
  9. `unknown` -> `ReplyClass.OTHER`
- Returns `confidence`, `needsHumanReview`, extracted `promiseDate`, sanitized structured JSON when live LLM is enabled, and prompt-injection filtering (`untrusted_customer_message` sanitization).

### D. Business-Scoped Customer Payment Links & Webhook Reconciliation (`invoices.service.ts` & `invoice-webhook.controller.ts`)
- **Strict Separation from ShopGen AI SaaS Billing**:
  - `GET /api/invoices/merchant-payment-config` & `PATCH /api/invoices/merchant-payment-config/:businessId` let each business configure its own `merchantUpiId`, `merchantPayeeName`, or encrypted `razorpayKeyId`/`razorpayKeySecret`/`razorpayWebhookSecret` (`paymentProviderMode`: `UPI_VPA` | `RAZORPAY_MERCHANT` | `NOT_CONFIGURED`).
  - Customer invoice payments are never routed to the Founder SaaS account.
- **Payment Link Generation (`POST /api/invoices/:id/payment-link`)**: Generates either a Razorpay Merchant Payment Link (`BUSINESS_RAZORPAY_LINK`) or Merchant UPI Intent URL (`BUSINESS_UPI_INTENT`) using the exact remaining balance and marks `separatedFromSaasBilling: true`.
- **Verified Webhook Reconciliation (`POST /api/webhooks/razorpay-invoices/:businessId`)**:
  - Verifies HMAC-SHA256 `x-razorpay-signature` using that business's encrypted `razorpayWebhookSecret`.
  - Validates tenant/business/invoice notes, enforces idempotency (`BillingWebhookEvent` + `providerPaymentId` unique key), locks row (`FOR UPDATE`), records partial or full payment, updates customer `outstandingBalance` and invoice status (`PARTIAL` / `PAID`), and cancels future reminders automatically on full settlement.

### E. Payment Recovery Dashboard (`apps/web/src/app/dashboard/payment-recovery/page.tsx`)
- Replaced legacy partial dashboard with real DB-backed metrics & workflows across 5 tabs (`Invoices`, `Automation`, `WhatsApp`, `Payments`, `AI Replies`):
  - KPIs: Total Outstanding, Total Overdue, Recovered Amount, Recovery Rate, Pending Invoices, Reminders Sent, Delivered Messages, Failed Messages, Customer Replies, Upcoming Promises, Disputed Invoices.
  - Filters: Business, Store, Customer, Invoice Status, and Due Date From/To.
  - Interactive manual creation, OCR upload/review/save, payment recording, PDF download, WhatsApp PDF sharing, payment link generation, reminder scheduling/approval/cancel, AI reply review, and tenant WhatsApp / Merchant Payment setup panels.

---

## 3. Known Limitations & Remaining Blockers
- Live Meta WhatsApp Cloud API delivery and business-merchant Razorpay Payment Link API creation require real merchant/Meta credentials configured in per-business encrypted settings or `.env`.
- Interactive desktop & mobile (`375px`) Chrome DevTools UI clicking was not completed during this run because Chrome remote debugging (`DevToolsActivePort`) was unavailable; TypeScript, Next.js production build (`42/42` routes), SSR HTTP `200`, responsive grid styling audit, and full API/AI tests verified correctness cleanly.
- Unrelated billing module (`BillingService`) still retains `29900` (₹299) vs the blueprint ₹600 (`60000`) plan constant (left untouched per scope constraint on unrelated working modules; documented in `PROJECT_STATUS.md`).
