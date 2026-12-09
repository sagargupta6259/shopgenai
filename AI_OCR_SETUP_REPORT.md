# ShopGen AI — Python AI Microservice & Real Invoice OCR Setup Report

**Date:** 2026-12-09 (IST)  
**Scope:** Installed lightweight offline OCR/PDF dependencies into `apps/ai-service/.venv`, implemented real image and scanned-PDF invoice OCR with structured extraction and totals validation, integrated Python FastAPI (`:8000`) into `scripts/run-all.mjs`, hardened NestJS OCR calls (`apps/api/src/invoices/invoices.service.ts`), and verified all unit, Python, and E2E suites.

---

## 1. Files Changed

### Created
- `apps/ai-service/ocr_engine.py` — Lazy singleton `RapidOCR` ONNX engine, reading-order Y-row reconstruction, `pypdf` text extraction, and `pypdfium2` scanned-PDF rasterization fallback.
- `apps/ai-service/invoice_parser.py` — Structured parser extracting `customerName`, `invoiceNumber`, `invoiceDate`, `dueDate`, `lineItems`, `subtotal`, `taxAmount`, `totalAmount`/`amount`, per-field confidences, `missingFields`, and totals/line-item cross-validation without fabricating missing values.
- `apps/ai-service/tests/test_ocr.py` — Pytest suite covering `/health`, PNG invoice OCR with line items & GST, scanned image-only PDF OCR (`pypdfium2+rapidocr`), blank/corrupted unreadable images, missing fields (`null` semantics), mismatched totals, and CSV uploads.
- `apps/api/src/invoices/invoices.service.spec.ts` — NestJS unit suite verifying multipart forwarding to `/ocr/extract-invoice`, `15s` timeout handling, sanitized unreachable errors, binary unreadable fallback without value invention, and honest `rawText` fallback.
- `AI_OCR_SETUP_REPORT.md`

### Modified
- `apps/ai-service/requirements.txt`
- `apps/ai-service/main.py` — Wired `ocr_engine` + `invoice_parser` into `POST /ocr/extract-invoice` and expanded `GET /health` with OCR/PDF readiness flags.
- `scripts/run-all.mjs` — Added port `8000` availability check, `.venv/bin/python` check, simultaneous `[AI]` + `[API]` + `[WEB]` startup, `/health` verification on `:8000`, clear startup error reporting, and coordinated shutdown.
- `package.json` — Added `dev:ai` and `test:ai` scripts.
- `apps/api/src/invoices/invoices.service.ts` — Fixed binary PNG/JPG/PDF UTF-8 decoding bug, added `15s` timeout + sanitized fallback reasons, added `unavailable-binary-fallback` when AI service is offline for binary uploads, and aligned deterministic text fallback to never invent missing fields.
- `apps/web/src/app/dashboard/payment-recovery/page.tsx` — Added null-safe input bindings (`?? ''`) and surfaced extracted `validationWarnings` in the owner confirmation card.
- `apps/api/test/shopgen.e2e-spec.ts` — Added Test **25** exercising live `NestJS -> Python AI (:8000)` PNG & scanned-PDF OCR, mismatched totals validation, cross-tenant file `403` isolation, and unreachable AI safe fallback.

---

## 2. Dependencies Added (`apps/ai-service/requirements.txt` & `.venv`)

- `rapidocr-onnxruntime==1.2.3` (offline ONNX PP-OCR engine; brings `onnxruntime`, `opencv-python`, `numpy`, `pyclipper`, `shapely`, `pyyaml`)
- `pypdfium2==5.15.2` (PDF page rasterizer for scanned/image-only PDFs)
- `pytest==9.2.0` (Python automated test runner)

All existing dependencies (`fastapi==0.115.8`, `uvicorn==0.34.0`, `pydantic==2.10.6`, `python-multipart==0.0.20`, `httpx==0.28.1`, `pypdf==5.3.1`, `pillow==11.1.0`) remain intact.

---

## 3. How to Start All Services

From the repository root:

```bash
npm run dev
```

