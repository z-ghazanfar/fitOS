"use client";

import { useId, useMemo, useState } from "react";
import type { CSSProperties } from "react";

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
  goal?: number;
};

const rangeOptions = [
  { label: "1W", days: 7 },
  { label: "1M", days: 30 },
] as const;

function shortDate(label: string) {
  const date = new Date(`${label}T00:00:00.000Z`);
  if (Number.isNaN(+date)) return label;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function formatValue(value: number, series: SeriesConfig) {
  const decimals = series.decimals ?? (Math.abs(value) < 10 ? 1 : 0);
  return `${value.toFixed(decimals)}${series.unit ? ` ${series.unit}` : ""}`;
}

function domainFor(series: SeriesConfig, points: ChartPoint[]) {
  if (series.domain) return series.domain;
  const values = points.map((point) => point.values[series.key]).filter((value): value is number => value != null);
  if (!values.length && series.goal == null) return [0, 1] as [number, number];
  if (series.goal != null) values.push(series.goal);
  const rawMin = series.zeroBaseline === false ? Math.min(...values) : Math.min(...values, 0);
  const rawMax = Math.max(...values, 1);
  const spread = rawMax - rawMin || Math.max(Math.abs(rawMax) * 0.02, 1);
  const pad = series.zeroBaseline === false ? Math.max(spread * 0.2, 1.2) : spread * 0.1;
  return [series.zeroBaseline === false ? rawMin - pad : Math.max(0, rawMin - pad), rawMax + pad] as [number, number];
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
  defaultRangeDays?: 7 | 30;
}) {
  const [rangeDays, setRangeDays] = useState(defaultRangeDays);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const chartId = useId().replace(/:/g, "");
  const visible = useMemo(() => points.slice(-rangeDays), [points, rangeDays]);
  const width = 860;
  const height = 320;
  const pad = { top: 34, right: 28, bottom: 44, left: 54 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const x = (index: number) => pad.left + (index / Math.max(visible.length - 1, 1)) * plotWidth;
  const domains = useMemo(() => new Map(series.map((item) => [item.key, domainFor(item, visible)])), [series, visible]);
  const y = (value: number, item: SeriesConfig) => {
    const [min, max] = domains.get(item.key) ?? [0, 1];
    return pad.top + plotHeight - ((value - min) / (max - min || 1)) * plotHeight;
  };
  const linePath = (item: SeriesConfig) =>
    visible
      .map((point, index) => {
        const value = point.values[item.key];
        if (value == null) return "";
        return `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${y(value, item).toFixed(1)}`;
      })
      .filter(Boolean)
      .join(" ");
  const areaPath = (item: SeriesConfig) => {
    const segments = visible
      .map((point, index) => {
        const value = point.values[item.key];
        if (value == null) return null;
        return { index, x: x(index), y: y(value, item) };
      })
      .filter((point): point is { index: number; x: number; y: number } => Boolean(point));
    if (!segments.length) return "";
    const first = segments[0];
    const last = segments.at(-1)!;
    return `${segments.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ")} L ${last.x.toFixed(1)} ${height - pad.bottom} L ${first.x.toFixed(1)} ${height - pad.bottom} Z`;
  };
  const primary = series[0];
  const primaryDomain = domains.get(primary.key) ?? [0, 1];
  const hovered = hoverIndex == null ? null : visible[hoverIndex];
  const isEmpty = !visible.some((point) => series.some((item) => point.values[item.key] != null));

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
      <div className="chart-stage">
        {isEmpty ? <div className="chart-empty">No data in this range</div> : null}
        <svg
          className="interactive-chart"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={title}
          onMouseLeave={() => setHoverIndex(null)}
          onMouseMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const localX = ((event.clientX - rect.left) / rect.width) * width;
            const index = Math.round(((localX - pad.left) / plotWidth) * Math.max(visible.length - 1, 1));
            setHoverIndex(Math.min(Math.max(index, 0), Math.max(visible.length - 1, 0)));
          }}
        >
          <defs>
            {series.map((item) => (
              <linearGradient key={item.key} id={`area-${chartId}-${item.key}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={item.color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={item.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          <rect x="0" y="0" width={width} height={height} rx="18" fill="transparent" />
          {[0, 1, 2, 3].map((tick) => {
            const value = primaryDomain[1] - ((primaryDomain[1] - primaryDomain[0]) / 3) * tick;
            const yy = pad.top + (plotHeight / 3) * tick;
            return (
              <g key={tick}>
                <line x1={pad.left} x2={width - pad.right} y1={yy} y2={yy} className="chart-grid-line" />
                <text x={pad.left - 12} y={yy + 4} textAnchor="end" className="chart-axis-label">
                  {value.toFixed(primary.zeroBaseline === false ? 1 : 0)}
                </text>
              </g>
            );
          })}
          {visible.length ? (
            <g className="chart-x-labels">
              <text x={pad.left} y={height - 12} textAnchor="start">{shortDate(visible[0].label)}</text>
              <text x={width - pad.right} y={height - 12} textAnchor="end">{shortDate(visible.at(-1)!.label)}</text>
            </g>
          ) : null}
          {series.map((item, index) => (
            <g key={item.key}>
              {index === 0 ? <path d={areaPath(item)} fill={`url(#area-${chartId}-${item.key})`} /> : null}
              {item.goal == null ? null : (
                <line x1={pad.left} x2={width - pad.right} y1={y(item.goal, item)} y2={y(item.goal, item)} className="goal-line" />
              )}
              <path d={linePath(item)} fill="none" stroke={item.color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          ))}
          {visible.map((point, pointIndex) =>
            series.map((item) => {
              const value = point.values[item.key];
              if (value == null) return null;
              return (
                <circle
                  key={`${point.label}-${item.key}`}
                  cx={x(pointIndex)}
                  cy={y(value, item)}
                  r={hoverIndex === pointIndex ? 6 : 4}
                  fill="#111821"
                  stroke={item.color}
                  strokeWidth={hoverIndex === pointIndex ? 4 : 3}
                />
              );
            }),
          )}
          {hovered ? (
            <line x1={x(hoverIndex ?? 0)} x2={x(hoverIndex ?? 0)} y1={pad.top} y2={height - pad.bottom} className="hover-line" />
          ) : null}
        </svg>
        {hovered ? (
          <div className="chart-tooltip">
            <b>{shortDate(hovered.label)}</b>
            {series.map((item) => {
              const value = hovered.values[item.key];
              if (value == null) return null;
              return (
                <span key={item.key} style={{ "--series-color": item.color } as CSSProperties}>
                  {item.label}: {formatValue(value, item)}
                </span>
              );
            })}
            {hovered.detail ? <small>{hovered.detail}</small> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
