#!/usr/bin/env bash
set -euo pipefail

OUT_ZIP="${1:-$HOME/Downloads/ShopGen_AI_Audited_Source.zip}"
rm -f "$OUT_ZIP"

zip -rq "$OUT_ZIP" . \
  -x "*/node_modules/*" "node_modules/*" \
  -x "*/.next/*" ".next/*" \
  -x "*/dist/*" "dist/*" \
  -x "*/.venv/*" ".venv/*" \
  -x "*/__pycache__/*" "*/.pytest_cache/*" ".pytest_cache/*" \
  -x ".git/*" ".git/**" \
  -x ".backups/*" ".backups/**" \
  -x "uploads/*" "uploads/**" "*/uploads/*" \
  -x ".env" ".env.*" "*/.env" "*/.env.*" "apps/api/.env" "apps/web/.env*" "apps/ai-service/.env*" \
  -x "*.pem" "*.key" "*.p12" "*.sql" "*.dump" "*.bak" "*.zip" \
  -x ".DS_Store" "*/.DS_Store"

echo "Exported clean archive: $OUT_ZIP"
ls -lh "$OUT_ZIP"
