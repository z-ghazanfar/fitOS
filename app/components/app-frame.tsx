import Link from "next/link";
import { logout } from "@/app/actions";
import { ConnectedSourcesAutoSync } from "@/app/components/connected-sources-auto-sync";
import { SyncStatusButton } from "@/app/components/sync-status-button";
import { getSessionUser } from "@/lib/auth/session";

const navItems = [
  { href: "/", label: "Overview", key: "overview", icon: "dashboard" },
  { href: "/training", label: "Training", key: "training", icon: "fitness_center" },
  { href: "/nutrition", label: "Nutrition", key: "nutrition", icon: "restaurant" },
  { href: "/recovery", label: "Recovery", key: "recovery", icon: "monitor_heart" },
  { href: "/settings", label: "Settings", key: "settings", icon: "settings" },
];

function isNavItemEnabled(item: (typeof navItems)[number], modules: Set<string>) {
  if (item.key === "nutrition") return modules.has("nutrition");
  if (item.key === "training") return modules.has("training") || modules.has("hevy") || modules.has("manual_training");
  if (item.key === "recovery") {
    return modules.has("recovery") || modules.has("whoop") || modules.has("apple_health") || modules.has("oura") || modules.has("garmin");
  }
  return true;
}

export async function AppFrame({ active, children }: { active: string; children: React.ReactNode }) {
  const user = await getSessionUser();
  const modules = new Set(user?.enabledModules ?? ["nutrition", "training", "recovery"]);
  const visibleNavItems = navItems.filter((item) => isNavItemEnabled(item, modules));
  const activeItem = navItems.find((item) => item.key === active);

  return (
    <main className="app-shell">
      <ConnectedSourcesAutoSync />
      <aside className="sidebar">
        <Link className="brand-lockup" href="/" aria-label="FitOS overview">
          <img src="/brand/fitos-logo-final.svg" alt="FitOS" />
        </Link>
        <nav className="side-nav" aria-label="Primary navigation">
          {visibleNavItems.map((item) => (
            <Link className={active === item.key ? "active" : ""} href={item.href} key={item.key}>
              <span className="material-symbols-outlined" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="side-footer">
          <SyncStatusButton />
          <form action={logout}>
            <button className="nav-button" type="submit">
              Logout
            </button>
          </form>
        </div>
      </aside>
      <section className="main-surface">
        <header className="mobile-topbar">
          <Link href="/" className="mobile-brand" aria-label="FitOS overview">
            <img src="/brand/fitos-wordmark.svg" alt="FitOS" />
          </Link>
          <span className="mobile-section-title">{activeItem?.label ?? "Command"}</span>
          <div className="mobile-sync-control">
            <SyncStatusButton compact />
          </div>
        </header>
        {children}
      </section>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {visibleNavItems.map((item) => (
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
