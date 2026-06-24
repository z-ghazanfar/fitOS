ALTER TYPE "IntegrationProvider" ADD VALUE 'OURA';

CREATE TABLE "OuraDailyMetric" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "readinessScore" DOUBLE PRECISION,
  "sleepScore" DOUBLE PRECISION,
  "sleepSeconds" INTEGER,
  "hrvMs" DOUBLE PRECISION,
  "restingHeartRate" INTEGER,
  "activityScore" DOUBLE PRECISION,
  "steps" INTEGER,
  "activeCalories" INTEGER,
  "rawReadiness" JSONB,
  "rawDailySleep" JSONB,
  "rawSleep" JSONB,
  "rawDailyActivity" JSONB,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OuraDailyMetric_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OuraDailyMetric_userId_date_key" ON "OuraDailyMetric"("userId", "date");
CREATE INDEX "OuraDailyMetric_userId_date_idx" ON "OuraDailyMetric"("userId", "date");

ALTER TABLE "OuraDailyMetric"
  ADD CONSTRAINT "OuraDailyMetric_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
