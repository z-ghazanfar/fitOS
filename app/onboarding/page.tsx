import Link from "next/link";
import { IntegrationProvider } from "@prisma/client";
import { saveOnboardingPreferencesAction } from "@/app/actions";
import { AppFrame } from "@/app/components/app-frame";
import { CommandHeader, StatusPill } from "@/app/components/ui-primitives";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

const useCases = [
  {
    value: "nutrition",
    icon: "restaurant",
    title: "Nutrition logging",
    detail: "Daily calories, protein, carbs, and fat through FitOS and the shared GPT.",
  },
  {
    value: "training",
    icon: "fitness_center",
    title: "Training progression",
    detail: "Workout history, exercise trends, volume, estimated strength, and progression checks.",
  },
  {
    value: "recovery",
    icon: "monitor_heart",
    title: "Recovery context",
    detail: "Sleep, readiness, bodyweight, strain, fatigue, and wearable-aware coaching.",
  },
];

const wearableOptions = [
  { value: "none", title: "No wearable", detail: "Keep FitOS focused on nutrition and manual training context." },
  { value: "apple_health", title: "Apple Health / Apple Watch", detail: "Use Health exports and Shortcuts for bodyweight now; richer OAuth sources can plug in later." },
  { value: "whoop", title: "WHOOP", detail: "Connect recovery, strain, sleep, HRV, RHR, and body measurements." },
  { value: "oura", title: "Oura", detail: "Planned OAuth integration for readiness, sleep, and recovery metrics." },
  { value: "garmin", title: "Garmin", detail: "Planned OAuth integration for activity, recovery, and training signals." },
];

function checked(value: string, modules: string[]) {
  return modules.includes(value);
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const integrations = await prisma.integrationToken.findMany({ where: { userId: user.id } });
  const connected = new Set(integrations.map((integration) => integration.provider));
  const modules = new Set(user.enabledModules);
  const selectedWearable = modules.has("whoop") || connected.has(IntegrationProvider.WHOOP)
    ? "whoop"
    : modules.has("oura")
      ? "oura"
      : modules.has("garmin")
        ? "garmin"
        : modules.has("apple_health") || modules.has("apple_watch")
          ? "apple_health"
          : "none";
  const selectedTrainingSource = modules.has("hevy") || connected.has(IntegrationProvider.HEVY) ? "hevy" : modules.has("manual_training") ? "manual" : "none";

  return (
    <AppFrame active="settings">
      <CommandHeader eyebrow="FitOS setup" title="Personalize your workspace">
        <StatusPill>{modules.has("onboarding_complete") ? "Editable" : "Required"}</StatusPill>
      </CommandHeader>

      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}

      <form className="onboarding-shell" action={saveOnboardingPreferencesAction}>
        <input name="returnTo" type="hidden" value="/" />
        <section className="onboarding-intro">
          <div>
            <p className="eyebrow">Step 1</p>
            <h2>Choose what FitOS should show you</h2>
            <p>
              These choices control the dashboard, settings, integrations, and GPT setup surfaces. You can change them later from Settings.
            </p>
          </div>
          <Link className="button secondary" href="/login">
            Switch account
          </Link>
        </section>

        <section className="setup-section">
          <div className="setup-section-head">
            <p className="eyebrow">Use case</p>
            <h3>What do you want FitOS for?</h3>
          </div>
          <div className="choice-grid">
            {useCases.map((item) => (
              <label className="choice-tile" key={item.value}>
                <input name="modules" type="checkbox" value={item.value} defaultChecked={checked(item.value, user.enabledModules)} />
                <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
                <strong>{item.title}</strong>
                <small>{item.detail}</small>
              </label>
            ))}
            <input name="modules" type="hidden" value="coach" />
          </div>
        </section>

        <section className="setup-section">
          <div className="setup-section-head">
            <p className="eyebrow">Training source</p>
            <h3>Will you connect workout data?</h3>
          </div>
          <div className="choice-grid training">
            <label className="choice-tile">
              <input name="trainingSource" type="radio" value="none" defaultChecked={selectedTrainingSource === "none"} />
              <span className="material-symbols-outlined" aria-hidden="true">edit_note</span>
              <strong>No workout app yet</strong>
              <small>Keep the coach available for nutrition and general training discussion without Hevy-specific dashboards.</small>
            </label>
            <label className="choice-tile">
              <input name="trainingSource" type="radio" value="manual" defaultChecked={selectedTrainingSource === "manual"} />
              <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
              <strong>Manual or CSV workouts</strong>
              <small>Use FitOS without Hevy Pro. This is the fallback path for manual workout import and future in-app logging.</small>
            </label>
            <label className="choice-tile">
              <input name="trainingSource" type="radio" value="hevy" defaultChecked={selectedTrainingSource === "hevy"} />
              <span className="material-symbols-outlined" aria-hidden="true">fitness_center</span>
              <strong>Hevy Pro API sync</strong>
              <small>Best path for automatic workout sync. Hevy API keys generally require Hevy Pro.</small>
            </label>
          </div>
        </section>

        <section className="setup-section">
          <div className="setup-section-head">
            <p className="eyebrow">Wearable source</p>
            <h3>Which recovery or health source should FitOS expect?</h3>
          </div>
          <div className="choice-grid wearable">
            {wearableOptions.map((item) => (
              <label className="choice-tile" key={item.value}>
                <input name="wearableSource" type="radio" value={item.value} defaultChecked={selectedWearable === item.value} />
                <span className="material-symbols-outlined" aria-hidden="true">
                  {item.value === "none" ? "do_not_disturb_on" : item.value === "apple_health" ? "watch" : "monitor_heart"}
                </span>
                <strong>{item.title}</strong>
                <small>{item.detail}</small>
              </label>
            ))}
          </div>
        </section>

        <section className="setup-section compact">
          <div className="setup-section-head">
            <p className="eyebrow">Preferences</p>
            <h3>Units and timezone</h3>
          </div>
          <div className="two-col">
            <label>
              Unit system
              <select name="unitSystem" defaultValue={user.unitSystem}>
                <option value="imperial">Imperial</option>
                <option value="metric">Metric</option>
              </select>
            </label>
            <label>
              Timezone
              <input name="timezone" defaultValue={user.timezone || "America/New_York"} />
            </label>
          </div>
        </section>

        <section className="onboarding-actions">
          <div>
            <p className="eyebrow">Step 2</p>
            <h3>Save setup and continue</h3>
            <p className="muted">FitOS will only show the integration and dashboard surfaces that match these choices.</p>
          </div>
          <button type="submit">Save Setup</button>
        </section>
      </form>
    </AppFrame>
  );
}
