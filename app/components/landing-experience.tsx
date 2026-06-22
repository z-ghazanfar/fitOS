"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, MouseEvent } from "react";

function useHasMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

const modules = [
  {
    id: "fuel",
    eyebrow: "Nutrition",
    title: "Food logging that becomes coachable data.",
    metric: "147g",
    metricLabel: "avg protein",
    accent: "var(--landing-green)",
    copy: "Estimate meals in chat, confirm the daily total, and let FitOS compare calories, protein, bodyweight, and training together.",
    coach: "Protein is 31g under target, but weight is stable and recovery is green. Add a lean meal before bed — no calorie panic needed.",
    stream: ["2,724 kcal avg", "27/30 logged", "protein ↑", "goal −4%"],
  },
  {
    id: "lift",
    eyebrow: "Training",
    title: "Progression calls from your actual sets.",
    metric: "135 lb",
    metricLabel: "next target",
    accent: "var(--landing-blue)",
    copy: "Sync Hevy when available, or start with nutrition-only. FitOS turns frequency, load, reps, and exposure into clear next-session targets.",
    coach: "Hold lat pulldown at 135 lb and push the top set into 10–12 reps. Trend is positive — no deload signal yet.",
    stream: ["Pull 1 ready", "5 targets", "volume +8%", "no gaps"],
  },
  {
    id: "recover",
    eyebrow: "Recovery",
    title: "Wearable context without wearable lock-in.",
    metric: "81%",
    metricLabel: "recovery",
    accent: "var(--landing-bronze)",
    copy: "WHOOP, Apple Health, future Oura/Garmin paths, or no wearable at all. The UI adapts to whatever setup each person actually uses.",
    coach: "Recovery is high with manageable strain. Good day to push the first compound movement — keep accessories honest.",
    stream: ["HRV 155ms", "strain 11.0", "sleep 73%", "197.0 lb"],
  },
  {
    id: "coach",
    eyebrow: "GPT OAuth",
    title: "One shared coach, private per-user data.",
    metric: "OAuth",
    metricLabel: "user-isolated",
    accent: "var(--landing-red)",
    copy: "The shared Custom GPT signs each invited user into FitOS, then resolves every action to the correct account and enabled modules.",
    coach: "I can answer from your nutrition and coach profile. Training and recovery modules stay quiet until you connect those sources.",
    stream: ["nutrition:read", "coach:read", "sync:run", "no static keys"],
  },
] as const;

