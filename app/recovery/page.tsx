import { AppFrame } from "@/app/components/app-frame";
import { InteractiveChart } from "@/app/components/interactive-chart";
import { EmptyState, MetricCard, PageHeader, Panel, StatusPill } from "@/app/components/ui-primitives";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, kgToLb, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import { dailyWeightPoints } from "@/lib/weight";

function formatLb(kg?: number | null) {
  return kg ? `${kgToLb(kg).toFixed(1)} lb` : "--";
}

function statusClass(value?: number | null) {
  if (value == null) return "neutral";
  if (value >= 67) return "good";
  if (value >= 34) return "warn";
  return "bad";
}

export default async function RecoveryPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireUser();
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
  const whoopChartPoints = whoop.map((day) => ({
    label: yyyyMmDd(day.date),
    values: {
      recovery: day.recoveryScore ?? null,
      strain: day.strain ?? null,
    },
  }));
  const weightPoints = dailyWeights.map((weight) => ({
    label: weight.date,
    values: { weight: weight.weightLb },
    detail: `${weight.weightLb.toFixed(1)} lb on ${weight.date}${weight.samples > 1 ? ` (${weight.samples} samples)` : ""}`,
  }));

  return (
    <AppFrame active="recovery">
      <PageHeader
        eyebrow="Recovery"
        title="Readiness control room"
        description="WHOOP recovery, strain, sleep, HRV, RHR, and bodyweight signals translated into a daily readiness picture."
        variant="recovery"
      >
        <div className={`command-metric readiness ${statusClass(latestWhoop?.recoveryScore)}`}>
          <span>Recovery</span>
          <strong>{latestWhoop?.recoveryScore ? `${Math.round(latestWhoop.recoveryScore)}%` : "--"}</strong>
          <small>{latestWhoop?.hrvMs ? `${Math.round(latestWhoop.hrvMs)} ms HRV` : "Connect WHOOP"}</small>
        </div>
      </PageHeader>

      {params.notice ? <div className="toast success">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast">{params.error}</div> : null}

      <section className="metric-grid">
        <MetricCard label="Recovery" value={latestWhoop?.recoveryScore ? `${Math.round(latestWhoop.recoveryScore)}%` : "--"} helper="0-100% WHOOP scale" tone={statusClass(latestWhoop?.recoveryScore) as "neutral" | "good" | "warn" | "bad"} />
        <MetricCard label="Strain" value={latestWhoop?.strain ? latestWhoop.strain.toFixed(1) : "--"} helper="0-21 WHOOP scale" tone="blue" />
        <MetricCard label="Sleep" value={latestWhoop?.sleepPerformance ? `${Math.round(latestWhoop.sleepPerformance)}%` : "--"} helper="Sleep performance" tone="neutral" />
        <MetricCard label="Weight" value={formatLb(latestWeightKg)} helper={`${dailyWeights.length} days, ${weights.length} samples`} tone="blue" />
      </section>

      <section className="content-grid">
        <Panel eyebrow="WHOOP" title="Recovery and strain" className="wide" meta={<StatusPill>1W / 1M</StatusPill>}>
          <InteractiveChart
            title="WHOOP recovery and strain"
            points={whoopChartPoints}
            defaultRangeDays={7}
            series={[
              { key: "recovery", label: "Recovery", color: "#39d98a", unit: "%", domain: [0, 100] },
              { key: "strain", label: "Strain", color: "#13a8ff", decimals: 1, domain: [0, 21] },
            ]}
          />
        </Panel>

        <Panel eyebrow="Bodyweight" title="Weight trend" className="training-panel" meta={<StatusPill tone="blue">{formatLb(latestWeightKg)}</StatusPill>}>
          {weightPoints.length > 1 ? (
            <InteractiveChart
              title="Bodyweight trend"
              points={weightPoints}
              series={[{ key: "weight", label: "Bodyweight", color: "#7aa7ff", unit: "lb", decimals: 1, zeroBaseline: false }]}
            />
          ) : (
            <EmptyState title="Historical weight needs import" detail="Use an Apple Health or Renpho CSV export to backfill trend data." />
          )}
        </Panel>

      </section>
    </AppFrame>
  );
}
