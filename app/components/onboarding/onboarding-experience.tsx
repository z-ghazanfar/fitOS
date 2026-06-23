"use client";

import { useEffect, useMemo, useState } from "react";
import type { OnboardingTrainingSource, OnboardingUseCase, OnboardingWearableSource } from "@/lib/onboarding";

type SetupStatus = {
  sharedGptUrl: string;
  sharedGptClientId: string;
  whoopConnected: boolean;
  hevyConnected: boolean;
  gptConnected: boolean;
};

type Selections = {
  useCases: OnboardingUseCase[];
  wearableSource: OnboardingWearableSource;
  trainingSource: OnboardingTrainingSource;
};

type Phase = "questions" | "loading" | "setup";

const useCaseOptions: Array<{
  value: OnboardingUseCase;
  title: string;
  eyebrow: string;
  detail: string;
}> = [
  {
    value: "nutrition",
    title: "Nutrition logging",
    eyebrow: "Fuel",
    detail: "Daily calories, protein, carbs, and fat from GPT-guided logging.",
  },
  {
    value: "training",
    title: "Training progression",
    eyebrow: "Lift",
    detail: "Progression targets, workout history, and movement-level signals.",
  },
  {
    value: "recovery",
    title: "Recovery insights",
    eyebrow: "Recover",
    detail: "Readiness context from a primary wearable source when available.",
  },
  {
    value: "coach",
    title: "AI coach",
    eyebrow: "Ask",
    detail: "A shared FitOS Coach GPT that can read your data after OAuth sign-in.",
  },
];

const wearableOptions: Array<{
  value: OnboardingWearableSource;
  title: string;
  detail: string;
  status: string;
}> = [
  { value: "none", title: "No wearable", detail: "Use FitOS without recovery device data.", status: "Ready" },
  { value: "whoop", title: "WHOOP", detail: "Recovery, strain, sleep, HRV, and RHR.", status: "OAuth" },
  { value: "oura", title: "Oura", detail: "Readiness and sleep integration planned.", status: "Planned" },
  { value: "garmin", title: "Garmin", detail: "Activity and recovery integration planned.", status: "Planned" },
];

