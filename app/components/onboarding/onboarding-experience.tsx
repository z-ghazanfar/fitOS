"use client";

import { useEffect, useMemo, useState } from "react";
import type { OnboardingTrainingSource, OnboardingUseCase, OnboardingWearableSource } from "@/lib/onboarding";
import { activityOptions, estimateNutritionGoals, normalizeActivityLevel } from "@/lib/nutrition-goals";

type SetupStatus = {
  sharedGptUrl: string;
  sharedGptClientId: string;
  whoopConnected: boolean;
  ouraConnected: boolean;
  hevyConnected: boolean;
  gptConnected: boolean;
};

type Selections = {
  useCases: OnboardingUseCase[];
  wearableSource: OnboardingWearableSource;
  trainingSource: OnboardingTrainingSource;
};

type UserMetrics = {
  heightCm: number | null;
  bodyWeightLb: number | null;
  age: number | null;
  activityLevel: string | null;
};

type Phase = "questions" | "loading" | "setup";

type CapabilityOption = {
  value: OnboardingUseCase;
  title: string;
  status: string;
  detail: string;
  activeDetail: string;
  disabledDetail: string;
};

const useCaseOptions: CapabilityOption[] = [
  {
    value: "nutrition",
    title: "Nutrition logging",
    status: "Included",
    detail: "Estimate meals in ChatGPT and save daily totals to FitOS.",
    activeDetail: "You can log food, confirm the estimate, and keep daily calories and macros in FitOS.",
    disabledDetail: "",
  },
  {
    value: "coach",
    title: "AI coach",
    status: "Included",
    detail: "Ask questions with your FitOS data attached.",
    activeDetail: "You can use the shared FitOS Coach GPT after signing in with your FitOS account.",
    disabledDetail: "",
  },
  {
    value: "training",
    title: "Training progression",
    status: "Requires workouts",
    detail: "Get next-session targets from your workout history.",
    activeDetail: "Track workout history, movement exposure, and next-session progression targets.",
    disabledDetail: "Add Hevy Pro sync or manual workout entry to unlock progression targets.",
  },
  {
    value: "recovery",
    title: "Recovery insights",
    status: "Requires wearable",
    detail: "Use wearable data to understand recovery and readiness.",
    activeDetail: "Blend wearable recovery context with nutrition and gym performance.",
    disabledDetail: "Connect a supported wearable to unlock recovery insights.",
  },
];

const wearableOptions: Array<{
  value: OnboardingWearableSource;
  title: string;
  detail: string;
  status: string;
  logo?: string;
  disabled?: boolean;
}> = [
  { value: "none", title: "No wearable", detail: "Skip recovery tracking for now.", status: "Ready" },
  { value: "whoop", title: "WHOOP", detail: "Connect recovery, strain, sleep, HRV, and RHR.", status: "Available", logo: "/logos/whoop.svg" },
  { value: "oura", title: "Oura", detail: "Connect readiness, sleep, HRV, RHR, and activity.", status: "Available", logo: "/logos/oura.svg" },
  { value: "garmin", title: "Garmin", detail: "Coming soon.", status: "Coming soon", logo: "/logos/garmin.svg", disabled: true },
];

const trainingOptions: Array<{
  value: OnboardingTrainingSource;
  title: string;
  detail: string;
  status: string;
  logo?: string;
}> = [
  { value: "hevy", title: "Hevy Pro API", detail: "Automatic workout sync with a Hevy Pro key.", status: "Automatic", logo: "/logos/hevy.svg" },
  { value: "manual", title: "Manually entering your data", detail: "Still use progression without Hevy Pro.", status: "Manual" },
  { value: "none", title: "No workout data", detail: "Use FitOS for nutrition and coaching only.", status: "Skip" },
];

function useBrowserTimezone(fallback: string) {
  const [timezone, setTimezone] = useState(fallback || "America/New_York");

  useEffect(() => {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved) setTimezone(resolved);
  }, []);

  return timezone;
}

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function isDone(value: boolean) {
  return value ? "complete" : "pending";
}

function supportedInitialWearable(value: OnboardingWearableSource): OnboardingWearableSource {
  return value === "whoop" || value === "oura" ? value : "none";
}

