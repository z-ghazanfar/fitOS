import type { CSSProperties, ReactNode } from "react";

type Tone = "neutral" | "good" | "warn" | "bad" | "blue" | "orange";
type Accent = "primary" | "secondary" | "tertiary" | "danger" | "neutral";

export function PageHeader({
  eyebrow,
  title,
  description,
  children,
  variant = "default",
}: {
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
  variant?: "default" | "overview" | "training" | "nutrition" | "recovery";
}) {
  return (
    <header className={`page-header ${variant}`}>
      <div className="page-header-copy">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children ? <div className="page-header-aside">{children}</div> : null}
    </header>
  );
}

export function CommandHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="command-header">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
      </div>
      {children ? <div className="command-header-actions">{children}</div> : null}
    </header>
  );
}

export function MetricCard({
  label,
  value,
  helper,
  tone = "neutral",
  children,
}: {
  label: string;
  value: ReactNode;
  helper?: ReactNode;
  tone?: Tone;
  children?: ReactNode;
}) {
  return (
    <article className={`metric-card ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {children}
      {helper ? <small>{helper}</small> : null}
    </article>
  );
}

export function MetricRing({
  label,
  value,
  goal,
  unit,
  progress,
  accent = "primary",
}: {
  label: string;
  value: ReactNode;
  goal?: ReactNode;
  unit?: string;
  progress: number;
  accent?: Accent;
}) {
  const clamped = Math.min(Math.max(progress, 0), 100);

  return (
    <article className={`ring-card ${accent}`} style={{ "--ring-value": `${clamped}%` } as CSSProperties}>
      <span className="metric-label">{label}</span>
      <div className="metric-ring" aria-label={`${label}: ${clamped.toFixed(0)} percent`}>
        <div className="metric-ring-core">
          <strong>{value}</strong>
          {goal ? <small>/ {goal}</small> : null}
          {unit ? <small>{unit}</small> : null}
        </div>
      </div>
    </article>
  );
}

export function Panel({
  eyebrow,
  title,
  meta,
  children,
  className = "",
}: {
  eyebrow?: string;
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel-card ${className}`}>
      <div className="panel-head">
        <div>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h2>{title}</h2>
        </div>
        {meta ? <div className="panel-meta">{meta}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function SectionHeader({
  icon,
  eyebrow,
  title,
  meta,
}: {
  icon?: string;
  eyebrow?: string;
  title: string;
  meta?: ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h2>
          {icon ? (
            <span className="material-symbols-outlined" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          {title}
        </h2>
      </div>
      {meta ? <div className="panel-meta">{meta}</div> : null}
    </div>
  );
}

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`status-pill ${tone}`}>{children}</span>;
}

export function EmptyState({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  return (
    <div className="empty-state compact">
      <strong>{title}</strong>
      <span>{detail}</span>
      {children ? <div className="empty-state-actions">{children}</div> : null}
    </div>
  );
}

export function ProgressBar({ value, tone = "orange" }: { value: number; tone?: "orange" | "blue" | "green" }) {
  return (
    <div className="progress-track" aria-hidden="true">
      <div className={`progress-fill ${tone}`} style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }} />
    </div>
  );
}

export function MacroBar({
  label,
  value,
  goal,
  tone = "secondary",
}: {
  label: string;
  value: number;
  goal: number;
  tone?: "primary" | "secondary" | "tertiary";
}) {
  const percent = goal > 0 ? (value / goal) * 100 : 0;

  return (
    <div className={`macro-bar ${tone}`}>
      <div>
        <span>{label}</span>
        <b>
          {Math.round(value)}g / {Math.round(goal)}g
        </b>
      </div>
      <ProgressBar tone={tone === "secondary" ? "green" : tone === "tertiary" ? "orange" : "blue"} value={percent} />
    </div>
  );
}
