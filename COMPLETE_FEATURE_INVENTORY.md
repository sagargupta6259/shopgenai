# ShopGen AI — Complete Feature Inventory

| Module | Classification | Evidence / Notes |
| :--- | :--- | :--- |
| **Landing Page & SEO (`sitemap.ts`, `robots.ts`)** | **VERIFIED** | Next.js production build (`51/51` routes); blocks private/admin routes from indexing. |
| **Auth, Email OTP & Password Reset** | **VERIFIED** | `auth.service.spec.ts` & `email.service.spec.ts` pass; 5-min OTP, cooldown, session revocation. |
| **Bilingual Onboarding (`/dashboard/onboarding`)** | **VERIFIED** | EN/HI UI with live API progress detection and skip options for optional steps. |
| **Multi-Store, Products, Inventory, Purchases, Sales** | **VERIFIED** | Prisma transactional updates, `products.service.spec.ts` pass, CSV/Excel import/export. |
| **Smart Profit Tracker & Financial Math** | **VERIFIED** | Deterministic backend paise calculations (`money.util.spec.ts` pass). |
| **Invoice Generation & OCR** | **VERIFIED** | `invoices.service.spec.ts` pass; safe fallback when AI service is unreachable. |
| **WhatsApp Payment Recovery & BullMQ** | **VERIFIED** | `queue.service.spec.ts`, `payment-recovery-queue.service.spec.ts`, `whatsapp.service.spec.ts`, `whatsapp-multitenant.spec.ts` pass. Live sending **BLOCKED BY EXTERNAL APPROVAL** (Meta WABA). |
| **AI Business Advisor & Daily Summaries** | **VERIFIED** | `ai.service.spec.ts` & `ai-analytics-summary.spec.ts` pass; deterministic fallback active when `AI_API_KEY` is unset. Live LLM **BLOCKED BY EXTERNAL CREDENTIALS**. |
| **AI Advertising Manager (Meta & Google Ads)** | **VERIFIED** | `ads.service.spec.ts` pass; manual export fallback ready. Live publishing **BLOCKED BY EXTERNAL APPROVAL**. |
| **Razorpay ₹299/mo Subscription & 10-Day Trial** | **VERIFIED** | `billing.service.spec.ts` pass; 29900 paise server-side enforcement. Live charges **BLOCKED BY EXTERNAL CREDENTIALS** (Razorpay live KYC). |
| **Customer Support & Beta Feedback** | **VERIFIED** | `SupportModule` + `/dashboard/support` + Founder endpoints built & verified. |
| **Founder Super Admin** | **VERIFIED** | Separate login, 2FA, audit logs, real DB metrics, free lifetime access. |
