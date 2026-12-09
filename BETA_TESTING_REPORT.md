# ShopGen AI — Beta Testing Report

**Date:** 2026-12-09 (IST)

- **Private Beta Feedback:** Authenticated beta merchants can submit categorized feedback (`USABILITY`, `BUG`, `FEATURE_REQUEST`, `AI_QUALITY`, `MOBILE`) with severity (`LOW`, `MEDIUM`, `HIGH`) via `POST /api/support/feedback` on `/dashboard/support`.
- **Founder Triage:** `GET /api/support/founder/feedback` (`FounderGuard` protected) lists all private beta feedback for Founder prioritization without publishing it publicly.
