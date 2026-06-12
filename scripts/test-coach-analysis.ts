import assert from "node:assert/strict";
import { analyzeCoachSignals, type CoachAnalysisInput } from "../lib/ai/coach-analysis";

const base: CoachAnalysisInput = {
  windowDays: 35,
  workoutCount: 12,
  progressingExercises: 5,
  stalledExercises: 1,
  regressingExercises: 0,
  insufficientExercises: 1,
  bodyWeightDeltaLb: -0.5,
  bodyWeightPercentDelta: -0.25,
  calorieAverage: 2950,
  calorieGoal: 3000,
  proteinAverage: 175,
  proteinGoal: 165,
  lowRecoveryHighLoadDays: 0,
  highStrainLowSleepDays: 0,
  recoveryDelta: 2,
  hrvDelta: 1,
  restingHeartRateDelta: -1,
};

function verdict(input: Partial<CoachAnalysisInput>) {
  return analyzeCoachSignals({ ...base, ...input }).verdict;
}

assert.equal(verdict({}), "on_track", "positive beginner recomp should be on track");

assert.equal(
  verdict({
    progressingExercises: 4,
    stalledExercises: 2,
    regressingExercises: 0,
  }),
  "on_track",
  "one rough area inside a positive multi-week trend should stay on track",
);

assert.equal(
  verdict({
    progressingExercises: 0,
    stalledExercises: 3,
    regressingExercises: 2,
    bodyWeightDeltaLb: -4.5,
    bodyWeightPercentDelta: -2.3,
    calorieAverage: 2450,
    proteinAverage: 130,
  }),
  "under_fueled_risk",
  "falling performance plus low intake and fast weight loss should flag under-fueling",
);

assert.equal(
  verdict({
    progressingExercises: 0,
    stalledExercises: 3,
    regressingExercises: 1,
    calorieAverage: 3050,
    proteinAverage: 180,
    lowRecoveryHighLoadDays: 4,
    highStrainLowSleepDays: 3,
    recoveryDelta: -12,
  }),
  "fatigue_limited",
  "falling performance with adequate food but poor recovery should flag fatigue",
);

assert.equal(
  verdict({
    progressingExercises: 4,
    stalledExercises: 0,
    regressingExercises: 0,
    bodyWeightDeltaLb: 5,
    bodyWeightPercentDelta: 2.6,
  }),
  "goal_adjustment_recommended",
  "fast weight gain even with progress should prompt goal confirmation",
);

assert.equal(
  verdict({
    workoutCount: 2,
  }),
  "insufficient_data",
  "low workout exposure should be insufficient data",
);

console.log("coach analysis tests passed");
