import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { getOnboardingSetupStatus, modulesFromOnboarding, onboardingSelectionsFromModules } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";

export async function POST() {
  const user = await requireUser();
  const selections = onboardingSelectionsFromModules(user.enabledModules);
  const status = await getOnboardingSetupStatus(user.id);
  const blockers: string[] = [];

  if (selections.wearableSource === "whoop" && !status.whoopConnected) {
    blockers.push("Connect WHOOP before continuing.");
  }
  if (selections.wearableSource === "oura" && !status.ouraConnected) {
    blockers.push("Connect Oura before continuing.");
  }
  if (selections.trainingSource === "hevy" && !status.hevyConnected) {
    blockers.push("Save your Hevy API key before continuing.");
  }
  if (selections.useCases.includes("coach") && !status.gptConnected) {
    blockers.push("Activate FitOS Coach in ChatGPT before continuing.");
  }

  if (blockers.length) {
    return NextResponse.json({ ok: false, blockers, status }, { status: 409 });
  }

  const enabledModules = modulesFromOnboarding({
    useCases: selections.useCases,
    wearableSource: selections.wearableSource,
    trainingSource: selections.trainingSource,
    completed: true,
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { enabledModules },
  });

  return NextResponse.json({ ok: true });
}
