import { AppFrame } from "@/app/components/app-frame";
import { MiniChart } from "@/app/components/mini-chart";
import { WhoopChart } from "@/app/components/whoop-chart";
import { importWeightCsvAction, runWhoopSyncAction } from "@/app/actions";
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
    recovery: day.recoveryScore ?? null,
    strain: day.strain ?? null,
  }));
  const weightPoints = dailyWeights.map((weight) => ({
    label: weight.date,
    value: weight.weightLb,
    detail: `${weight.weightLb.toFixed(1)} lb on ${weight.date}${weight.samples > 1 ? ` (${weight.samples} samples)` : ""}`,
  }));

  return (
    <AppFrame active="recovery">
      <header className="page-hero recovery-hero">
        <div>
          <p className="eyebrow">Recovery</p>
          <h1>Readiness and weight</h1>
          <p className="hero-copy">WHOOP recovery, strain, sleep, HRV, RHR, and bodyweight history in one place.</p>
        </div>
        <div className={`hero-metric readiness ${statusClass(latestWhoop?.recoveryScore)}`}>
          <span>Recovery</span>
          <strong>{latestWhoop?.recoveryScore ? `${Math.round(latestWhoop.recoveryScore)}%` : "--"}</strong>
          <small>{latestWhoop?.hrvMs ? `${Math.round(latestWhoop.hrvMs)} ms HRV` : "Connect WHOOP"}</small>
        </div>
      </header>

      {params.notice ? <div className="toast success">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast">{params.error}</div> : null}

      <section className="quick-grid">
        <div className={`stat-tile readiness ${statusClass(latestWhoop?.recoveryScore)}`}>
          <span>Recovery</span>
          <strong>{latestWhoop?.recoveryScore ? `${Math.round(latestWhoop.recoveryScore)}%` : "--"}</strong>
          <small>0-100% WHOOP scale</small>
        </div>
        <div className="stat-tile">
          <span>Strain</span>
          <strong>{latestWhoop?.strain ? latestWhoop.strain.toFixed(1) : "--"}</strong>
          <small>0-21 WHOOP scale</small>
        </div>
        <div className="stat-tile">
          <span>Sleep</span>
          <strong>{latestWhoop?.sleepPerformance ? `${Math.round(latestWhoop.sleepPerformance)}%` : "--"}</strong>
          <small>Sleep performance</small>
        </div>
        <div className="stat-tile">
          <span>Weight</span>
          <strong>{formatLb(latestWeightKg)}</strong>
          <small>{dailyWeights.length} days, {weights.length} samples stored</small>
        </div>
      </section>

      <section className="content-grid">
        <div className="feature-panel wide">
          <div className="panel-head">
            <div>
              <p className="eyebrow">WHOOP</p>
              <h2>Recovery and strain</h2>
            </div>
            <form action={runWhoopSyncAction}>
              <button type="submit">Backfill WHOOP</button>
            </form>
          </div>
          <WhoopChart points={whoopChartPoints} />
        </div>

        <div className="feature-panel training-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Bodyweight</p>
              <h2>Weight trend</h2>
            </div>
            <span className="metric-chip">{formatLb(latestWeightKg)}</span>
          </div>
          {weightPoints.length > 1 ? (
            <MiniChart points={weightPoints} color="#7aa7ff" valueLabel="Bodyweight" yLabel="lb" zeroBaseline={false} />
          ) : (
            <div className="empty-state compact">
              <strong>Historical weight needs import</strong>
              <span>Use an Apple Health or Renpho CSV export to backfill trend data.</span>
            </div>
          )}
        </div>

        <form className="feature-panel form-stack" action={importWeightCsvAction} encType="multipart/form-data">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Backfill</p>
              <h2>Import weight CSV</h2>
            </div>
          </div>
          <p className="muted">
            Paste rows as <code>date,weight</code> or the full Renpho export with <code>Date</code>, <code>Time</code>, and{" "}
            <code>Weight(lb)</code>. Keep unit set to pounds unless your export is kg.
          </p>
          <label>
            Unit
            <select name="unit" defaultValue="lb">
              <option value="lb">Pounds</option>
              <option value="kg">Kilograms</option>
            </select>
          </label>
          <label>
            CSV file
            <input name="csvFile" type="file" accept=".csv,text/csv" />
          </label>
          <textarea
            name="csv"
            placeholder={"Date, Time, Weight(lb),BMI\n5/26/26,12:17:53 PM,193.4,24.2\n\ndate,weight\n2026-05-20,196.4"}
          />
          <button type="submit">Import weight history</button>
        </form>
      </section>
    </AppFrame>
  );
}
