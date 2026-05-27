type Point = {
  label: string;
  value: number | null;
  secondary?: number | null;
  detail?: string;
  secondaryDetail?: string;
};

export function MiniChart({
  points,
  goal,
  secondaryGoal,
  color = "#2d7d46",
  secondaryColor = "#2c6f95",
  valueLabel,
  secondaryLabel,
  yLabel,
  secondaryYLabel,
  zeroBaseline = true,
}: {
  points: Point[];
  goal?: number;
  secondaryGoal?: number;
  color?: string;
  secondaryColor?: string;
  valueLabel?: string;
  secondaryLabel?: string;
  yLabel?: string;
  secondaryYLabel?: string;
  zeroBaseline?: boolean;
}) {
  const values = points.flatMap((point) => [point.value, point.secondary]).filter((v): v is number => v != null);
  if (goal != null) values.push(goal);
  if (secondaryGoal != null) values.push(secondaryGoal);
  const rawMin = zeroBaseline ? Math.min(...values, 0) : Math.min(...values);
  const rawMax = Math.max(...values, 1);
  const spread = rawMax - rawMin || Math.max(Math.abs(rawMax) * 0.02, 1);
  const min = zeroBaseline ? Math.max(0, rawMin - spread * 0.08) : rawMin - Math.max(spread * 0.18, 1.2);
  const max = rawMax + spread * 0.08;
  const width = 720;
  const height = 240;
  const pad = 34;
  const step = (width - pad * 2) / Math.max(points.length - 1, 1);
  const y = (value: number) => height - pad - ((value - min) / (max - min || 1)) * (height - pad * 2);
  const x = (index: number) => pad + index * step;
  const path = (selector: (point: Point) => number | null | undefined) =>
    points
      .map((point, index) => {
        const value = selector(point);
        if (value == null) return "";
        return `${index === 0 ? "M" : "L"} ${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
      })
      .filter(Boolean)
      .join(" ");

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={valueLabel ?? "Trend chart"}>
      <rect x="0" y="0" width={width} height={height} fill="transparent" />
      {[0, 1, 2, 3].map((line) => (
        <g key={line}>
          <line
            x1={pad}
            x2={width - pad}
            y1={pad + line * ((height - pad * 2) / 3)}
            y2={pad + line * ((height - pad * 2) / 3)}
            stroke="currentColor"
            opacity="0.12"
          />
          <text x="6" y={pad + line * ((height - pad * 2) / 3) + 4} fill="currentColor" opacity="0.55" fontSize="11">
            {(max - ((max - min) / 3) * line).toFixed(zeroBaseline ? 0 : 1)}
          </text>
        </g>
      ))}
      {valueLabel || secondaryLabel ? (
        <g>
          <circle cx={pad} cy="14" r="4" fill={color} />
          <text x={pad + 9} y="18" fill="currentColor" opacity="0.78" fontSize="12">
            {valueLabel}
          </text>
          {secondaryLabel ? (
            <>
              <circle cx={pad + 130} cy="14" r="4" fill={secondaryColor} />
              <text x={pad + 139} y="18" fill="currentColor" opacity="0.78" fontSize="12">
                {secondaryLabel}
              </text>
            </>
          ) : null}
          {yLabel ? (
            <text x={width - pad - 170} y="18" fill="currentColor" opacity="0.55" fontSize="11">
              Left scale: {yLabel}
              {secondaryYLabel ? ` / ${secondaryYLabel}` : ""}
            </text>
          ) : null}
        </g>
      ) : null}
      {goal != null ? (
        <line x1={pad} x2={width - pad} y1={y(goal)} y2={y(goal)} stroke="#ffb020" strokeDasharray="6 6" />
      ) : null}
      {secondaryGoal != null ? (
        <line
          x1={pad}
          x2={width - pad}
          y1={y(secondaryGoal)}
          y2={y(secondaryGoal)}
          stroke="#2c6f95"
          strokeDasharray="3 7"
        />
      ) : null}
      <path d={path((point) => point.value)} fill="none" stroke={color} strokeWidth="3" />
      <path d={path((point) => point.secondary)} fill="none" stroke={secondaryColor} strokeWidth="3" />
      {points.map((point, index) =>
        point.value == null ? null : (
          <circle key={`${point.label}-${index}`} cx={x(index)} cy={y(point.value)} r="4" fill={color}>
            <title>
              {point.label}: {point.detail ?? `${point.value.toFixed(1)}${yLabel ? ` ${yLabel}` : ""}`}
            </title>
          </circle>
        ),
      )}
      {points.map((point, index) =>
        point.secondary == null ? null : (
          <circle key={`${point.label}-${index}-secondary`} cx={x(index)} cy={y(point.secondary)} r="3.5" fill={secondaryColor}>
            <title>
              {point.label}: {point.secondaryDetail ?? `${point.secondary.toFixed(1)}${secondaryYLabel ? ` ${secondaryYLabel}` : ""}`}
            </title>
          </circle>
        ),
      )}
      {points.length ? (
        <g fill="currentColor" opacity="0.55" fontSize="11">
          <text x={pad} y={height - 5}>
            {points[0]?.label}
          </text>
          <text x={width - pad - 70} y={height - 5}>
            {points.at(-1)?.label}
          </text>
        </g>
      ) : null}
    </svg>
  );
}
