import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOAuthActionUser } from "@/lib/auth/oauth";
import { estimateNutritionGoals, normalizeActivityLevel, nutritionGoalsFromUser } from "@/lib/nutrition-goals";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  heightCm: z.number().positive().max(260).nullable().optional(),
  bodyWeightLb: z.number().positive().max(800).nullable().optional(),
  age: z.number().int().min(13).max(100).nullable().optional(),
  activityLevel: z.string().optional(),
  calorieGoal: z.number().int().min(800).max(8000).optional(),
  proteinGoalG: z.number().int().min(20).max(500).optional(),
  carbsGoalG: z.number().int().min(0).max(1200).optional(),
  fatGoalG: z.number().int().min(10).max(400).optional(),
  estimateFromMetrics: z.boolean().optional(),
});

const select = {
  heightCm: true,
  age: true,
  activityLevel: true,
  bodyWeightLb: true,
  calorieGoal: true,
  proteinGoalPerLb: true,
  proteinGoalG: true,
  carbsGoalG: true,
  fatGoalG: true,
};

export async function GET(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["nutrition:read"]);
  if (auth.response) return auth.response;

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: auth.user.id },
    select,
  });

  return NextResponse.json({
    ok: true,
    profile: {
      heightCm: user.heightCm,
      bodyWeightLb: user.bodyWeightLb,
      age: user.age,
      activityLevel: user.activityLevel,
    },
    goals: nutritionGoalsFromUser(user),
  });
}

export async function PUT(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["nutrition:write"]);
  if (auth.response) return auth.response;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const current = await prisma.user.findUniqueOrThrow({
    where: { id: auth.user.id },
    select,
  });
  const activityLevel = parsed.data.activityLevel == null ? current.activityLevel : normalizeActivityLevel(parsed.data.activityLevel);
  const bodyWeightLb = parsed.data.bodyWeightLb === undefined ? current.bodyWeightLb : parsed.data.bodyWeightLb;
  const age = parsed.data.age === undefined ? current.age : parsed.data.age;
  const estimated = estimateNutritionGoals({ weightLb: bodyWeightLb, age, activityLevel });
  const useEstimate = parsed.data.estimateFromMetrics === true;
  const currentProteinGoal = current.proteinGoalG ?? nutritionGoalsFromUser(current).proteinGoalG;
  const proteinGoalG = parsed.data.proteinGoalG ?? (useEstimate ? estimated.proteinGoalG : (currentProteinGoal || estimated.proteinGoalG));

  const user = await prisma.user.update({
    where: { id: auth.user.id },
    data: {
      heightCm: parsed.data.heightCm === undefined ? current.heightCm : parsed.data.heightCm,
      bodyWeightLb,
      age,
      activityLevel,
      calorieGoal: parsed.data.calorieGoal ?? (useEstimate ? estimated.calorieGoal : current.calorieGoal),
      proteinGoalG,
      proteinGoalPerLb: bodyWeightLb && bodyWeightLb > 0 ? Math.min(Math.max(proteinGoalG / bodyWeightLb, 0.25), 2.5) : current.proteinGoalPerLb,
      carbsGoalG: parsed.data.carbsGoalG ?? (useEstimate ? estimated.carbsGoalG : current.carbsGoalG),
      fatGoalG: parsed.data.fatGoalG ?? (useEstimate ? estimated.fatGoalG : current.fatGoalG),
    },
    select,
  });

  return NextResponse.json({
    ok: true,
    profile: {
      heightCm: user.heightCm,
      bodyWeightLb: user.bodyWeightLb,
      age: user.age,
      activityLevel: user.activityLevel,
    },
    goals: nutritionGoalsFromUser(user),
  });
}
