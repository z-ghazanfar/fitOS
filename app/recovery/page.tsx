import { AppFrame } from "@/app/components/app-frame";
import { InteractiveChart } from "@/app/components/interactive-chart";
import { CommandHeader, EmptyState, MetricCard, MetricRing, Panel, StatusPill } from "@/app/components/ui-primitives";
import { requireOnboardedUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, displayDate, displayDateTime, kgToLb, startOfUtcDay } from "@/lib/dates";
import { dailyWeightPoints, weeklyWeightRateLb } from "@/lib/weight";
import {
  hasRecoverySignal,
  mapOuraRecoveryMetric,
  mapWhoopRecoveryMetric,
  primaryWearableSource,
  recoveryDateKey,
  recoverySourceLabels,
} from "@/lib/recovery";

function formatLb(kg?: number | null) {
  return kg ? `${kgToLb(kg).toFixed(1)} lb` : "--";
}

function statusClass(value?: number | null) {
  if (value == null) return "neutral";
  if (value >= 67) return "good";
  if (value >= 34) return "warn";
  return "bad";
}

function readinessCopy(sourceName: string, recovery?: number | null, load?: number | null) {
  if (recovery == null) return `Connect ${sourceName} to unlock readiness interpretation.`;
  if (recovery >= 67 && (load ?? 0) < 75) return "High readiness with manageable activity load. This is a productive window for quality work.";
  if (recovery >= 34) return "Moderate readiness. Keep intensity controlled and watch accumulated fatigue.";
  return "Low readiness. Favor recovery, sleep consistency, hydration, and low-intensity movement.";
}

