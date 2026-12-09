-- Additive migration for Production Email, OTP, Password Recovery & Email Delivery Logs

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP(3);

ALTER TABLE "email_verifications"
  ADD COLUMN IF NOT EXISTS "otpHash" TEXT,
  ADD COLUMN IF NOT EXISTS "otpExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "lastSentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lockedUntil" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "email_verifications_otpHash_idx" ON "email_verifications"("otpHash");

ALTER TABLE "password_resets"
  ADD COLUMN IF NOT EXISTS "otpHash" TEXT,
  ADD COLUMN IF NOT EXISTS "otpExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "lastSentAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "password_resets_otpHash_idx" ON "password_resets"("otpHash");

CREATE TABLE IF NOT EXISTS "email_delivery_logs" (
  "id" UUID NOT NULL,
  "organizationId" UUID,
  "userId" UUID,
  "recipientEmail" TEXT NOT NULL,
  "senderEmail" TEXT,
  "replyTo" TEXT,
  "provider" TEXT NOT NULL,
  "template" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "providerMessageId" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "bounceReason" TEXT,
  "bouncedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "metadataJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "email_delivery_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "email_delivery_logs_organizationId_idx" ON "email_delivery_logs"("organizationId");
CREATE INDEX IF NOT EXISTS "email_delivery_logs_userId_idx" ON "email_delivery_logs"("userId");
CREATE INDEX IF NOT EXISTS "email_delivery_logs_recipientEmail_idx" ON "email_delivery_logs"("recipientEmail");
CREATE INDEX IF NOT EXISTS "email_delivery_logs_status_idx" ON "email_delivery_logs"("status");
CREATE INDEX IF NOT EXISTS "email_delivery_logs_providerMessageId_idx" ON "email_delivery_logs"("providerMessageId");
CREATE INDEX IF NOT EXISTS "email_delivery_logs_createdAt_idx" ON "email_delivery_logs"("createdAt");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shopgen_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE email_delivery_logs TO shopgen_app;
  END IF;
END $$;
