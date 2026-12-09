# AI Creative & Poster Generator Report

**Report Date:** 2026-12-09  
**Backend Bridge:** `AdsService.generatePosterImage` (`POST /api/ads/creatives/poster`)  
**Python Renderer:** `apps/ai-service/main.py` (`POST /ai/generate-creative-image`)  
**Frontend Studio:** `apps/web/src/app/dashboard/advertising/page.tsx`

## 1. Supported Formats & Exact Dimensions
- `1080x1080` (`1:1`) — Instagram Posts, Facebook Feed Square, Product & Discount Posters
- `1080x1920` (`9:16`) — Instagram Stories, Vertical Festival Banners
- `1200x628` (`1.91:1`) — Facebook & Promotional Link Banners

## 2. Features & Product Authenticity Safeguards
- **Uploaded Product Photo Preservation**: Supports uploading or linking real product photographs (`productImageUrl`) and business logos (`logoUrl`) with strict protocol validation (`https://`, `http://`, `/uploads/`, `data:image/` only — rejecting `javascript:` and `<script`). Uploaded product photos are embedded and explicitly labeled `Uploaded Product Photo` inside the poster.
- **Customization & Dual Export**: Supports brand primary/accent hex color selection (`#RRGGBB` validated), editable headlines/captions/CTAs, festival theme badges, live scaled SVG preview, **Download SVG**, and client-side rasterized **Download PNG** at native canvas resolution.
- **Honest AI Image Provider Reporting**:
  - When `AI_IMAGE_PROVIDER=openai` and `AI_IMAGE_API_KEY` (or OpenAI `AI_API_KEY`) are configured AND `preferAiImage=true`, calls OpenAI Images API and returns `imageSource: "AI_GENERATED"` with `usedAiProvider: true`.
  - When credentials are absent, never simulates AI image generation: falls back deterministically to the customizable vector renderer with `imageSource: "TEMPLATE_RENDERER"`, `usedAiProvider: false`, and `providerStatus: "not_configured"`.

## 3. Verified Tests
- `apps/ai-service/tests/test_ads_generator.py`: Verified all 3 aspect ratios (`1080x1080`, `1080x1920`, `1200x628`), uploaded photo preservation, and honest `TEMPLATE_RENDERER` reporting.
- `apps/api/test/shopgen.e2e-spec.ts` (Test #31): Verified `POST /api/ads/creatives/poster` `1080x1920` rendering via NestJS -> Python AI microservice + `UsageRecord` metering.
