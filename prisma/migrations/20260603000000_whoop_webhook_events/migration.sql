CREATE TABLE "WhoopWebhookEvent" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "whoopUserId" TEXT,
  "traceId" TEXT,
  "eventType" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "error" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "WhoopWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhoopWebhookEvent_traceId_key" ON "WhoopWebhookEvent"("traceId");
CREATE INDEX "WhoopWebhookEvent_userId_status_receivedAt_idx" ON "WhoopWebhookEvent"("userId", "status", "receivedAt");
CREATE INDEX "WhoopWebhookEvent_eventType_idx" ON "WhoopWebhookEvent"("eventType");

ALTER TABLE "WhoopWebhookEvent"
  ADD CONSTRAINT "WhoopWebhookEvent_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
