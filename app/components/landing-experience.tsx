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
    title: "Know exactly what your food is doing for you.",
    metric: "147g",
    metricLabel: "avg protein",
    accent: "var(--landing-green)",
    copy: "Log meals by describing them in plain language. FitOS tracks your calories, protein, and trends — then tells you whether your food is actually supporting your training or quietly working against it.",
    coach: "Protein is 31g under target, but your weight's stable and recovery is green. Add a lean meal before bed — no need to panic on calories.",
    stream: ["2,724 kcal avg", "27/30 logged", "protein ↑", "goal −4%"],
  },
  {
    id: "lift",
    eyebrow: "Training",
    title: "Know what to lift before you walk in the gym.",
    metric: "135 lb",
    metricLabel: "next target",
    accent: "var(--landing-blue)",
    copy: "Track your workouts and get clear progression targets for every session. FitOS analyzes your volume, frequency, and load to tell you exactly when to push harder — and when to hold.",
    coach: "Hold lat pulldown at 135 lb and push your top set into 10–12 reps. Trend is positive — no deload signal yet.",
    stream: ["Pull 1 ready", "5 targets", "volume +8%", "no gaps"],
  },
  {
    id: "recover",
    eyebrow: "Recovery",
    title: "Finally understand what your recovery score means.",
    metric: "81%",
    metricLabel: "recovery score",
    accent: "var(--landing-bronze)",
    copy: "Connect WHOOP, Apple Health, Oura, or Garmin — or skip the wearable entirely. FitOS reads your recovery data and translates it into a training recommendation you can actually use.",
    coach: "Recovery is high with manageable strain. Today's a green light for your first compound — keep accessories honest and call it there.",
    stream: ["HRV 155ms", "strain 11.0", "sleep 73%", "ready to train"],
  },
  {
    id: "coach",
    eyebrow: "Daily coach",
    title: "Ask anything. Get answers from your own numbers.",
    metric: "Ask",
    metricLabel: "your AI coach",
    accent: "var(--landing-red)",
    copy: "FitOS knows your nutrition, training history, and recovery — so when you ask 'should I train today?' or 'am I eating enough?', you get a real answer based on your actual data, not a generic template.",
    coach: "Recovery's strong and yesterday's session was moderate. You're ready to train — lead with your heavy compound, keep the session under 60 minutes.",
    stream: ["ready to train", "PR window open", "energy high", "sleep 73%"],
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
          <a href="#system">How it works</a>
          <a href="#modules">Features</a>
          <a href="#setup">Get started</a>
        </div>
        <Link href="/login" className="marketing-login">Sign in</Link>
      </nav>

      <section className="marketing-hero">
        <div className="hero-copy">
          <div className="marketing-badge" aria-hidden="true">
            <span className="marketing-badge-dot" />
            <span>AI fitness coaching</span>
          </div>
          <h1>Stop guessing. Start knowing <em>exactly</em> what to do next.</h1>
          <p>
            FitOS is an AI coach that reads your nutrition, training, and recovery data
            — then tells you the one move that actually matters today. Not a generic plan. Your plan.
          </p>
          <div className="marketing-actions">
            <Link href="/signup" className="marketing-cta">Get my AI coach</Link>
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
        <p>Your data is already telling you what to do. FitOS is the AI that <em>translates it.</em></p>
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
          <p className="marketing-kicker">What FitOS coaches you on</p>
          <h2>Coaching that fits your actual setup, not a template.</h2>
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
          <p className="marketing-kicker">Getting started</p>
          <h2>Start simple. Build your stack as you go.</h2>
          <p>
            FitOS works with whatever you already track. Start with food logging today — add workout tracking or connect your wearable when you're ready. No all-or-nothing setup required.
          </p>
          <Link href="/signup" className="marketing-cta">Start for free</Link>
        </div>
        <div className="runway-steps">
          {["Log your first meal", "Track your workouts", "Connect your wearable", "Ask your AI coach"].map((step, index) => (
            <div key={step}>
              <b>{String(index + 1).padStart(2, "0")}</b>
              <span>{step}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="marketing-final">
        <p className="marketing-kicker">For athletes who want real answers</p>
        <h2>Your next move is already in your data. FitOS finds it.</h2>
        <Link href="/signup" className="marketing-cta">Get my AI coach</Link>
      </section>
    </main>
  );
}
