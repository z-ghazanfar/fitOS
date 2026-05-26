import Link from "next/link";
import { logout } from "@/app/actions";
import { AutoSyncOnOpen } from "@/app/components/auto-sync-on-open";

const navItems = [
  { href: "/", label: "Overview", key: "overview" },
  { href: "/training", label: "Training", key: "training" },
  { href: "/nutrition", label: "Nutrition", key: "nutrition" },
  { href: "/recovery", label: "Recovery", key: "recovery" },
];

export function AppFrame({ active, children }: { active: string; children: React.ReactNode }) {
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link className="app-mark" href="/" aria-label="FitOS overview">
          FitOS
        </Link>
        <nav className="side-nav" aria-label="Primary navigation">
          {navItems.map((item) => (
            <Link className={active === item.key ? "active" : ""} href={item.href} key={item.key}>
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
    </main>
  );
}
