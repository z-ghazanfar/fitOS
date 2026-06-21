-- CreateEnum
CREATE TYPE "CoachPrimaryGoal" AS ENUM ('RECOMP_LEAN_MUSCLE', 'LEAN_BULK', 'CUT', 'MAINTAIN', 'CUSTOM');

-- CreateEnum
CREATE TYPE "CoachProfileUpdatedBy" AS ENUM ('user', 'ai_action');

-- CreateTable
CREATE TABLE "CoachProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "primaryGoal" "CoachPrimaryGoal" NOT NULL DEFAULT 'RECOMP_LEAN_MUSCLE',
    "goalDescription" TEXT NOT NULL DEFAULT 'Become visibly more muscular and leaner; scale weight is secondary.',
    "currentPhase" TEXT NOT NULL DEFAULT 'beginner_recomp',
    "priority" TEXT NOT NULL DEFAULT 'Build visible muscle, improve gym performance, keep fat gain controlled, and use weight as a guardrail.',
    "coachNotes" TEXT NOT NULL DEFAULT '',
    "updatedBy" "CoachProfileUpdatedBy" NOT NULL DEFAULT 'user',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoachProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoachProfileRevision" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "coachProfileId" TEXT NOT NULL,
    "previousProfile" JSONB NOT NULL,
    "newProfile" JSONB NOT NULL,
    "changeReason" TEXT NOT NULL,
    "updatedBy" "CoachProfileUpdatedBy" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoachProfileRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CoachProfile_userId_key" ON "CoachProfile"("userId");

-- CreateIndex
CREATE INDEX "CoachProfileRevision_userId_createdAt_idx" ON "CoachProfileRevision"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "CoachProfileRevision_coachProfileId_createdAt_idx" ON "CoachProfileRevision"("coachProfileId", "createdAt");

-- AddForeignKey
ALTER TABLE "CoachProfile" ADD CONSTRAINT "CoachProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoachProfileRevision" ADD CONSTRAINT "CoachProfileRevision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoachProfileRevision" ADD CONSTRAINT "CoachProfileRevision_coachProfileId_fkey" FOREIGN KEY ("coachProfileId") REFERENCES "CoachProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
