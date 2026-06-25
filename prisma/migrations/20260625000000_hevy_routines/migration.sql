-- CreateTable
CREATE TABLE "HevyRoutine" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "folderId" TEXT,
    "folderTitle" TEXT,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "updatedAtExternal" TIMESTAMP(3),
    "raw" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HevyRoutine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HevyRoutineExercise" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "routineId" TEXT NOT NULL,
    "exerciseIndex" INTEGER NOT NULL,
    "exerciseTemplateId" TEXT,
    "exerciseTitle" TEXT NOT NULL,
    "movementKey" TEXT NOT NULL,
    "supersetId" INTEGER,
    "notes" TEXT,
    "setCount" INTEGER NOT NULL DEFAULT 0,
    "repLow" INTEGER,
    "repHigh" INTEGER,
    "rpe" DOUBLE PRECISION,
    "sets" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HevyRoutineExercise_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ExerciseRecommendation" ADD COLUMN "movementKey" TEXT,
ADD COLUMN "routineExternalId" TEXT,
ADD COLUMN "slotIndex" INTEGER,
ADD COLUMN "setPlan" JSONB;

-- CreateIndex
CREATE INDEX "HevyRoutine_userId_orderIndex_idx" ON "HevyRoutine"("userId", "orderIndex");

-- CreateIndex
CREATE UNIQUE INDEX "HevyRoutine_userId_externalId_key" ON "HevyRoutine"("userId", "externalId");

-- CreateIndex
CREATE INDEX "HevyRoutineExercise_userId_movementKey_idx" ON "HevyRoutineExercise"("userId", "movementKey");

-- CreateIndex
CREATE UNIQUE INDEX "HevyRoutineExercise_routineId_exerciseIndex_key" ON "HevyRoutineExercise"("routineId", "exerciseIndex");

-- AddForeignKey
ALTER TABLE "HevyRoutine" ADD CONSTRAINT "HevyRoutine_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HevyRoutineExercise" ADD CONSTRAINT "HevyRoutineExercise_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HevyRoutineExercise" ADD CONSTRAINT "HevyRoutineExercise_routineId_fkey" FOREIGN KEY ("routineId") REFERENCES "HevyRoutine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
