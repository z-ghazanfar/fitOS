import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { getOnboardingSetupStatus, onboardingSelectionsFromModules } from "@/lib/onboarding";

export async function GET() {
  const user = await requireUser();
  const status = await getOnboardingSetupStatus(user.id);
  return NextResponse.json({
    ok: true,
    selections: onboardingSelectionsFromModules(user.enabledModules),
    status,
  });
}
