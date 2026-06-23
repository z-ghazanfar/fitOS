import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import {
  modulesFromOnboarding,
  normalizeTrainingSource,
  normalizeUseCases,
  normalizeWearableSource,
} from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  const user = await requireUser();
  const body = await request.json().catch(() => ({}));
  const useCases = normalizeUseCases(body.useCases);
  const wearableSource = normalizeWearableSource(body.wearableSource);
  const trainingSource = normalizeTrainingSource(body.trainingSource);
  const timezone = typeof body.timezone === "string" && body.timezone.trim() ? body.timezone.trim() : user.timezone || "America/New_York";
  const unitSystem = user.unitSystem === "metric" ? "metric" : "imperial";

  const enabledModules = modulesFromOnboarding({
    useCases,
    wearableSource,
    trainingSource,
    completed: false,
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { enabledModules, timezone, unitSystem },
  });

  return NextResponse.json({ ok: true, enabledModules });
}