function capabilityBlocker(value: OnboardingUseCase, wearableSource: OnboardingWearableSource, trainingSource: OnboardingTrainingSource) {
  if (value === "recovery" && wearableSource !== "whoop" && wearableSource !== "oura") {
    return "Recovery insights need a connected wearable. WHOOP and Oura work now; Garmin is coming soon.";
  }
  if (value === "training" && trainingSource === "none") {
    return "Training progression needs workout data from Hevy Pro or manual entry.";
  }
  return "";
}

function clampUseCases(
  values: OnboardingUseCase[],
  wearableSource: OnboardingWearableSource,
  trainingSource: OnboardingTrainingSource,
) {
  const next = values.filter((value) => !capabilityBlocker(value, wearableSource, trainingSource));
  if (!next.includes("nutrition")) next.unshift("nutrition");
  if (!next.includes("coach")) next.splice(Math.min(1, next.length), 0, "coach");
  return Array.from(new Set(next));
}

function stepCopy(step: number) {
  if (step === 0) {
    return {
      eyebrow: "Step 1 of 5",
      title: "What wearable do you use?",
      body: "Choose the health source you actually use. Recovery features only appear when a supported wearable is connected.",
    };
  }
  if (step === 1) {
    return {
      eyebrow: "Step 2 of 5",
      title: "How will FitOS get your workouts?",
      body: "Use Hevy Pro for automatic sync, enter workouts yourself, or skip training data for now.",
    };
  }
  if (step === 2) {
    return {
      eyebrow: "Step 3 of 5",
      title: "Set your starting targets.",
      body: "Add your current metrics and activity level so FitOS can create useful calorie and macro goals before your first GPT coaching session.",
    };
  }
  if (step === 3) {
    return {
      eyebrow: "Step 4 of 5",
      title: "Choose your FitOS features.",
      body: "Your answers decide what appears in the app. Anything unavailable is shown clearly.",
    };
  }
  return {
    eyebrow: "Step 5 of 5",
    title: "Let’s build your FitOS.",
    body: "Review what will be included and what still needs a connection before you start.",
  };
}

