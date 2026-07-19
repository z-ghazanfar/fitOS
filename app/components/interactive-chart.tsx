"use client";

import { useId, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { displayDate } from "@/lib/dates";

type ChartPoint = {
  label: string;
  values: Record<string, number | null>;
  detail?: string;
};

type SeriesConfig = {
  key: string;
  label: string;
  color: string;
  unit?: string;
  decimals?: number;
  zeroBaseline?: boolean;
  domain?: [number, number];
  yAxisStep?: number;
  yAxisDecimals?: number;
  goal?: number;
  kind?: "area" | "line" | "bar";
};

type ChartDatum = {
  label: string;
  detail?: string;
  [key: string]: string | number | null | undefined;
};

type TooltipPayload = {
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  payload?: ChartDatum;
};

const rangeOptions = [
  { label: "1W", days: 7 },
  { label: "1M", days: 30 },
  { label: "90D", days: 90 },
] as const;

function shortDate(label: string) {
  return displayDate(label);
}

function formatValue(value: number, series: SeriesConfig) {
  const decimals = series.decimals ?? (Math.abs(value) < 10 ? 1 : 0);
  return `${value.toFixed(decimals)}${series.unit ? ` ${series.unit}` : ""}`;
}

function averageValue(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function domainFor(series: SeriesConfig, points: ChartPoint[]) {
  if (series.domain) return series.domain;
  const values = points.map((point) => point.values[series.key]).filter((value): value is number => value != null);
  if (!values.length && series.goal == null) return [0, 1] as [number, number];
  if (series.goal != null) values.push(series.goal);
  if (series.yAxisStep) {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const step = series.yAxisStep;
    return [Math.floor(min / step) * step, Math.ceil(max / step) * step] as [number, number];
  }
  const rawMin = series.zeroBaseline === false ? Math.min(...values) : Math.min(...values, 0);
  const rawMax = Math.max(...values, 1);
  const spread = rawMax - rawMin || Math.max(Math.abs(rawMax) * 0.02, 1);
  const pad = series.zeroBaseline === false ? Math.max(spread * 0.2, 1.2) : spread * 0.1;
  return [series.zeroBaseline === false ? rawMin - pad : Math.max(0, rawMin - pad), rawMax + pad] as [number, number];
}

function CustomTooltip({
  active,
  payload,
  label,
  series,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string;
  series: SeriesConfig[];
}) {
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload;
  const seriesByKey = new Map(series.map((item) => [item.key, item]));

  return (
    <div className="chart-tooltip recharts-tooltip">
      <b>{label ? shortDate(label) : "--"}</b>
      {payload.map((item) => {
        const key = String(item.dataKey ?? "");
        const config = seriesByKey.get(key);
        const value = typeof item.value === "number" ? item.value : Number(item.value);
        if (!config || !Number.isFinite(value)) return null;
        return (
          <span key={key} style={{ "--series-color": config.color } as CSSProperties}>
            {config.label}: {formatValue(value, config)}
          </span>
        );
      })}
      {point?.detail ? <small>{point.detail}</small> : null}
    </div>
  );
}

export function InteractiveChart({
  points,
  series,
  title,
  defaultRangeDays = 30,
}: {
  points: ChartPoint[];
  series: SeriesConfig[];
  title: string;
  defaultRangeDays?: 7 | 30 | 90;
}) {
  const [rangeDays, setRangeDays] = useState(defaultRangeDays);
  const chartId = useId().replace(/:/g, "");
  const visiblePoints = useMemo(() => points.slice(-rangeDays), [points, rangeDays]);
  const data = useMemo(
    () =>
      visiblePoints.map((point) => ({
        label: point.label,
        detail: point.detail,
        ...point.values,
      })),
    [visiblePoints],
  );
  const domains = useMemo(() => new Map(series.map((item) => [item.key, domainFor(item, visiblePoints)])), [series, visiblePoints]);
  const isEmpty = !visiblePoints.some((point) => series.some((item) => point.values[item.key] != null));

  return (
    <div className="interactive-chart-card">
      <div className="chart-toolbar">
        <div className="chart-legend" aria-label={`${title} legend`}>
          {series.map((item) => (
            <span key={item.key} style={{ "--series-color": item.color } as CSSProperties}>
              {item.label}
            </span>
          ))}
        </div>
        <div className="range-toggle" aria-label={`${title} range`}>
          {rangeOptions.map((option) => (
            <button
              key={option.days}
              className={rangeDays === option.days ? "active" : ""}
              type="button"
              onClick={() => setRangeDays(option.days)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="chart-stage polished-chart" role="img" aria-label={title}>
        {isEmpty ? <div className="chart-empty">No data in this range</div> : null}
        <ResponsiveContainer width="100%" height={320}>
          <ComposedChart data={data} margin={{ top: 16, right: 10, bottom: 8, left: 2 }}>
            <defs>
              {series.map((item) => (
                <linearGradient key={item.key} id={`area-${chartId}-${item.key}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={item.color} stopOpacity="0.34" />
                  <stop offset="74%" stopColor={item.color} stopOpacity="0.06" />
                  <stop offset="100%" stopColor={item.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,0.075)" strokeDasharray="3 9" vertical={false} />
            <XAxis
              dataKey="label"
              tickFormatter={shortDate}
              axisLine={false}
              tickLine={false}
              minTickGap={28}
              tick={{ fill: "rgba(232,231,234,0.46)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            />
            {series.map((item, index) => (
              <YAxis
                key={item.key}
                yAxisId={item.key}
                orientation={index % 2 === 0 ? "left" : "right"}
                hide={index !== 0}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "rgba(232,231,234,0.46)", fontSize: 11, fontFamily: "JetBrains Mono" }}
                domain={domains.get(item.key) ?? [0, 1]}
                tickFormatter={(value) => formatValue(Number(value), { ...item, decimals: item.yAxisDecimals ?? item.decimals, unit: undefined })}
                allowDecimals={item.yAxisDecimals !== 0}
              />
            ))}
            <Tooltip
              content={<CustomTooltip series={series} />}
              cursor={{ stroke: "rgba(180,197,255,0.28)", strokeWidth: 1 }}
              wrapperStyle={{ outline: "none" }}
              offset={14}
            />
            {series.map((item, index) =>
              item.goal == null ? null : (
                <ReferenceLine
                  key={`${item.key}-goal`}
                  y={item.goal}
                  yAxisId={item.key}
                  stroke={index === 0 ? "rgba(255,185,95,0.82)" : item.color}
                  strokeDasharray="6 8"
                  strokeWidth={1.4}
                />
              ),
            )}
            {series.map((item, index) => {
              const kind = item.kind ?? (index === 0 ? "area" : "line");
              if (kind === "bar") {
                return (
                  <Bar
                    key={item.key}
                    yAxisId={item.key}
                    dataKey={item.key}
                    fill={item.color}
                    fillOpacity={0.46}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                    isAnimationActive={false}
                  />
                );
              }
              if (kind === "line") {
                return (
                  <Line
                    key={item.key}
                    yAxisId={item.key}
                    type="monotone"
                    dataKey={item.key}
                    stroke={item.color}
                    strokeWidth={2.4}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, fill: "#09090b" }}
                    connectNulls
                    isAnimationActive={false}
                  />
                );
              }
              return (
                <Area
                  key={item.key}
                  yAxisId={item.key}
                  type="monotone"
                  dataKey={item.key}
                  stroke={item.color}
                  strokeWidth={2.4}
                  fill={`url(#area-${chartId}-${item.key})`}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2, fill: "#09090b" }}
                  connectNulls
                  isAnimationActive={false}
                />
              );
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function NutritionDensityChart({
  points,
  calorieGoal,
  proteinGoal,
  title = "Nutrition density",
  defaultRangeDays = 30,
  showRangeToggle = false,
  excludeCurrentDayFromSummary = false,
}: {
  points: ChartPoint[];
  calorieGoal: number;
  proteinGoal?: number;
  title?: string;
  defaultRangeDays?: 7 | 30 | 90;
  showRangeToggle?: boolean;
  excludeCurrentDayFromSummary?: boolean;
}) {
  const [rangeDays, setRangeDays] = useState(defaultRangeDays);
  const visiblePointCount = excludeCurrentDayFromSummary ? rangeDays + 1 : rangeDays;
  const visiblePoints = useMemo(() => points.slice(-visiblePointCount), [points, visiblePointCount]);
  const summaryPoints = useMemo(
    () => (excludeCurrentDayFromSummary ? visiblePoints.slice(0, -1) : visiblePoints),
    [excludeCurrentDayFromSummary, visiblePoints],
  );
  const summary = useMemo(() => {
    const calorieValues = summaryPoints.map((point) => point.values.calories).filter((value): value is number => value != null);
    const proteinValues = summaryPoints.map((point) => point.values.protein).filter((value): value is number => value != null);
    const loggedDays = summaryPoints.filter((point) => point.values.calories != null || point.values.protein != null).length;
    const averageCalories = averageValue(calorieValues);
    const averageProtein = averageValue(proteinValues);

    return {
      loggedDays,
      totalDays: summaryPoints.length,
      averageCalories,
      averageProtein,
    };
  }, [summaryPoints]);
  const data = useMemo(
    () =>
      visiblePoints.map((point) => ({
        label: point.label,
        detail: point.detail,
        calories: point.values.calories,
        protein: point.values.protein,
      })),
    [visiblePoints],
  );
  const isEmpty = !data.some((point) => point.calories != null || point.protein != null);

  return (
    <div className="interactive-chart-card">
      <div className="chart-toolbar">
        <div className="chart-legend" aria-label={`${title} legend`}>
          <span style={{ "--series-color": "#b4c5ff" } as CSSProperties}>Calories</span>
          <span style={{ "--series-color": "#4edea3" } as CSSProperties}>Protein</span>
        </div>
        {showRangeToggle ? (
          <div className="range-toggle" aria-label={`${title} range`}>
            {rangeOptions.map((option) => (
              <button
                key={option.days}
                className={rangeDays === option.days ? "active" : ""}
                type="button"
                onClick={() => setRangeDays(option.days)}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="nutrition-range-summary" aria-label={`${title} averages`}>
        <div>
          <span>Avg Calories</span>
          <strong>{summary.averageCalories == null ? "--" : `${Math.round(summary.averageCalories).toLocaleString()} kcal`}</strong>
        </div>
        <div>
          <span>Avg Protein</span>
          <strong>{summary.averageProtein == null ? "--" : `${Math.round(summary.averageProtein)}g`}</strong>
        </div>
        <div>
          <span>Logged Days</span>
          <strong>
            {summary.loggedDays}/{summary.totalDays}
          </strong>
          <small>{excludeCurrentDayFromSummary ? "Completed days" : "Days in selected range"}</small>
        </div>
      </div>
      <div className="chart-stage polished-chart nutrition-density-chart" role="img" aria-label={title}>
        {isEmpty ? <div className="chart-empty">No nutrition data in this range</div> : null}
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={data} barCategoryGap="12%" barGap={4} margin={{ top: 14, right: 12, bottom: 8, left: 2 }}>
            <defs>
              <linearGradient id="nutrition-calories" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#b4c5ff" stopOpacity="0.62" />
                <stop offset="100%" stopColor="#b4c5ff" stopOpacity="0.12" />
              </linearGradient>
              <linearGradient id="nutrition-protein" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#4edea3" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#4edea3" stopOpacity="0.14" />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,0.075)" strokeDasharray="3 9" vertical={false} />
            <XAxis
              dataKey="label"
              tickFormatter={shortDate}
              axisLine={false}
              tickLine={false}
              minTickGap={42}
              tick={{ fill: "rgba(232,231,234,0.46)", fontSize: 11, fontFamily: "JetBrains Mono" }}
            />
            <YAxis
              yAxisId="calories"
              axisLine={false}
              tickLine={false}
              domain={[0, Math.max(calorieGoal * 1.25, 1)]}
              tick={{ fill: "rgba(232,231,234,0.46)", fontSize: 11, fontFamily: "JetBrains Mono" }}
              allowDecimals={false}
            />
            <YAxis
              yAxisId="protein"
              orientation="right"
              axisLine={false}
              tickLine={false}
              domain={[0, Math.max((proteinGoal ?? 1) * 1.35, 1)]}
              tick={{ fill: "rgba(78,222,163,0.72)", fontSize: 11, fontFamily: "JetBrains Mono" }}
              tickFormatter={(value) => `${Math.round(Number(value))}g`}
              allowDecimals={false}
              width={46}
            />
            <Tooltip
              content={
                <CustomTooltip
                  series={[
                    { key: "calories", label: "Calories", color: "#b4c5ff", unit: "kcal" },
                    { key: "protein", label: "Protein", color: "#4edea3", unit: "g" },
                  ]}
                />
              }
              cursor={{ fill: "rgba(180,197,255,0.08)" }}
              wrapperStyle={{ outline: "none" }}
              offset={14}
            />
            <ReferenceLine y={calorieGoal} yAxisId="calories" stroke="rgba(180,197,255,0.42)" strokeDasharray="6 8" strokeWidth={1.2} />
            {proteinGoal ? (
              <ReferenceLine y={proteinGoal} yAxisId="protein" stroke="rgba(78,222,163,0.5)" strokeDasharray="6 8" strokeWidth={1.2} />
            ) : null}
            <Bar yAxisId="calories" dataKey="calories" fill="url(#nutrition-calories)" radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />
            <Bar
              yAxisId="protein"
              dataKey="protein"
              fill="url(#nutrition-protein)"
              radius={[4, 4, 0, 0]}
              maxBarSize={30}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