const brandLogos = [
  {
    name: "WHOOP",
    color: "#0099E8",
    icon: (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <polyline points="1,9 4,9 5.5,5.5 7,12.5 8.5,9 10,9 11,6.5 12.5,11.5 14,9 17,9"
          stroke="#0099E8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    name: "Apple Health",
    color: "#FF3B30",
    icon: (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M9 15C9 15 2.5 10.8 2.5 6.5C2.5 4.3 4.1 2.7 6 2.7C7.3 2.7 8.4 3.4 9 4.3C9.6 3.4 10.7 2.7 12 2.7C13.9 2.7 15.5 4.3 15.5 6.5C15.5 10.8 9 15 9 15Z"
          fill="#FF3B30" />
      </svg>
    ),
  },
  {
    name: "Hevy",
    color: "#FF6B35",
    icon: (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <rect x="1.5" y="5.5" width="2.5" height="7" rx="1.2" fill="#FF6B35" />
        <rect x="14" y="5.5" width="2.5" height="7" rx="1.2" fill="#FF6B35" />
        <rect x="3.5" y="7" width="3.5" height="4" rx="0.8" fill="#FF6B35" />
        <rect x="11" y="7" width="3.5" height="4" rx="0.8" fill="#FF6B35" />
        <rect x="6.5" y="8" width="5" height="2" fill="#FF6B35" />
      </svg>
    ),
  },
  {
    name: "Oura",
    color: "#C8A96E",
    icon: (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <circle cx="9" cy="9" r="6" stroke="#C8A96E" strokeWidth="2.5" />
        <circle cx="9" cy="9" r="2" fill="#C8A96E" opacity="0.5" />
      </svg>
    ),
  },
  {
    name: "Garmin",
    color: "#006AC9",
    icon: (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M9 2L15.5 14.5H9H2.5L9 2Z" stroke="#006AC9" strokeWidth="1.5" strokeLinejoin="round" fill="none" />
        <path d="M9 6L12.5 13H9V6Z" fill="#006AC9" />
      </svg>
    ),
  },
  {
    name: "ChatGPT",
    color: "#10A37F",
    icon: (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <circle cx="9" cy="9" r="7" stroke="#10A37F" strokeWidth="1.5" />
        <path d="M9 5V9L12 11" stroke="#10A37F" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="9" cy="9" r="1.5" fill="#10A37F" />
      </svg>
    ),
  },
] as const;

export function LandingExperience() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [pointer, setPointer] = useState({ x: 52, y: 42 });
  const active = modules[activeIndex];

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % modules.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, []);

  const weekBars = useMemo(() => [44, 68, 51, 88, 76, 39, 63, 94, 58, 72, 47, 84], [active.id]);

  function handlePointerMove(event: MouseEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    setPointer({
      x: ((event.clientX - bounds.left) / bounds.width) * 100,
      y: ((event.clientY - bounds.top) / bounds.height) * 100,
    });
  }

  return (
    <main
      className="marketing-page"
      onMouseMove={handlePointerMove}
      style={{ "--mx": `${pointer.x}%`, "--my": `${pointer.y}%`, "--active-accent": active.accent } as CSSProperties}
    >
      <div className="marketing-noise" aria-hidden="true" />
      <nav className="marketing-nav" aria-label="FitOS landing navigation">
        <Link href="/" className="marketing-brand">FitOS</Link>
        <div>
          <a href="#system">System</a>
          <a href="#modules">Modules</a>
          <a href="#setup">Setup</a>
        </div>
        <Link href="/login" className="marketing-login">Sign in</Link>
      </nav>

      <section className="marketing-hero">
        <div className="hero-copy">
          <div className="marketing-badge" aria-hidden="true">
            <span className="marketing-badge-dot" />
            <span>Private coaching intelligence</span>
          </div>
          <h1>Make the next fitness decision <em>obvious.</em></h1>
          <p>
            FitOS connects nutrition, lifting, recovery, and a shared GPT into one coaching layer.
            Each person only sees the modules and data sources they actually use.
          </p>
          <div className="marketing-actions">
            <Link href="/signup" className="marketing-cta">Start your next phase</Link>
            <Link href="/login" className="marketing-secondary">Open my FitOS</Link>
          </div>
        </div>

        <aside className="product-lab" aria-label="Interactive FitOS product preview">
          <div className="lab-chrome">
            <div className="lab-chrome-dots" aria-hidden="true">
              <i /><i /><i />
            </div>
            <span className="lab-chrome-title">fitos.app — {active.eyebrow}</span>
            <span className="lab-chrome-status">live</span>
          </div>
          <div className="lab-inner">
            <div className="lab-header">
              <span>Live read</span>
              <b>{active.eyebrow}</b>
            </div>
            <div className="lab-grid" key={activeIndex}>
              <section className="lab-primary">
                <div>
                  <p>{active.eyebrow}</p>
                  <h2>{active.title}</h2>
                </div>
                <div className="lab-metric" style={{ "--metric-color": active.accent } as CSSProperties}>
                  <strong>{active.metric}</strong>
                  <span>{active.metricLabel}</span>
                </div>
              </section>

              <section className="lab-chart" aria-hidden="true">
                {weekBars.map((height, index) => (
                  <i key={`${active.id}-${index}`} style={{ "--h": `${height}%`, "--delay": `${index * 60}ms` } as CSSProperties} />
                ))}
              </section>

              <section className="lab-coach">
                <span>Coach read</span>
                <p>{active.coach}</p>
                <div className="lab-stream" aria-hidden="true">
                  {active.stream.map((tag) => (
                    <span key={tag} className="lab-stream-tag">{tag}</span>
                  ))}
                </div>
              </section>
            </div>
            <div className="module-switcher" role="tablist" aria-label="Preview module">
              {modules.map((module, index) => (
                <button
                  aria-selected={index === activeIndex}
                  className={index === activeIndex ? "active" : ""}
                  key={module.id}
                  onClick={() => setActiveIndex(index)}
                  role="tab"
                  type="button"
                >
                  {module.eyebrow}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </section>

      <div className="marketing-divider" aria-hidden="true" />

      <section id="system" className="marketing-section operating-strip">
        <p>FitOS is not another tracker. It is the layer that turns trackers into <em>decisions.</em></p>
        <div className="data-rail" aria-hidden="true">
          {[...brandLogos, ...brandLogos, ...brandLogos, ...brandLogos].map((logo, index) => (
            <span key={`${logo.name}-${index}`} className="logo-pill" style={{ "--logo-color": logo.color } as CSSProperties}>
              {logo.icon}
              <b>{logo.name}</b>
            </span>
          ))}
        </div>
      </section>

      <div className="marketing-divider" aria-hidden="true" />

      <section id="modules" className="marketing-section module-story">
        <div className="section-copy">
          <p className="marketing-kicker">Adaptive modules</p>
          <h2>Invite friends without forcing them into your exact stack.</h2>
        </div>
        <div className="module-story-grid">
          {modules.map((module, index) => (
            <article
              className={index === activeIndex ? "active" : ""}
              key={module.id}
              onMouseEnter={() => setActiveIndex(index)}
              style={{ "--module-accent": module.accent } as CSSProperties}
            >
              <span>{module.eyebrow}</span>
              <h3>{module.title}</h3>
              <p>{module.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <div className="marketing-divider" aria-hidden="true" />

      <section id="setup" className="marketing-section setup-runway">
        <div>
          <p className="marketing-kicker">Onboarding path</p>
          <h2>Nutrition-only today. Full performance stack when you are ready.</h2>
          <p>
            FitOS starts with food logging and coaching, then adds Hevy, WHOOP, Apple Health, Oura, or Garmin as your setup evolves. No forced migrations.
          </p>
          <Link href="/signup" className="marketing-cta">Build my FitOS</Link>
        </div>
        <div className="runway-steps">
          {["Choose modules", "Connect sources", "Authorize GPT", "Ask better questions"].map((step, index) => (
            <div key={step}>
              <b>{String(index + 1).padStart(2, "0")}</b>
              <span>{step}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="marketing-final">
        <p className="marketing-kicker">For serious lifters and practical coaching</p>
        <h2>Bring the data you already have. Leave with the move you should make next.</h2>
        <Link href="/signup" className="marketing-cta">Start your next phase</Link>
      </section>
    </main>
  );
}
