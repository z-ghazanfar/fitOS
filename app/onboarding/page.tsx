import { requireUser } from "@/lib/auth/session";
import { getOnboardingSetupStatus, onboardingSelectionsFromModules } from "@/lib/onboarding";
import { OnboardingExperience } from "@/app/components/onboarding/onboarding-experience";

export default async function OnboardingPage() {
  const user = await requireUser();
  const [status] = await Promise.all([getOnboardingSetupStatus(user.id)]);
  const selections = onboardingSelectionsFromModules(user.enabledModules);

  return (
    <OnboardingExperience
      initialSelections={selections}
      initialStatus={status}
      userName={user.displayName || user.email}
      userUnitSystem={user.unitSystem}
      userTimezone={user.timezone}
    />
  );
}
