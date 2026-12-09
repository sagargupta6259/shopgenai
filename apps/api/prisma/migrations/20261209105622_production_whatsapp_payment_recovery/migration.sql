-- AlterEnum
ALTER TYPE "InvoiceStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReplyClass" ADD VALUE 'PARTIAL_PAYMENT';
ALTER TYPE "ReplyClass" ADD VALUE 'PAYMENT_LINK_REQUESTED';
ALTER TYPE "ReplyClass" ADD VALUE 'OPT_OUT';
ALTER TYPE "ReplyClass" ADD VALUE 'GENERAL_QUESTION';

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "encryptedRazorpayKeyId" TEXT,
ADD COLUMN     "encryptedRazorpayKeySecret" TEXT,
ADD COLUMN     "encryptedRazorpayWebhookSec" TEXT,
ADD COLUMN     "merchantPayeeName" TEXT,
ADD COLUMN     "merchantUpiId" TEXT,
ADD COLUMN     "paymentProviderMode" TEXT NOT NULL DEFAULT 'NOT_CONFIGURED';

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "whatsappOptOutAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "paymentLinkId" TEXT,
ADD COLUMN     "paymentLinkStatus" TEXT DEFAULT 'NONE',
ADD COLUMN     "paymentLinkUrl" TEXT;

-- AlterTable
ALTER TABLE "payment_reminders" ADD COLUMN     "businessId" UUID,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "maxRetries" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "needsHumanReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paymentLinkIncluded" TEXT,
ADD COLUMN     "replyConfidence" DECIMAL(4,3),
ADD COLUMN     "retryCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "scheduleRule" TEXT;

-- CreateTable
CREATE TABLE "whatsapp_accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'META_WHATSAPP_CLOUD_API',
    "connectionMode" TEXT NOT NULL DEFAULT 'MANUAL',
    "status" TEXT NOT NULL DEFAULT 'DISCONNECTED',
    "metaAppId" TEXT,
    "wabaId" TEXT,
    "phoneNumberId" TEXT,
    "displayPhoneNumber" TEXT,
    "verifiedName" TEXT,
    "encryptedAccessToken" TEXT,
    "encryptedAppSecret" TEXT,
    "encryptedWebhookVerifyToken" TEXT,
    "defaultTemplateName" TEXT NOT NULL DEFAULT 'payment_reminder_v1',
    "defaultTemplateLang" TEXT NOT NULL DEFAULT 'en_US',
    "lastVerifiedAt" TIMESTAMP(3),
    "lastWebhookAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_businessId_key" ON "whatsapp_accounts"("businessId");

-- CreateIndex
CREATE INDEX "whatsapp_accounts_organizationId_idx" ON "whatsapp_accounts"("organizationId");

-- CreateIndex
CREATE INDEX "whatsapp_accounts_phoneNumberId_idx" ON "whatsapp_accounts"("phoneNumberId");

-- CreateIndex
CREATE INDEX "whatsapp_accounts_wabaId_idx" ON "whatsapp_accounts"("wabaId");

-- AddForeignKey
ALTER TABLE "whatsapp_accounts" ADD CONSTRAINT "whatsapp_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_accounts" ADD CONSTRAINT "whatsapp_accounts_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
