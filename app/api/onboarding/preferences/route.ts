import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import {
  modulesFromOnboarding,
  normalizeTrainingSource,
  normalizeUseCases,
  normalizeWearableSource,
} from "@/lib/onboarding";
import { estimateNutritionGoals, normalizeActivityLevel } from "@/lib/nutrition-goals";
import { prisma } from "@/lib/prisma";

function optionalNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  const body = await request.json().catch(() => ({}));
  const useCases = normalizeUseCases(body.useCases);
  const wearableSource = normalizeWearableSource(body.wearableSource);
  const trainingSource = normalizeTrainingSource(body.trainingSource);
  const timezone = typeof body.timezone === "string" && body.timezone.trim() ? body.timezone.trim() : user.timezone || "America/New_York";
  const unitSystem = user.unitSystem === "metric" ? "metric" : "imperial";
  const metrics = body.metrics && typeof body.metrics === "object" ? body.metrics : {};
  const height = optionalNumber(metrics.height);
  const weight = optionalNumber(metrics.weight);
  const ageRaw = optionalNumber(metrics.age);
  const age = ageRaw == null ? null : Math.min(Math.max(Math.round(ageRaw), 13), 100);
  const activityLevel = normalizeActivityLevel(metrics.activityLevel);
  const bodyWeightLb = weight == null ? user.bodyWeightLb : unitSystem === "metric" ? weight * 2.2046226218 : weight;
  const heightCm = height == null ? user.heightCm : unitSystem === "metric" ? height : height * 2.54;
  const goals = estimateNutritionGoals({ weightLb: bodyWeightLb, age, activityLevel });

  const enabledModules = modulesFromOnboarding({
    useCases,
    wearableSource,
    trainingSource,
    completed: false,
  });

  await prisma.user.update({
    where: { id: user.id },
    data: {
      enabledModules,
      timezone,
      unitSystem,
      heightCm,
      bodyWeightLb,
      age,
      activityLevel,
      calorieGoal: goals.calorieGoal,
      proteinGoalG: goals.proteinGoalG,
      proteinGoalPerLb: bodyWeightLb && bodyWeightLb > 0 ? Math.min(Math.max(goals.proteinGoalG / bodyWeightLb, 0.25), 2.5) : user.proteinGoalPerLb,
      carbsGoalG: goals.carbsGoalG,
      fatGoalG: goals.fatGoalG,
    },
  });

  return NextResponse.json({ ok: true, enabledModules });
}
