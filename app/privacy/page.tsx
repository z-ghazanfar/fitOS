export default function PrivacyPage() {
  return (
    <main className="shell">
      <section className="panel span-12">
        <div className="section-title">
          <h1>Privacy Policy</h1>
        </div>
        <p className="muted">
          FitOS is an invite-only fitness dashboard. Nutrition, bodyweight, WHOOP, and Hevy data sent to this app is
          stored in the configured private database and scoped to the signed-in user account.
        </p>
        <p className="muted">
          The shared Custom GPT uses OAuth to access only the account that signed in to FitOS. The app does not sell
          data, share data with third parties, or use data for advertising.
        </p>
        <p className="muted">
          API secrets and integration tokens are stored encrypted where applicable. OAuth and Shortcut tokens can be
          revoked from Settings.
        </p>
      </section>
    </main>
  );
}
