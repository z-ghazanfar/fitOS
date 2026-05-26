export default function PrivacyPage() {
  return (
    <main className="shell">
      <section className="panel span-12">
        <div className="section-title">
          <h1>Privacy Policy</h1>
        </div>
        <p className="muted">
          This is a private personal fitness dashboard. Nutrition, bodyweight, WHOOP, and Hevy data sent to this app is
          stored only in the configured private database for the signed-in owner.
        </p>
        <p className="muted">
          The Custom GPT Action sends structured meal estimates to this app so they can be displayed in the dashboard.
          The app does not sell data, share data with third parties, or use data for advertising.
        </p>
        <p className="muted">
          API secrets and integration tokens are stored encrypted where applicable. Do not use this deployment for other
          users until production authentication, hosting, backups, and data deletion workflows are reviewed.
        </p>
      </section>
    </main>
  );
}
