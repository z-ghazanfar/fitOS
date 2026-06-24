import { requireUser } from "@/lib/auth/session";
import { getOnboardingSetupStatus, onboardingSelectionsFromModules } from "@/lib/onboarding";
import { OnboardingExperience } from "@/app/components/onboarding/onboarding-experience";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ phase?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const [status] = await Promise.all([getOnboardingSetupStatus(user.id)]);
  const selections = onboardingSelectionsFromModules(user.enabledModules);

  return (
    <OnboardingExperience
      initialSelections={selections}
      initialStatus={status}
      userName={user.displayName || user.email}
      userUnitSystem={user.unitSystem}
      userTimezone={user.timezone}
      initialMetrics={{
        heightCm: user.heightCm,
        bodyWeightLb: user.bodyWeightLb,
        age: user.age,
        activityLevel: user.activityLevel,
      }}
      startInSetup={params.phase === "setup"}
    />
  );
}