export function OnboardingExperience({
  initialSelections,
  initialStatus,
  initialMetrics,
  userUnitSystem,
  userTimezone,
  startInSetup = false,
}: {
  initialSelections: Selections;
  initialStatus: SetupStatus;
  initialMetrics: UserMetrics;
  userName: string;
  userUnitSystem: string;
  userTimezone: string;
  startInSetup?: boolean;
}) {
  const initialWearable = supportedInitialWearable(initialSelections.wearableSource);
  const [phase, setPhase] = useState<Phase>(startInSetup ? "setup" : "questions");
  const [step, setStep] = useState(startInSetup ? 3 : 0);
  const [wearableSource, setWearableSource] = useState<OnboardingWearableSource>(initialWearable);
  const [trainingSource, setTrainingSource] = useState<OnboardingTrainingSource>(initialSelections.trainingSource);
  const [useCases, setUseCases] = useState<OnboardingUseCase[]>(() =>
    clampUseCases(initialSelections.useCases, initialWearable, initialSelections.trainingSource),
  );
  const [status, setStatus] = useState<SetupStatus>(initialStatus);
  const [hevyKey, setHevyKey] = useState("");
  const [hevyError, setHevyError] = useState("");
  const [completeError, setCompleteError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [height, setHeight] = useState(() => {
    if (!initialMetrics.heightCm) return "";
    return userUnitSystem === "metric" ? initialMetrics.heightCm.toFixed(0) : (initialMetrics.heightCm / 2.54).toFixed(0);
  });
  const [weight, setWeight] = useState(() => {
    if (!initialMetrics.bodyWeightLb) return "";
    return userUnitSystem === "metric" ? (initialMetrics.bodyWeightLb / 2.2046226218).toFixed(1) : initialMetrics.bodyWeightLb.toFixed(1);
  });
  const [age, setAge] = useState(initialMetrics.age ? String(initialMetrics.age) : "");
  const [activityLevel, setActivityLevel] = useState(normalizeActivityLevel(initialMetrics.activityLevel));
  const timezone = useBrowserTimezone(userTimezone);

  const steps = ["Source", "Workout data", "Metrics", "Capabilities", "Review"];
  const progressPercent = phase === "setup" ? 100 : phase === "loading" ? 90 : Math.round((step / steps.length) * 100);
  const selectedWearable = wearableOptions.find((option) => option.value === wearableSource) ?? wearableOptions[0];
  const selectedTraining = trainingOptions.find((option) => option.value === trainingSource) ?? trainingOptions[2];
  const needsWhoop = wearableSource === "whoop";
  const needsOura = wearableSource === "oura";
  const needsHevy = trainingSource === "hevy";
  const needsGpt = useCases.includes("coach");
  const copy = stepCopy(step);
  const weightLb = Number(weight) > 0 ? (userUnitSystem === "metric" ? Number(weight) * 2.2046226218 : Number(weight)) : null;
  const estimatedGoals = estimateNutritionGoals({
    weightLb,
    age: Number(age) > 0 ? Number(age) : null,
    activityLevel,
  });

  const setupTasks = useMemo(() => {
    const tasks: Array<{
      key: string;
      title: string;
      detail: string;
      state: "complete" | "pending";
      logo: string;
      logoClass?: string;
    }> = [];
    if (needsWhoop) {
      tasks.push({
        key: "whoop",
        title: "Connect WHOOP",
        detail: "Authorize FitOS to read recovery, sleep, strain, HRV, and RHR.",
        state: isDone(status.whoopConnected) as "complete" | "pending",
        logo: "/logos/whoop-mark.png",
      });
    }
    if (needsOura) {
      tasks.push({
        key: "oura",
        title: "Connect Oura",
        detail: "Authorize FitOS to read readiness, sleep, HRV, RHR, and activity.",
        state: isDone(status.ouraConnected) as "complete" | "pending",
        logo: "/logos/oura.svg",
      });
    }
    if (needsHevy) {
      tasks.push({
        key: "hevy",
        title: "Connect Hevy Pro",
        detail: "Paste your Hevy Pro API key so FitOS can sync workouts automatically.",
        state: isDone(status.hevyConnected) as "complete" | "pending",
        logo: "/logos/hevy.svg",
      });
    }
    if (needsGpt) {
      tasks.push({
        key: "gpt",
        title: "Activate FitOS Coach",
        detail: "Open the shared GPT, sign into FitOS, then pin it in ChatGPT for quick access.",
        state: isDone(status.gptConnected) as "complete" | "pending",
        logo: "/logos/chatgpt.svg",
        logoClass: "logo-invert",
      });
    }
    return tasks;
  }, [needsWhoop, needsOura, needsHevy, status.hevyConnected, needsGpt, status.gptConnected, status.ouraConnected, status.whoopConnected]);

  const blockingComplete =
    (!needsWhoop || status.whoopConnected) &&
    (!needsOura || status.ouraConnected) &&
    (!needsHevy || status.hevyConnected) &&
    (!needsGpt || status.gptConnected);

  const capabilityPlan = useCaseOptions.map((option) => {
    const blocker = capabilityBlocker(option.value, wearableSource, trainingSource);
    return {
      ...option,
      blocker,
      selected: useCases.includes(option.value),
      enabled: useCases.includes(option.value) && !blocker,
      available: !blocker,
    };
  });

  useEffect(() => {
    setUseCases((current) => clampUseCases(current, wearableSource, trainingSource));
  }, [wearableSource, trainingSource]);

  useEffect(() => {
    if (phase !== "setup") return;
    let cancelled = false;

    async function refreshStatus() {
      const response = await fetch("/api/onboarding/status", { cache: "no-store" });
      if (!response.ok || cancelled) return;
      const payload = await response.json();
      if (payload.status) setStatus(payload.status);
    }

    void refreshStatus();
    const interval = window.setInterval(refreshStatus, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [phase]);

  function toggleUseCase(value: OnboardingUseCase) {
    const blocker = capabilityBlocker(value, wearableSource, trainingSource);
    if (blocker) return;
    setUseCases((current) => {
      const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
      return next.length ? next : current;
    });
  }

  function selectWearable(value: OnboardingWearableSource, disabled?: boolean) {
    if (disabled) return;
    setWearableSource(value);
    setUseCases((current) => {
      const withoutRecovery = current.filter((item) => item !== "recovery");
      return value === "whoop" || value === "oura" ? Array.from(new Set([...withoutRecovery, "recovery"])) : withoutRecovery;
    });
  }

  function selectTraining(value: OnboardingTrainingSource) {
    setTrainingSource(value);
    setUseCases((current) => {
      const withoutTraining = current.filter((item) => item !== "training");
      return value === "none" ? withoutTraining : Array.from(new Set([...withoutTraining, "training"]));
    });
  }

  async function savePreferencesAndLoad() {
    setIsSaving(true);
    setCompleteError("");
    const response = await fetch("/api/onboarding/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        useCases,
        wearableSource,
        trainingSource,
        timezone,
        unitSystem: userUnitSystem || "imperial",
        metrics: {
          height: height ? Number(height) : null,
          weight: weight ? Number(weight) : null,
          age: age ? Number(age) : null,
          activityLevel,
        },
      }),
    });

    if (!response.ok) {
      setIsSaving(false);
      setCompleteError("FitOS could not save your setup. Try again.");
      return;
    }

    setPhase("loading");
    window.setTimeout(() => {
      setIsSaving(false);
      setPhase("setup");
    }, 4500);
  }

  async function saveHevyKey() {
    setHevyError("");
    const response = await fetch("/api/onboarding/hevy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: hevyKey }),
    });
    if (!response.ok) {
      setHevyError("Enter a valid Hevy API key.");
      return;
    }
    setHevyKey("");
    const statusResponse = await fetch("/api/onboarding/status", { cache: "no-store" });
    const payload = await statusResponse.json();
    if (payload.status) setStatus(payload.status);
  }

  async function completeOnboarding() {
    setCompleteError("");
    const response = await fetch("/api/onboarding/complete", { method: "POST" });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      setCompleteError(payload?.blockers?.[0] ?? "Finish the required setup tasks before continuing.");
      if (payload?.status) setStatus(payload.status);
      return;
    }
    window.location.href = "/";
  }

  function nextStep() {
    if (step < steps.length - 1) {
      setStep((current) => current + 1);
    } else {
      void savePreferencesAndLoad();
    }
  }

  function previousStep() {
    if (phase === "setup") {
      setPhase("questions");
      setStep(steps.length - 1);
      return;
    }
    setStep((current) => Math.max(0, current - 1));
  }

  return (
    <main className="onboarding-experience">
      <div className="onboarding-noise" aria-hidden="true" />
      <header className="onboarding-topbar">
        <div className="onboarding-brand">
          <img src="/brand/fitos-logo-final.svg" alt="FitOS" />
        </div>
        <div className="onboarding-progress-wrap">
          <div className="onboarding-progress-meta">
            <span>{phase === "setup" ? "Setup checklist" : steps[Math.min(step, steps.length - 1)]}</span>
            <strong>{progressPercent}% complete</strong>
          </div>
          <div className="onboarding-progress" aria-label={`Onboarding progress ${progressPercent} percent`}>
            <span style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      </header>

      {phase === "loading" ? (
        <section className="onboarding-loading" aria-live="polite">
          <div className="fitos-loader" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <p className="eyebrow">Building your workspace</p>
          <h1>Customizing FitOS for your setup.</h1>
          <p>Turning your answers into the right dashboard, coach context, and setup tasks.</p>
        </section>
      ) : null}

      {phase === "questions" ? (
        <section className="onboarding-stage">
          <aside className="onboarding-context">
            <p className="eyebrow">{copy.eyebrow}</p>
            <h1>{copy.title}</h1>
            <p>{copy.body}</p>
          </aside>

          <div className="onboarding-card-deck">
            {step === 0 ? (
              <div className="onboarding-choice-grid wearable-flow">
                {wearableOptions.map((option) => (
                  <button
                    className={cx("onboarding-choice logo-choice", wearableSource === option.value && "selected", option.disabled && "disabled")}
                    key={option.value}
                    type="button"
                    disabled={option.disabled}
                    onClick={() => selectWearable(option.value, option.disabled)}
                  >
                    <span className="onboarding-select-mark" aria-hidden="true" />
                    <div className="onboarding-logo-lockup">
                      {option.logo ? <img src={option.logo} alt="" /> : <span>No device</span>}
                    </div>
                    <strong>{option.title}</strong>
                    <small>{option.status}</small>
                    <span>{option.detail}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {step === 1 ? (
              <div className="onboarding-choice-grid training-flow">
                {trainingOptions.map((option) => (
                  <button
                    className={cx("onboarding-choice logo-choice", trainingSource === option.value && "selected")}
                    key={option.value}
                    type="button"
                    onClick={() => selectTraining(option.value)}
                  >
                    <span className="onboarding-select-mark" aria-hidden="true" />
                    <div className="onboarding-logo-lockup">
                      {option.logo ? <img src={option.logo} alt="" /> : <span>Manual</span>}
                    </div>
                    <strong>{option.title}</strong>
                    <small>{option.status}</small>
                    <span>{option.detail}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {step === 2 ? (
              <div className="onboarding-metrics-panel">
                <div className="onboarding-metrics-grid">
                  <label>
                    Height ({userUnitSystem === "metric" ? "cm" : "in"})
                    <input value={height} onChange={(event) => setHeight(event.target.value)} inputMode="decimal" type="number" min="1" step="0.1" />
                  </label>
                  <label>
                    Weight ({userUnitSystem === "metric" ? "kg" : "lb"})
                    <input value={weight} onChange={(event) => setWeight(event.target.value)} inputMode="decimal" type="number" min="1" step="0.1" />
                  </label>
                  <label>
                    Age
                    <input value={age} onChange={(event) => setAge(event.target.value)} inputMode="numeric" type="number" min="13" max="100" />
                  </label>
                  <label>
                    Activity
                    <select value={activityLevel} onChange={(event) => setActivityLevel(normalizeActivityLevel(event.target.value))}>
                      {activityOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="onboarding-target-preview">
                  <span>
                    <small>Calories</small>
                    <strong>{estimatedGoals.calorieGoal.toLocaleString()}</strong>
                  </span>
                  <span>
                    <small>Protein</small>
                    <strong>{estimatedGoals.proteinGoalG}g</strong>
                  </span>
                  <span>
                    <small>Carbs</small>
                    <strong>{estimatedGoals.carbsGoalG}g</strong>
                  </span>
                  <span>
                    <small>Fat</small>
                    <strong>{estimatedGoals.fatGoalG}g</strong>
                  </span>
                </div>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="onboarding-choice-grid">
                {useCaseOptions.map((option) => {
                  const blocker = capabilityBlocker(option.value, wearableSource, trainingSource);
                  const selected = useCases.includes(option.value);
                  return (
                    <button
                      className={cx("onboarding-choice capability-choice", selected && "selected", blocker && "disabled")}
                      key={option.value}
                      type="button"
                      disabled={Boolean(blocker)}
                      onClick={() => toggleUseCase(option.value)}
                    >
                      <span className="onboarding-select-mark" aria-hidden="true" />
                      <strong>{option.title}</strong>
                      <small>{blocker ? "Unavailable" : selected ? "Included" : option.status}</small>
                      <span>{option.detail}</span>
                      {blocker ? <span className="onboarding-info" data-tooltip={blocker}>i</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {step === 4 ? (
              <div className="onboarding-review capability-review">
                <div className="review-headline">
                  <small>Based on your answers</small>
                  <strong>Your FitOS setup will include these features.</strong>
                </div>
                <article className="review-capability enabled">
                  <span className="review-capability-status" aria-hidden="true" />
                  <div>
                    <small>Starting target</small>
                    <strong>{estimatedGoals.calorieGoal.toLocaleString()} kcal / {estimatedGoals.proteinGoalG}g protein</strong>
                    <p>{estimatedGoals.carbsGoalG}g carbs and {estimatedGoals.fatGoalG}g fat. You or the GPT can refine this later.</p>
                  </div>
                </article>
                {capabilityPlan.map((item) => (
                  <article className={cx("review-capability", item.enabled && "enabled", !item.available && "disabled")} key={item.value}>
                    <span className="review-capability-status" aria-hidden="true" />
                    <div>
                      <small>{item.enabled ? "Included" : item.available ? "Available" : "Unavailable"}</small>
                      <strong>{item.title}</strong>
                      <p>{item.enabled ? item.activeDetail : item.blocker || item.disabledDetail || "You can enable this later from Settings."}</p>
                    </div>
                    {!item.available ? <span className="onboarding-info" data-tooltip={item.blocker}>i</span> : null}
                  </article>
                ))}
              </div>
            ) : null}

            {completeError ? <p className="onboarding-error">{completeError}</p> : null}
          </div>

          <footer className="onboarding-controls">
            <button className="onboarding-ghost" type="button" onClick={previousStep} disabled={step === 0 || isSaving}>
              Back
            </button>
            <button type="button" onClick={nextStep} disabled={isSaving}>
              {step === steps.length - 1 ? "Build my FitOS" : "Continue"}
            </button>
          </footer>
        </section>
      ) : null}

      {phase === "setup" ? (
        <section className="onboarding-stage setup-stage">
          <aside className="onboarding-context">
            <p className="eyebrow">Final setup</p>
            <h1>Connect your tools.</h1>
            <p>Finish the required connections, then enter your dashboard with everything already tailored.</p>
          </aside>

          <div className="setup-checklist">
            {setupTasks.length ? setupTasks.map((task) => (
              <article className={cx("setup-task", task.state)} key={task.key}>
                <span className="setup-check" aria-hidden="true">
                  <img className={task.logoClass} src={task.logo} alt="" />
                  {task.state === "complete" ? <b>✓</b> : null}
                </span>
                <div>
                  <strong>{task.title}</strong>
                  <p>{task.detail}</p>

                  {task.key === "whoop" && task.state !== "complete" ? (
                    <a className="button secondary" href="/api/whoop/connect?next=/onboarding?phase=setup">Connect WHOOP</a>
                  ) : null}

                  {task.key === "oura" && task.state !== "complete" ? (
                    <a className="button secondary" href="/api/oura/connect?next=/onboarding?phase=setup">Connect Oura</a>
                  ) : null}

                  {task.key === "hevy" && task.state !== "complete" ? (
                    <div className="onboarding-inline-form">
                      <input
                        value={hevyKey}
                        onChange={(event) => setHevyKey(event.target.value)}
                        placeholder="hv_..."
                        type="password"
                        aria-label="Hevy API key"
                      />
                      <button type="button" onClick={saveHevyKey}>Save key</button>
                      {hevyError ? <small className="danger-text">{hevyError}</small> : null}
                    </div>
                  ) : null}

                  {task.key === "gpt" && task.state !== "complete" ? (
                    <div className="gpt-setup-copy">
                      <a className="button secondary" href={status.sharedGptUrl} target="_blank" rel="noreferrer">
                        Activate FitOS Coach
                      </a>
                      <ol>
                        <li>Use a ChatGPT account.</li>
                        <li>Open the FitOS Coach GPT and sign into FitOS when prompted.</li>
                        <li>Click the GPT name in the top-left of ChatGPT, then pin it.</li>
                      </ol>
                    </div>
                  ) : null}
                </div>
              </article>
            )) : (
              <article className="setup-task complete">
                <span className="setup-check" aria-hidden="true">
                  <img src="/brand/fitos-mark.svg" alt="" />
                  <b>✓</b>
                </span>
                <div>
                  <strong>No external setup required</strong>
                  <p>Your selected FitOS setup is ready without OAuth or API keys.</p>
                </div>
              </article>
            )}

            {completeError ? <p className="onboarding-error">{completeError}</p> : null}
          </div>

          <footer className="onboarding-controls">
            <button className="onboarding-ghost" type="button" onClick={previousStep}>
              Back to review
            </button>
            <button type="button" onClick={completeOnboarding} disabled={!blockingComplete}>
              Enter FitOS
            </button>
          </footer>
        </section>
      ) : null}
    </main>
  );
}
