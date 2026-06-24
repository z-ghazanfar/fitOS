import { kgToLb, yyyyMmDd } from "@/lib/dates";

type BodyWeightLike = {
  measuredAt: Date;
  weightKg: number;
  leanMassKg?: number | null;
  fatPercent?: number | null;
  source: string;
};

export type DailyWeightPoint = {
  date: string;
  measuredAt: Date;
  weightKg: number;
  weightLb: number;
  leanMassKg: number | null;
  leanMassLb: number | null;
  fatPercent: number | null;
  source: string;
  samples: number;
};

function sourcePriority(source: string) {
  if (source === "hevy_body_measurement") return 4;
  if (source === "body_composition_csv_import") return 3;
  if (source === "renpho_csv_import") return 3;
  if (source === "apple_health_shortcut") return 2;
  if (source === "manual_weight_import") return 1;
  return 0;
}

export function dailyWeightPoints(weights: BodyWeightLike[]) {
  const byDate = new Map<string, DailyWeightPoint>();

  for (const weight of weights) {
    const date = yyyyMmDd(weight.measuredAt);
    const current = byDate.get(date);
    const next = {
      date,
      measuredAt: weight.measuredAt,
      weightKg: weight.weightKg,
      weightLb: kgToLb(weight.weightKg),
      leanMassKg: weight.leanMassKg ?? null,
      leanMassLb: weight.leanMassKg == null ? null : kgToLb(weight.leanMassKg),
      fatPercent: weight.fatPercent ?? null,
      source: weight.source,
      samples: (current?.samples ?? 0) + 1,
    };

    const priority = sourcePriority(weight.source);
    const currentPriority = current ? sourcePriority(current.source) : -1;

    if (!current || priority > currentPriority || (priority === currentPriority && weight.measuredAt > current.measuredAt)) {
      byDate.set(date, next);
    } else {
      current.samples += 1;
    }
  }

  return [...byDate.values()].sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());
}

export function weeklyWeightRateLb(points: DailyWeightPoint[], days = 28) {
  const recent = points.slice(-days);
  if (recent.length < 2) return null;

  const first = recent[0];
  const last = recent.at(-1)!;
  const weeks = (last.measuredAt.getTime() - first.measuredAt.getTime()) / (7 * 24 * 60 * 60 * 1000);
  if (weeks <= 0) return null;

  return (last.weightLb - first.weightLb) / weeks;
}
