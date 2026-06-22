import { redirect } from "next/navigation";
import { hashPassword } from "@/lib/auth/password";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { getSessionUser, setSessionCookie } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

async function signup(formData: FormData) {
  "use server";

  const next = safeRedirectPath(formData.get("next"), "/");
  if (process.env.ALLOW_PUBLIC_SIGNUPS !== "true") {
    redirect(`/login?${new URLSearchParams({ error: "invite_required", next }).toString()}`);
  }

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const displayName = String(formData.get("displayName") ?? "").trim();

  if (!email || password.length < 10) {
    redirect(`/signup?${new URLSearchParams({ error: "invalid", next }).toString()}`);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    redirect(`/signup?${new URLSearchParams({ error: "exists", next }).toString()}`);
  }

  const user = await prisma.user.create({
    data: {
      email,
      displayName: displayName || null,
      role: "member",
      passwordHash: await hashPassword(password),
    },
  });

  await setSessionCookie(user.id);
  redirect(next);
}

async function joinWaitlist(formData: FormData) {
  "use server";

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const displayName = String(formData.get("displayName") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  if (!email || !email.includes("@")) {
    redirect("/signup?error=waitlist_invalid");
  }

  await prisma.waitlistEntry.upsert({
    where: { email },
    create: {
      email,
      displayName: displayName || null,
      note: note || null,
      source: "signup",
    },
    update: {
      displayName: displayName || null,
      note: note || null,
      status: "requested",
      source: "signup",
    },
  });

  redirect(`/signup?${new URLSearchParams({ notice: "waitlist" }).toString()}`);
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string; notice?: string }>;
}) {
  const params = await searchParams;
  const next = safeRedirectPath(params.next, "/");
  const user = await getSessionUser();
  if (user) {
    redirect(next);
  }

  const allowPublicSignups = process.env.ALLOW_PUBLIC_SIGNUPS === "true";
  const loginHref = `/login?${new URLSearchParams({ next }).toString()}`;
  const errorMessage =
    params.error === "exists"
      ? "An account already exists for that email."
      : params.error === "invalid"
        ? "Use a valid email and a password with at least 10 characters."
        : params.error === "waitlist_invalid"
          ? "Enter a valid email to join the waitlist."
        : null;

  return (
    <main className="login-wrap">
      <section className="login-card">
        <p className="eyebrow">FitOS account</p>
        <h1>{allowPublicSignups ? "Create account" : "Join the waitlist"}</h1>
        {allowPublicSignups ? (
          <>
            <p>Create a FitOS account with email and password.</p>
            <form action={signup} className="form-stack">
              <label>
                Display name
                <input name="displayName" autoComplete="name" />
              </label>
              <label>
                Email
                <input name="email" type="email" autoComplete="email" required />
              </label>
              <label>
                Password
                <input name="password" type="password" autoComplete="new-password" minLength={10} required />
              </label>
              <input name="next" type="hidden" value={next} />
              {errorMessage ? <div className="error">{errorMessage}</div> : null}
              <button type="submit">Create account</button>
              <a className="auth-link" href={loginHref}>
                Sign in instead
              </a>
            </form>
          </>
        ) : (
          <form action={joinWaitlist} className="form-stack">
            <p>
              FitOS is invite-only while the private beta is being prepared. Request access and you’ll be added to the owner’s waitlist.
            </p>
            <label>
              Name
              <input name="displayName" autoComplete="name" placeholder="Your name" />
            </label>
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
            </label>
            <label>
              What do you want FitOS for?
              <textarea
                name="note"
                rows={3}
                placeholder="Nutrition logging, training progress, wearable coaching, or something else..."
              />
            </label>
            {params.notice === "waitlist" ? (
              <div className="toast success" role="status">
                You’re on the FitOS waitlist. We’ll reach out when your invite is ready.
              </div>
            ) : null}
            {errorMessage ? <div className="error">{errorMessage}</div> : null}
            <button type="submit">Request beta access</button>
            <a className="button secondary" href={loginHref}>
              Back to sign in
            </a>
          </form>
        )}
      </section>
    </main>
  );
}
