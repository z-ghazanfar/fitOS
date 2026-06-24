export type ActivityLevel = "sedentary" | "light" | "moderate" | "active" | "athlete";

export const activityOptions: Array<{ value: ActivityLevel; label: string; description: string }> = [
  { value: "sedentary", label: "Mostly seated", description: "Desk day, low step count, little formal training." },
  { value: "light", label: "Lightly active", description: "Some walking or 1-2 training days per week." },
  { value: "moderate", label: "Moderately active", description: "Regular lifting or cardio 3-4 days per week." },
  { value: "active", label: "Very active", description: "Hard training most days or a high-step job." },
  { value: "athlete", label: "Athlete workload", description: "Demanding training volume and frequent recovery needs." },
];

const activityCaloriesPerLb: Record<ActivityLevel, number> = {
  sedentary: 12,
  light: 14,
  moderate: 15,
  active: 16.5,
  athlete: 18,
};

export function normalizeActivityLevel(value: unknown): ActivityLevel {
  return activityOptions.some((option) => option.value === value) ? (value as ActivityLevel) : "moderate";
}

function positiveNumber(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function optionalInt(value: unknown, min: number, max: number) {
  const parsed = positiveNumber(value);
  if (parsed == null) return null;
  return Math.min(Math.max(Math.round(parsed), min), max);
}

export function estimateNutritionGoals(input: {
  weightLb?: number | null;
  age?: number | null;
  activityLevel?: ActivityLevel | string | null;
}) {
  const weightLb = positiveNumber(input.weightLb) ?? 180;
  const age = optionalInt(input.age, 13, 100);
  const activityLevel = normalizeActivityLevel(input.activityLevel);
  const ageAdjustment = age == null ? 1 : age >= 55 ? 0.94 : age >= 40 ? 0.97 : 1;
  const calorieGoal = Math.round((weightLb * activityCaloriesPerLb[activityLevel] * ageAdjustment) / 25) * 25;
  const proteinGoalG = Math.max(90, Math.round(weightLb * 0.85));
  const fatGoalG = Math.max(45, Math.round((calorieGoal * 0.25) / 9));
  const carbsGoalG = Math.max(75, Math.round((calorieGoal - proteinGoalG * 4 - fatGoalG * 9) / 4));

  return {
    calorieGoal,
    proteinGoalG,
    carbsGoalG,
    fatGoalG,
  };
}

export function explicitProteinGoal(user: {
  proteinGoalG?: number | null;
  proteinGoalPerLb: number;
  bodyWeightLb?: number | null;
}) {
  if (user.proteinGoalG && user.proteinGoalG > 0) return user.proteinGoalG;
  if (user.bodyWeightLb && user.bodyWeightLb > 0) return Math.round(user.bodyWeightLb * user.proteinGoalPerLb);
  return 0;
}

export function nutritionGoalsFromUser(user: {
  calorieGoal: number;
  proteinGoalG?: number | null;
  proteinGoalPerLb: number;
  carbsGoalG: number;
  fatGoalG: number;
  bodyWeightLb?: number | null;
}) {
  return {
    calorieGoal: user.calorieGoal,
    proteinGoalG: explicitProteinGoal(user),
    carbsGoalG: user.carbsGoalG,
    fatGoalG: user.fatGoalG,
  };
}

export function numberFromForm(formData: FormData, key: string) {
  const raw = String(formData.get(key) ?? "").trim();
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}