`scripts/run-all.mjs` verifies ports `3000`, `4000`, and `8000`, starts all three services concurrently, and polls `http://127.0.0.1:8000/health`:
- **Python AI Service**: `http://127.0.0.1:8000` (standalone: `npm run dev:ai`)
- **NestJS Backend API**: `http://localhost:4000/api` (standalone: `npm run dev:api`)
- **Next.js Web Frontend**: `http://localhost:3000` (standalone: `npm run dev:web`)

For production start (`npm run start`), `scripts/run-all.mjs start` launches all three cleanly as well.

---

## 4. AI Service Health-Check Result

Verified against live daemon on `http://127.0.0.1:8000/health`:

```json
{
  "status": "ok",
  "llmConfigured": false,
  "mode": "deterministic-fallback",
  "ocrEngine": "rapidocr-onnxruntime",
  "ocrReady": true,
  "pdfReady": true,
  "ocrError": null
}
```

Active ports verified via `lsof`:
- PostgreSQL: `5432`
- Next.js Web: `3000`
- NestJS API: `4000`
- Python AI Service: `8000`

---

## 5. OCR & Integration Test Results

All checks ran cleanly after the final code edits:

| Suite / Command | Result | Coverage |
|---|---|---|
| `npm run test:ai` (`pytest`) | **Passed (`7 / 7` tests)** | `/health`, valid PNG invoice OCR with line items/tax/total, scanned image-only PDF (`pypdfium2+rapidocr`), blank/corrupted unreadable images, missing fields (`null` without invention), mismatched totals warning & confidence drop, CSV upload |
| `npx --workspace=apps/api tsc --noEmit` | **Passed (`0` errors)** | Full API TypeScript build |
| `npx --workspace=apps/web tsc --noEmit` | **Passed (`0` errors)** | Full Web TypeScript build |
| `npm --workspace=apps/api test` | **Passed (`8 / 8` suites, `30 / 30` tests)** | Includes new `src/invoices/invoices.service.spec.ts` covering multipart upload, timeout, unreachable error sanitization, binary fallback, and `rawText` extraction |
| `npm --workspace=apps/api run test:e2e` | **Passed (`1 / 1` suite, `25 / 25` tests)** | Includes new Test **25** testing live NestJS `/api/invoices/upload` + `/api/ai/extract-invoice` → Python `:8000` on PNG + scanned PDF + mismatched totals + tenant `403` isolation + unreachable AI fallback |

---

## 6. Known Limitations

1. **LLM Narrative Synthesis Still Deterministic**: `AI_API_KEY` is optional and currently unset (`llmConfigured: false`); `/ai/explain-advisor` returns grounded database summaries without LLM prose generation, while RapidOCR invoice extraction runs completely offline without any external API key.
2. **Scanned PDF Page Cap**: `MAX_PDF_OCR_PAGES` is capped at `5` pages per upload in `ocr_engine.py` to bound latency and memory; multi-page PDFs beyond 5 pages emit a warning in `validationWarnings`.
3. **Rule-Based Field & Table Parsing**: Extracted OCR lines rely on regex/layout rules in `invoice_parser.py`; unusual handwritten notes or multi-line wrapped item descriptions may fall back to `missingFields` / `lowConfidenceFlag: true` for explicit owner confirmation in the Payment Recovery UI.
4. **Live Unrelated Server Restart**: If an earlier terminal session started only `dev:api` + `dev:web` without `:8000`, running `npm run dev` requires stopping those listeners first (`scripts/run-all.mjs` intentionally fails fast on occupied ports `3000`/`4000`/`8000` with clear diagnostics).

---

## 7. Required Environment Variables (Names Only)

- **NestJS API (`apps/api/.env`)**:
  - `AI_SERVICE_URL` (e.g., `http://localhost:8000`)
  - `DATABASE_URL` (runtime role `shopgen_app`)
  - `JWT_SECRET`, `JWT_REFRESH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CORS_ORIGIN`
  - Optional for live LLM prose: `AI_API_KEY`, `AI_MODEL`
- **Python AI Service (`apps/ai-service` process environment)**:
  - Optional for live LLM prose: `AI_API_KEY`, `AI_MODEL` (none required for offline RapidOCR invoice OCR)
