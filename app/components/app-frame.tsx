import Link from "next/link";
import { logout } from "@/app/actions";
import { AutoSyncOnOpen } from "@/app/components/auto-sync-on-open";

const navItems = [
  { href: "/", label: "Overview", key: "overview", icon: "dashboard" },
  { href: "/training", label: "Training", key: "training", icon: "fitness_center" },
  { href: "/nutrition", label: "Nutrition", key: "nutrition", icon: "restaurant" },
  { href: "/recovery", label: "Recovery", key: "recovery", icon: "monitor_heart" },
  { href: "/settings", label: "Settings", key: "settings", icon: "settings" },
];

export function AppFrame({ active, children }: { active: string; children: React.ReactNode }) {
  const activeItem = navItems.find((item) => item.key === active);

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link className="brand-lockup" href="/" aria-label="FitOS overview">
          <span>
            <b>FitOS</b>
            <small>Elite Performance</small>
          </span>
        </Link>
        <nav className="side-nav" aria-label="Primary navigation">
          {navItems.map((item) => (
            <Link className={active === item.key ? "active" : ""} href={item.href} key={item.key}>
              <span className="material-symbols-outlined" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="side-footer">
          <div className="sync-status">
            <span className="material-symbols-outlined" aria-hidden="true">
              sync
            </span>
            <span>Sync Status</span>
          </div>
          <form action={logout}>
            <button className="nav-button" type="submit">
              Logout
            </button>
          </form>
        </div>
      </aside>
      <section className="main-surface">
        <AutoSyncOnOpen />
        <header className="mobile-topbar">
          <Link href="/" className="mobile-brand" aria-label="FitOS overview">
            FitOS
          </Link>
          <span>{activeItem?.label ?? "Command"}</span>
        </header>
        {children}
      </section>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <Link className={active === item.key ? "active" : ""} href={item.href} key={item.key}>
            <span className="material-symbols-outlined" aria-hidden="true">
              {item.icon}
            </span>
            {item.label}
          </Link>
        ))}
      </nav>
    </main>
  );
}
