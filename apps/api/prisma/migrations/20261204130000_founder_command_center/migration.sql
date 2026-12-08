-- CreateTable
CREATE TABLE "platform_settings" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "valueJson" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "founder_automation_rules" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "scheduleCron" TEXT NOT NULL DEFAULT '*/15 * * * *',
    "configJson" JSONB NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "founder_automation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "founder_automation_runs" (
    "id" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "summary" TEXT,
    "errorMessage" TEXT,
    "metricsJson" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "founder_automation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "founder_approval_requests" (
    "id" UUID NOT NULL,
    "actionType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "targetOrganizationId" UUID,
    "payloadJson" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedBy" TEXT NOT NULL DEFAULT 'AI_SUPER_MANAGER',
    "reviewedById" UUID,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "founder_approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_webhook_events" (
    "id" UUID NOT NULL,
    "eventKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "paymentId" UUID,
    "organizationId" UUID,
    "status" TEXT NOT NULL DEFAULT 'PROCESSED',
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "founder_ai_conversations" (
    "id" UUID NOT NULL,
    "founderId" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "metricsJson" JSONB,
    "answer" TEXT NOT NULL,
    "suggestedAction" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "founder_ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_settings_key_key" ON "platform_settings"("key");

-- CreateIndex
CREATE UNIQUE INDEX "founder_automation_rules_key_key" ON "founder_automation_rules"("key");

-- CreateIndex
CREATE INDEX "founder_automation_runs_ruleId_idx" ON "founder_automation_runs"("ruleId");

-- CreateIndex
CREATE INDEX "founder_automation_runs_startedAt_idx" ON "founder_automation_runs"("startedAt");

-- CreateIndex
CREATE INDEX "founder_approval_requests_status_idx" ON "founder_approval_requests"("status");

-- CreateIndex
CREATE INDEX "founder_approval_requests_createdAt_idx" ON "founder_approval_requests"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "billing_webhook_events_eventKey_key" ON "billing_webhook_events"("eventKey");

-- CreateIndex
CREATE INDEX "billing_webhook_events_eventType_idx" ON "billing_webhook_events"("eventType");

-- CreateIndex
CREATE INDEX "billing_webhook_events_createdAt_idx" ON "billing_webhook_events"("createdAt");

-- CreateIndex
CREATE INDEX "founder_ai_conversations_founderId_idx" ON "founder_ai_conversations"("founderId");

-- CreateIndex
CREATE INDEX "founder_ai_conversations_createdAt_idx" ON "founder_ai_conversations"("createdAt");

-- AddForeignKey
ALTER TABLE "founder_automation_runs" ADD CONSTRAINT "founder_automation_runs_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "founder_automation_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

