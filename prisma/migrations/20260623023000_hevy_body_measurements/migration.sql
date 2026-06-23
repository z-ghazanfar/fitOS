-- Add optional body composition fields for Hevy body measurement sync.
ALTER TABLE "BodyWeightLog"
  ADD COLUMN "leanMassKg" DOUBLE PRECISION,
  ADD COLUMN "fatPercent" DOUBLE PRECISION,
  ADD COLUMN "rawMeasurement" JSONB;
