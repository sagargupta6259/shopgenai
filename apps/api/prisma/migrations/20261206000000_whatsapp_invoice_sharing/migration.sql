-- AlterTable: additive fields on sales for customer snapshot, persisted invoice PDF key, and WhatsApp share state
ALTER TABLE "sales"
  ADD COLUMN IF NOT EXISTS "customerName" TEXT,
  ADD COLUMN IF NOT EXISTS "customerPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "invoicePdfKey" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsappStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsappSentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "whatsappMessageId" TEXT;
