# ShopGen AI — Customer Support System Report

**Date:** 2026-12-09 (IST)  
**Backend:** `apps/api/src/support/support.module.ts` (`SupportModule`)  
**Frontend:** `apps/web/src/app/dashboard/support/page.tsx` (`/dashboard/support`)

- **Tenant-Isolated Tickets:** `POST /api/support/tickets` & `GET /api/support/tickets` scoped strictly by `organizationId`; statuses supported: `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`.
- **Founder Management:** `GET /api/support/founder/tickets` and `PATCH /api/support/founder/tickets/:ticketId` guarded by `FounderGuard`, with Founder notifications and `AuditLog` entries.