export default async function RecoveryPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireOnboardedUser();
  const params = await searchParams;
  const today = startOfUtcDay(new Date());
  const start = addUtcDays(today, -89);
  const wearableSource = primaryWearableSource(user.enabledModules);
  const recoveryLabels = recoverySourceLabels(wearableSource);
  const [whoop, oura, weights] = await Promise.all([
    prisma.whoopDailyMetric.findMany({ where: { userId: user.id, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.ouraDailyMetric.findMany({ where: { userId: user.id, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.bodyWeightLog.findMany({
      where: { userId: user.id, measuredAt: { gte: start }, source: { not: "whoop_body_measurement" } },
      orderBy: { measuredAt: "asc" },
    }),
  ]);
  const recovery =
    wearableSource === "oura"
      ? oura.map(mapOuraRecoveryMetric)
      : wearableSource === "whoop"
        ? whoop.map(mapWhoopRecoveryMetric)
        : [];

  const dailyWeights = dailyWeightPoints(weights);
  const latestRecovery = [...recovery].reverse().find(hasRecoverySignal);
  const latestWeightKg = dailyWeights.at(-1)?.weightKg ?? [...recovery].reverse().find((item) => item.weightKg)?.weightKg ?? null;
  const weightRate = weeklyWeightRateLb(dailyWeights);
  const recoveryChartPoints = recovery.map((day) => ({
    label: recoveryDateKey(day),
    detail: `${displayDate(day.date, { includeYear: true })}: ${day.readinessScore == null ? "--" : `${Math.round(day.readinessScore)}% readiness`}, ${day.loadScore == null ? "--" : `${day.loadScore.toFixed(1)} ${recoveryLabels.loadLabel.toLowerCase()}`}`,
    values: {
      readiness: day.readinessScore ?? null,
      load: day.loadScore ?? null,
    },
  }));
  const sleepChartPoints = recovery.map((day) => ({
    label: recoveryDateKey(day),
    detail: `${displayDate(day.date, { includeYear: true })}: ${day.sleepScore == null ? "--" : `${Math.round(day.sleepScore)}% sleep`}, ${day.hrvMs == null ? "--" : `${Math.round(day.hrvMs)} ms HRV`}`,
    values: {
      sleep: day.sleepScore ?? null,
      hrv: day.hrvMs ?? null,
    },
  }));
  const weightPoints = dailyWeights.map((weight) => ({
    label: weight.date,
    values: { weight: weight.weightLb },
    detail: [
      `${displayDateTime(weight.measuredAt, { includeYear: true })}: ${weight.weightLb.toFixed(1)} lb`,
      weight.leanMassLb == null ? null : `${weight.leanMassLb.toFixed(1)} lb lean mass`,
      weight.fatPercent == null ? null : `${weight.fatPercent.toFixed(1)}% body fat`,
      weight.samples > 1 ? `${weight.samples} samples` : null,
    ].filter(Boolean).join(" / "),
  }));
  const hasBodyComposition = dailyWeights.some((weight) => weight.leanMassLb != null || weight.fatPercent != null);
  const bodyCompositionPoints = dailyWeights.map((weight) => ({
    label: weight.date,
    values: {
      leanMass: weight.leanMassLb,
      bodyFat: weight.fatPercent,
    },
    detail: [
      displayDateTime(weight.measuredAt, { includeYear: true }),
      weight.leanMassLb == null ? null : `${weight.leanMassLb.toFixed(1)} lb lean mass`,
      weight.fatPercent == null ? null : `${weight.fatPercent.toFixed(1)}% body fat`,
    ].filter(Boolean).join(" / "),
  }));

  return (
    <AppFrame active="recovery">
      <CommandHeader eyebrow="Recovery Command" title="Readiness Control Room" />

      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}

      <section className="metric-grid">
        <MetricRing
          label="Recovery"
          value={latestRecovery?.readinessScore ? `${Math.round(latestRecovery.readinessScore)}%` : "--"}
          progress={latestRecovery?.readinessScore ?? 0}
          accent={statusClass(latestRecovery?.readinessScore) === "good" ? "secondary" : statusClass(latestRecovery?.readinessScore) === "warn" ? "tertiary" : "danger"}
        />
        <MetricCard label={recoveryLabels.loadLabel} value={latestRecovery?.loadScore ? latestRecovery.loadScore.toFixed(1) : "--"} helper={recoveryLabels.loadHelper} tone="blue" />
        <MetricCard label={recoveryLabels.sleepLabel} value={latestRecovery?.sleepScore ? `${Math.round(latestRecovery.sleepScore)}%` : "--"} helper="Sleep score" tone="good" />
        <MetricCard label="Bodyweight" value={formatLb(latestWeightKg)} helper={weightRate == null ? "Import weight history" : `${weightRate > 0 ? "+" : ""}${weightRate.toFixed(2)} lb/week`} tone="blue" />
      </section>

      <section className="content-grid">
        <Panel
          className="span-4"
          title="Readiness Interpretation"
          eyebrow="Command AI"
          meta={<StatusPill tone={statusClass(latestRecovery?.readinessScore) as "neutral" | "good" | "warn" | "bad"}>{statusClass(latestRecovery?.readinessScore)}</StatusPill>}
        >
          <div className="ai-card">
            <strong>Protocol</strong>
            <p>{readinessCopy(recoveryLabels.name, latestRecovery?.readinessScore, latestRecovery?.loadScore)}</p>
          </div>
          <div className="table-list">
            <div className="compact-row">
              <span>HRV</span>
              <b>{latestRecovery?.hrvMs ? `${Math.round(latestRecovery.hrvMs)} ms` : "--"}</b>
            </div>
            <div className="compact-row">
              <span>Resting HR</span>
              <b>{latestRecovery?.restingHeartRate ? `${latestRecovery.restingHeartRate} bpm` : "--"}</b>
            </div>
            {wearableSource === "oura" ? (
              <>
                <div className="compact-row">
                  <span>Steps</span>
                  <b>{latestRecovery?.steps ? latestRecovery.steps.toLocaleString() : "--"}</b>
                </div>
                <div className="compact-row">
                  <span>Active calories</span>
                  <b>{latestRecovery?.activeCalories ? latestRecovery.activeCalories.toLocaleString() : "--"}</b>
                </div>
              </>
            ) : null}
          </div>
        </Panel>

        <Panel eyebrow={recoveryLabels.dynamicsEyebrow} title={recoveryLabels.dynamicsTitle} className="span-8" meta={<StatusPill>{recovery.length} stored</StatusPill>}>
          <InteractiveChart
            title={recoveryLabels.dynamicsChartTitle}
            points={recoveryChartPoints}
            defaultRangeDays={7}
            series={[
              { key: "readiness", label: "Readiness", color: "#4edea3", unit: "%", domain: [0, 100] },
              { key: "load", label: recoveryLabels.loadLabel, color: "#b4c5ff", decimals: 1, domain: wearableSource === "oura" ? [0, 100] : [0, 21] },
            ]}
          />
        </Panel>

        <Panel eyebrow="Sleep Architecture" title="Sleep Performance and HRV" className="span-6">
          <InteractiveChart
            title="Sleep performance and HRV"
            points={sleepChartPoints}
            defaultRangeDays={7}
            series={[
              { key: "sleep", label: "Sleep", color: "#b4c5ff", unit: "%", domain: [0, 100] },
              { key: "hrv", label: "HRV", color: "#4edea3", unit: "ms", zeroBaseline: false },
            ]}
          />
        </Panel>

        <Panel eyebrow="Mass Trend" title="Bodyweight Trend" className="span-6" meta={<StatusPill tone="blue">{formatLb(latestWeightKg)}</StatusPill>}>
          {weightPoints.length > 1 ? (
            <InteractiveChart
              title="Bodyweight trend"
              points={weightPoints}
              series={[{ key: "weight", label: "Bodyweight", color: "#b4c5ff", unit: "lb", decimals: 1, zeroBaseline: false, yAxisStep: 2, yAxisDecimals: 0 }]}
            />
          ) : (
            <EmptyState title="Historical weight needs import" detail="Sync Hevy body measurements or import simple date/weight CSV history.">
              <a className="button secondary" href="/settings#weight-import">
                <span className="material-symbols-outlined" aria-hidden="true">scale</span>
                Import Weight CSV
              </a>
            </EmptyState>
          )}
        </Panel>

        {hasBodyComposition ? (
          <Panel eyebrow="Hevy Body Measurements" title="Body Composition" className="span-6">
            <InteractiveChart
              title="Body composition trend"
              points={bodyCompositionPoints}
              series={[
                { key: "leanMass", label: "Lean mass", color: "#9ecf96", unit: "lb", decimals: 1, zeroBaseline: false, yAxisStep: 2, yAxisDecimals: 0 },
                { key: "bodyFat", label: "Body fat", color: "#c89650", unit: "%", decimals: 1, zeroBaseline: false, yAxisStep: 1, yAxisDecimals: 0, kind: "line" },
              ]}
            />
          </Panel>
        ) : null}
      </section>
    </AppFrame>
  );
}