const trainingOptions: Array<{
  value: OnboardingTrainingSource;
  title: string;
  detail: string;
  status: string;
}> = [
  { value: "hevy", title: "Hevy Pro API", detail: "Automatic workout sync with a Hevy Pro API key.", status: "API key" },
  { value: "manual", title: "Manually entering your data", detail: "Use FitOS with manual workout context and future manual logging.", status: "Manual" },
  { value: "none", title: "No workout tracking", detail: "Keep FitOS focused on nutrition, recovery, and coaching.", status: "Skip" },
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

export function OnboardingExperience({
  initialSelections,
  initialStatus,
  userName,
  userUnitSystem,
  userTimezone,
}: {
  initialSelections: Selections;
  initialStatus: SetupStatus;
  userName: string;
  userUnitSystem: string;
  userTimezone: string;
}) {
  const [phase, setPhase] = useState<Phase>("questions");
  const [step, setStep] = useState(0);
  const [useCases, setUseCases] = useState<OnboardingUseCase[]>(initialSelections.useCases);
  const [wearableSource, setWearableSource] = useState<OnboardingWearableSource>(initialSelections.wearableSource);
  const [trainingSource, setTrainingSource] = useState<OnboardingTrainingSource>(initialSelections.trainingSource);
  const [status, setStatus] = useState<SetupStatus>(initialStatus);
  const [hevyKey, setHevyKey] = useState("");
  const [hevyError, setHevyError] = useState("");
  const [completeError, setCompleteError] = useState("");
  const [plannedAcknowledged, setPlannedAcknowledged] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const timezone = useBrowserTimezone(userTimezone);

  const steps = ["Focus", "Source", "Training", "Review"];
  const progress = phase === "setup" ? 100 : phase === "loading" ? 86 : ((step + 1) / (steps.length + 1)) * 100;
  const selectedUseCaseLabels = useCaseOptions.filter((option) => useCases.includes(option.value)).map((option) => option.title);
  const selectedWearable = wearableOptions.find((option) => option.value === wearableSource) ?? wearableOptions[0];
  const selectedTraining = trainingOptions.find((option) => option.value === trainingSource) ?? trainingOptions[2];
  const needsWhoop = wearableSource === "whoop";
  const needsPlannedAck = wearableSource === "oura" || wearableSource === "garmin";
  const needsHevy = trainingSource === "hevy";
  const needsGpt = useCases.includes("coach");

  const setupTasks = useMemo(() => {
    const tasks: Array<{ key: string; title: string; detail: string; state: "complete" | "pending" | "planned" }> = [];
    if (needsWhoop) {
      tasks.push({
        key: "whoop",
        title: "Connect WHOOP",
        detail: "Authorize FitOS to read recovery, sleep, strain, HRV, and RHR.",
        state: isDone(status.whoopConnected) as "complete" | "pending",
      });
    }
    if (needsPlannedAck) {
      tasks.push({
        key: "planned-wearable",
        title: `${selectedWearable.title} integration is planned`,
        detail: "FitOS will remember this choice and prompt you when the OAuth integration ships.",
        state: plannedAcknowledged ? "complete" : "planned",
      });
    }
    if (needsHevy) {
      tasks.push({
        key: "hevy",
        title: "Connect Hevy Pro",
        detail: "Paste your Hevy Pro API key so FitOS can sync workouts automatically.",
        state: isDone(status.hevyConnected) as "complete" | "pending",
      });
    }
    if (needsGpt) {
      tasks.push({
        key: "gpt",
        title: "Activate FitOS Coach",
        detail: "Open the shared GPT, sign into FitOS, then pin it in ChatGPT for quick access.",
        state: isDone(status.gptConnected) as "complete" | "pending",
      });
    }
    return tasks;
  }, [needsWhoop, needsPlannedAck, selectedWearable.title, plannedAcknowledged, needsHevy, status.hevyConnected, needsGpt, status.gptConnected, status.whoopConnected]);

  const blockingComplete =
    (!needsWhoop || status.whoopConnected) &&
    (!needsHevy || status.hevyConnected) &&
    (!needsGpt || status.gptConnected) &&
    (!needsPlannedAck || plannedAcknowledged);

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
    setUseCases((current) => {
      const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
      return next.length ? next : current;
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
        <div className="onboarding-progress" aria-label={`Onboarding progress ${Math.round(progress)} percent`}>
          <span style={{ width: `${progress}%` }} />
        </div>
        <p>{phase === "setup" ? "Setup checklist" : `${steps[Math.min(step, steps.length - 1)]} / ${userName}`}</p>
      </header>

      {phase === "loading" ? (
        <section className="onboarding-loading" aria-live="polite">
          <div className="fitos-loader" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <p className="eyebrow">Building your workspace</p>
          <h1>Customizing FitOS for your setup.</h1>
          <p>Choosing your dashboard surfaces, integration tasks, and coach context.</p>
        </section>
      ) : null}

      {phase === "questions" ? (
        <section className="onboarding-stage">
          <aside className="onboarding-context">
            <p className="eyebrow">Step {step + 1} of {steps.length}</p>
            <h1>
              {step === 0 ? "What do you want FitOS to coach?" : null}
              {step === 1 ? "Choose your primary recovery source." : null}
              {step === 2 ? "How will workout data enter FitOS?" : null}
              {step === 3 ? "Your FitOS workspace is ready to build." : null}
            </h1>
            <p>
              {step === 0 ? "Pick the surfaces you want to see. FitOS will hide the rest until you change your setup." : null}
              {step === 1 ? "Choose one primary wearable or health source. Oura and Garmin are recorded now and will unlock when their OAuth integrations ship." : null}
              {step === 2 ? "Hevy Pro gives automatic workout sync. Manual entry keeps FitOS useful without another subscription." : null}
              {step === 3 ? "Review the stack. After this, FitOS will walk you through the exact connections required." : null}
            </p>
          </aside>

          <div className="onboarding-card-deck">
            {step === 0 ? (
              <div className="onboarding-choice-grid">
                {useCaseOptions.map((option) => (
                  <button
                    className={cx("onboarding-choice", useCases.includes(option.value) && "selected")}
                    key={option.value}
                    type="button"
                    onClick={() => toggleUseCase(option.value)}
                  >
                    <small>{option.eyebrow}</small>
                    <strong>{option.title}</strong>
                    <span>{option.detail}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {step === 1 ? (
              <div className="onboarding-choice-grid wearable-flow">
                {wearableOptions.map((option) => (
                  <button
                    className={cx("onboarding-choice", wearableSource === option.value && "selected")}
                    key={option.value}
                    type="button"
                    onClick={() => setWearableSource(option.value)}
                  >
                    <small>{option.status}</small>
                    <strong>{option.title}</strong>
                    <span>{option.detail}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {step === 2 ? (
              <div className="onboarding-choice-grid training-flow">
                {trainingOptions.map((option) => (
                  <button
                    className={cx("onboarding-choice", trainingSource === option.value && "selected")}
                    key={option.value}
                    type="button"
                    onClick={() => setTrainingSource(option.value)}
                  >
                    <small>{option.status}</small>
                    <strong>{option.title}</strong>
                    <span>{option.detail}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {step === 3 ? (
              <div className="onboarding-review">
                <div>
                  <small>Coaching focus</small>
                  <strong>{selectedUseCaseLabels.join(", ")}</strong>
                </div>
                <div>
                  <small>Primary wearable</small>
                  <strong>{selectedWearable.title}</strong>
                </div>
                <div>
                  <small>Workout source</small>
                  <strong>{selectedTraining.title}</strong>
                </div>
                <div>
                  <small>Timezone</small>
                  <strong>{timezone}</strong>
                </div>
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
            <h1>Connect the tools you selected.</h1>
            <p>FitOS checks each connection automatically. Complete the required tasks, then enter your dashboard.</p>
          </aside>

          <div className="setup-checklist">
            {setupTasks.length ? setupTasks.map((task) => (
              <article className={cx("setup-task", task.state)} key={task.key}>
                <span className="setup-check" aria-hidden="true">{task.state === "complete" ? "✓" : ""}</span>
                <div>
                  <strong>{task.title}</strong>
                  <p>{task.detail}</p>

                  {task.key === "whoop" && task.state !== "complete" ? (
                    <a className="button secondary" href="/api/whoop/connect">Connect WHOOP</a>
                  ) : null}

                  {task.key === "planned-wearable" && task.state !== "complete" ? (
                    <button type="button" onClick={() => setPlannedAcknowledged(true)}>Acknowledge planned integration</button>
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
                <span className="setup-check" aria-hidden="true">✓</span>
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
