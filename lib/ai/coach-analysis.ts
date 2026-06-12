export type CoachVerdict =
  | "on_track"
  | "normal_fluctuation"
  | "under_fueled_risk"
  | "fatigue_limited"
  | "stalling"
  | "goal_adjustment_recommended"
  | "insufficient_data";

export type CoachAnalysisInput = {
  windowDays: number;
  workoutCount: number;
  progressingExercises: number;
  stalledExercises: number;
  regressingExercises: number;
  insufficientExercises: number;
  bodyWeightDeltaLb: number | null;
  bodyWeightPercentDelta: number | null;
  calorieAverage: number | null;
  calorieGoal: number;
  proteinAverage: number | null;
  proteinGoal: number | null;
  lowRecoveryHighLoadDays: number;
  highStrainLowSleepDays: number;
  recoveryDelta: number | null;
  hrvDelta: number | null;
  restingHeartRateDelta: number | null;
};

export function analyzeCoachSignals(input: CoachAnalysisInput) {
  const evidence: string[] = [];
  const cautions: string[] = [];

  if (input.workoutCount < Math.max(4, Math.floor(input.windowDays / 10))) {
    return {
      verdict: "insufficient_data" as CoachVerdict,
      confidence: "low",
      evidence: ["Not enough recent workout exposure to judge a stable trend."],
      cautions: ["Use this report as a prompt for data review, not a coaching decision."],
    };
  }

  const performancePositive = input.progressingExercises > Math.max(input.regressingExercises, input.stalledExercises);
  const performanceNegative = input.regressingExercises > 0 || input.stalledExercises >= Math.max(2, input.progressingExercises);
  const weightDroppingFast = (input.bodyWeightPercentDelta ?? 0) <= -1.5;
  const weightRisingFast = (input.bodyWeightPercentDelta ?? 0) >= 2.0;
  const caloriesLow = input.calorieAverage != null && input.calorieAverage < input.calorieGoal * 0.92;
  const proteinLow = input.proteinGoal != null && input.proteinAverage != null && input.proteinAverage < input.proteinGoal * 0.9;
  const fatigueSignal =
    input.lowRecoveryHighLoadDays >= 3 ||
    input.highStrainLowSleepDays >= 3 ||
    (input.recoveryDelta != null && input.recoveryDelta <= -8) ||
    (input.hrvDelta != null && input.hrvDelta <= -8) ||
    (input.restingHeartRateDelta != null && input.restingHeartRateDelta >= 4);

  if (performancePositive) {
    evidence.push(`${input.progressingExercises} exercise(s) are trending up over the selected window.`);
  }
  if (performanceNegative) {
    evidence.push(`${input.stalledExercises + input.regressingExercises} exercise(s) are stalled or regressing.`);
  }
  if (input.bodyWeightDeltaLb != null) {
    evidence.push(`Bodyweight changed ${input.bodyWeightDeltaLb > 0 ? "+" : ""}${input.bodyWeightDeltaLb.toFixed(1)} lb.`);
  }
  if (caloriesLow) {
    evidence.push("Average calories are meaningfully below the stored calorie goal.");
  }
  if (proteinLow) {
    evidence.push("Average protein is below the stored protein target.");
  }
  if (fatigueSignal) {
    evidence.push("Recovery/sleep/strain signals suggest fatigue may be limiting performance.");
  }

  let verdict: CoachVerdict = "normal_fluctuation";
  if (performanceNegative && (weightDroppingFast || caloriesLow || proteinLow)) {
    verdict = "under_fueled_risk";
  } else if (performanceNegative && fatigueSignal) {
    verdict = "fatigue_limited";
  } else if (performanceNegative) {
    verdict = "stalling";
  } else if (performancePositive && weightRisingFast && !fatigueSignal) {
    verdict = "goal_adjustment_recommended";
    cautions.push("Weight is rising quickly enough that the coach should confirm whether this still matches the physique goal.");
  } else if (performancePositive) {
    verdict = "on_track";
  }

  if (!evidence.length) {
    evidence.push("No strong positive or negative signal was detected in the selected window.");
  }
  if (input.insufficientExercises > input.progressingExercises + input.stalledExercises + input.regressingExercises) {
    cautions.push("Many exercises do not have enough repeated exposures for reliable progression judgment.");
  }

  return {
    verdict,
    confidence: input.workoutCount >= 8 ? "medium" : "low",
    evidence,
    cautions,
  };
}

