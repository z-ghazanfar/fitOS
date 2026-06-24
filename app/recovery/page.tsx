import { AppFrame } from "@/app/components/app-frame";
import { InteractiveChart } from "@/app/components/interactive-chart";
import { CommandHeader, EmptyState, MetricCard, MetricRing, Panel, StatusPill } from "@/app/components/ui-primitives";
import { requireOnboardedUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, displayDate, displayDateTime, kgToLb, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import { dailyWeightPoints, weeklyWeightRateLb } from "@/lib/weight";

function formatLb(kg?: number | null) {
  return kg ? `${kgToLb(kg).toFixed(1)} lb` : "--";
}

function statusClass(value?: number | null) {
  if (value == null) return "neutral";
  if (value >= 67) return "good";
  if (value >= 34) return "warn";
  return "bad";
}

function readinessCopy(recovery?: number | null, strain?: number | null) {
  if (recovery == null) return "Connect WHOOP to unlock readiness interpretation.";
  if (recovery >= 67 && (strain ?? 0) < 16) return "High recovery with manageable strain. This is a productive window for quality work.";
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
  const [whoop, weights] = await Promise.all([
    prisma.whoopDailyMetric.findMany({ where: { userId: user.id, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.bodyWeightLog.findMany({
      where: { userId: user.id, measuredAt: { gte: start }, source: { not: "whoop_body_measurement" } },
      orderBy: { measuredAt: "asc" },
    }),
  ]);

  const dailyWeights = dailyWeightPoints(weights);
  const latestWhoop = [...whoop].reverse().find((day) => day.recoveryScore || day.strain || day.sleepPerformance);
  const latestWeightKg = dailyWeights.at(-1)?.weightKg ?? [...whoop].reverse().find((item) => item.weightKg)?.weightKg ?? null;
  const weightRate = weeklyWeightRateLb(dailyWeights);
  const whoopChartPoints = whoop.map((day) => ({
    label: yyyyMmDd(day.date),
    detail: `${displayDate(day.date, { includeYear: true })}: ${day.recoveryScore == null ? "--" : `${Math.round(day.recoveryScore)}% recovery`}, ${day.strain == null ? "--" : `${day.strain.toFixed(1)} strain`}`,
    values: {
      recovery: day.recoveryScore ?? null,
      strain: day.strain ?? null,
    },
  }));
  const sleepChartPoints = whoop.map((day) => ({
    label: yyyyMmDd(day.date),
    detail: `${displayDate(day.date, { includeYear: true })}: ${day.sleepPerformance == null ? "--" : `${Math.round(day.sleepPerformance)}% sleep`}, ${day.hrvMs == null ? "--" : `${Math.round(day.hrvMs)} ms HRV`}`,
    values: {
      sleep: day.sleepPerformance ?? null,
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
          value={latestWhoop?.recoveryScore ? `${Math.round(latestWhoop.recoveryScore)}%` : "--"}
          progress={latestWhoop?.recoveryScore ?? 0}
          accent={statusClass(latestWhoop?.recoveryScore) === "good" ? "secondary" : statusClass(latestWhoop?.recoveryScore) === "warn" ? "tertiary" : "danger"}
        />
        <MetricCard label="Daily Strain" value={latestWhoop?.strain ? latestWhoop.strain.toFixed(1) : "--"} helper="WHOOP 0-21 scale" tone="blue" />
        <MetricCard label="Sleep" value={latestWhoop?.sleepPerformance ? `${Math.round(latestWhoop.sleepPerformance)}%` : "--"} helper="Sleep performance" tone="good" />
        <MetricCard label="Bodyweight" value={formatLb(latestWeightKg)} helper={weightRate == null ? "Import weight history" : `${weightRate > 0 ? "+" : ""}${weightRate.toFixed(2)} lb/week`} tone="blue" />
      </section>

      <section className="content-grid">
        <Panel
          className="span-4"
          title="Readiness Interpretation"
          eyebrow="Command AI"
          meta={<StatusPill tone={statusClass(latestWhoop?.recoveryScore) as "neutral" | "good" | "warn" | "bad"}>{statusClass(latestWhoop?.recoveryScore)}</StatusPill>}
        >
          <div className="ai-card">
            <strong>Protocol</strong>
            <p>{readinessCopy(latestWhoop?.recoveryScore, latestWhoop?.strain)}</p>
          </div>
          <div className="table-list">
            <div className="compact-row">
              <span>HRV</span>
              <b>{latestWhoop?.hrvMs ? `${Math.round(latestWhoop.hrvMs)} ms` : "--"}</b>
            </div>
            <div className="compact-row">
              <span>Resting HR</span>
              <b>{latestWhoop?.restingHeartRate ? `${latestWhoop.restingHeartRate} bpm` : "--"}</b>
            </div>
          </div>
        </Panel>

        <Panel eyebrow="WHOOP Dynamics" title="Recovery and Strain" className="span-8" meta={<StatusPill>{whoop.length} stored</StatusPill>}>
          <InteractiveChart
            title="WHOOP recovery and strain"
            points={whoopChartPoints}
            defaultRangeDays={7}
            series={[
              { key: "recovery", label: "Recovery", color: "#4edea3", unit: "%", domain: [0, 100] },
              { key: "strain", label: "Strain", color: "#b4c5ff", decimals: 1, domain: [0, 21] },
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
