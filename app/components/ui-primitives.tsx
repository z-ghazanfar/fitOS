import type { ReactNode } from "react";

type Tone = "neutral" | "good" | "warn" | "bad" | "blue" | "orange";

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

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`status-pill ${tone}`}>{children}</span>;
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty-state compact">
      <strong>{title}</strong>
      <span>{detail}</span>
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
