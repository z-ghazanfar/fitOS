import Link from "next/link";
import { logout } from "@/app/actions";
import { AutoSyncOnOpen } from "@/app/components/auto-sync-on-open";

const navItems = [
  { href: "/", label: "Overview", key: "overview", short: "OS" },
  { href: "/training", label: "Training", key: "training", short: "TR" },
  { href: "/nutrition", label: "Nutrition", key: "nutrition", short: "NT" },
  { href: "/recovery", label: "Recovery", key: "recovery", short: "RC" },
];

export function AppFrame({ active, children }: { active: string; children: React.ReactNode }) {
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link className="brand-lockup" href="/" aria-label="FitOS overview">
          <span className="app-mark">F</span>
          <span>
            <b>FitOS</b>
            <small>Fitness command center</small>
          </span>
        </Link>
        <nav className="side-nav" aria-label="Primary navigation">
          {navItems.map((item) => (
            <Link className={active === item.key ? "active" : ""} href={item.href} key={item.key}>
              <span>{item.short}</span>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="side-footer">
          <Link className={active === "settings" ? "active" : ""} href="/settings">
            Settings
          </Link>
          <form action={logout}>
            <button className="nav-button" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <section className="main-surface">
        <AutoSyncOnOpen />
        {children}
      </section>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <Link className={active === item.key ? "active" : ""} href={item.href} key={item.key}>
            <span>{item.short}</span>
            {item.label}
          </Link>
        ))}
      </nav>
    </main>
  );
}
