type WhoopPoint = {
  label: string;
  recovery: number | null;
  strain: number | null;
};

function recoveryColor(value: number | null) {
  if (value == null) return "#6f7782";
  if (value >= 67) return "#20f241";
  if (value >= 34) return "#ffe500";
  return "#ff1744";
}

function shortLabel(label: string) {
  const date = new Date(`${label}T00:00:00.000Z`);
  if (Number.isNaN(+date)) return label.slice(5);
  return date.toLocaleDateString("en-US", { weekday: "short", day: "numeric", timeZone: "UTC" });
}

export function WhoopChart({ points }: { points: WhoopPoint[] }) {
  const width = 760;
  const height = 340;
  const pad = { top: 40, right: 58, bottom: 46, left: 52 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const visible = points.slice(-7);
  const step = plotWidth / Math.max(visible.length - 1, 1);
  const x = (index: number) => pad.left + index * step;
  const strainY = (value: number) => pad.top + plotHeight - (Math.min(Math.max(value, 0), 21) / 21) * plotHeight;
  const recoveryY = (value: number) =>
    pad.top + plotHeight - (Math.min(Math.max(value, 0), 100) / 100) * plotHeight;
  const strainPath = visible
    .map((point, index) =>
      point.strain == null ? "" : `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${strainY(point.strain).toFixed(1)}`,
    )
    .filter(Boolean)
    .join(" ");
  const recoveryPath = visible
    .map((point, index) =>
      point.recovery == null
        ? ""
        : `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${recoveryY(point.recovery).toFixed(1)}`,
    )
    .filter(Boolean)
    .join(" ");

  return (
    <svg className="whoop-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="WHOOP recovery and strain chart">
      <rect x="0" y="0" width={width} height={height} rx="8" fill="transparent" />
      <g className="whoop-legend">
        <circle cx={pad.left} cy="18" r="5" fill="#13a8ff" />
        <text x={pad.left + 10} y="22">Strain, left axis 0-21</text>
        <circle cx={pad.left + 180} cy="18" r="5" fill="#20f241" />
        <text x={pad.left + 190} y="22">Recovery, right axis 0-100%</text>
      </g>

      {[0, 7, 14, 21].map((tick) => (
        <g key={tick}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={strainY(tick)}
            y2={strainY(tick)}
            stroke="currentColor"
            opacity="0.12"
          />
          <text x={pad.left - 18} y={strainY(tick) + 4} textAnchor="end" className="axis-blue">
            {tick}
          </text>
        </g>
      ))}

      {[0, 33, 66, 100].map((tick) => (
        <text key={tick} x={width - pad.right + 18} y={recoveryY(tick) + 4} className={tick >= 67 ? "axis-green" : tick >= 34 ? "axis-yellow" : "axis-red"}>
          {tick}%
        </text>
      ))}

      <rect x={pad.left} y={recoveryY(100)} width={plotWidth} height={recoveryY(67) - recoveryY(100)} fill="#20f241" opacity="0.035" />
      <rect x={pad.left} y={recoveryY(67)} width={plotWidth} height={recoveryY(34) - recoveryY(67)} fill="#ffe500" opacity="0.035" />
      <rect x={pad.left} y={recoveryY(34)} width={plotWidth} height={recoveryY(0) - recoveryY(34)} fill="#ff1744" opacity="0.035" />

      <path d={recoveryPath} fill="none" stroke="#7a828b" strokeWidth="4" opacity="0.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d={strainPath} fill="none" stroke="#118bd3" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />

      {visible.map((point, index) => (
        <g key={`${point.label}-${index}`}>
          {point.recovery == null ? null : (
            <>
              <circle cx={x(index)} cy={recoveryY(point.recovery)} r="8" fill="#20262f" stroke={recoveryColor(point.recovery)} strokeWidth="4" />
              <text x={x(index)} y={recoveryY(point.recovery) - 14} textAnchor="middle" fill={recoveryColor(point.recovery)} className="point-label">
                {Math.round(point.recovery)}%
              </text>
            </>
          )}
          {point.strain == null ? null : (
            <>
              <circle cx={x(index)} cy={strainY(point.strain)} r="7" fill="#20262f" stroke="#13a8ff" strokeWidth="4" />
              <text x={x(index)} y={strainY(point.strain) + 24} textAnchor="middle" fill="#13a8ff" className="point-label">
                {point.strain.toFixed(1)}
              </text>
            </>
          )}
          <text x={x(index)} y={height - 18} textAnchor="middle" className="x-label">
            {shortLabel(point.label)}
          </text>
        </g>
      ))}
    </svg>
  );
}
