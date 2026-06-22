import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { setSessionCookie, getSessionUser } from "@/lib/auth/session";
import { verifyPassword } from "@/lib/auth/password";
import { safeRedirectPath } from "@/lib/auth/redirect";

async function login(formData: FormData) {
  "use server";

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeRedirectPath(formData.get("next"), "/");

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.disabledAt || !user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    const params = new URLSearchParams({ error: "1" });
    if (next !== "/") params.set("next", next);
    redirect(`/login?${params.toString()}`);
  }

  await setSessionCookie(user.id);
  redirect(next);
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParams;
  const next = safeRedirectPath(params.next, "/");
  const googleHref = `/api/auth/google?${new URLSearchParams({ next }).toString()}`;
  const signupHref = `/signup?${new URLSearchParams({ next }).toString()}`;
  const allowPublicSignups = process.env.ALLOW_PUBLIC_SIGNUPS === "true";
  const user = await getSessionUser();
  if (user) {
    redirect(next);
  }

  const errorMessage =
    params.error === "invite_required"
      ? "This Google account is not invited to FitOS yet."
      : params.error === "disabled"
        ? "This FitOS account is disabled."
        : params.error === "google_state"
          ? "Google sign-in expired. Try again."
          : params.error === "google"
            ? "Google sign-in failed. Try again."
            : params.error
              ? "Invalid email or password."
              : null;

  return (
    <main className="login-wrap">
      <div className="login-orb" aria-hidden="true" />
      <form action={login} className="login-card">
        <div className="login-brand-lockup">
          <img src="/brand/fitos-mark.svg" alt="" aria-hidden="true" />
          <h1>FitOS</h1>
        </div>
        <p>Sign in to your personal fitness operating system for training, nutrition, recovery, and bodyweight decisions.</p>
        <div className="form-stack">
          <a className="button secondary google-button" href={googleHref}>
            <img src="/logos/google.svg" alt="" aria-hidden="true" />
            Continue with Google
          </a>
          <div className="auth-divider">or</div>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <input name="next" type="hidden" value={next} />
          {errorMessage ? <div className="error">{errorMessage}</div> : null}
          <button type="submit">Sign in</button>
          {allowPublicSignups ? (
            <a className="auth-link" href={signupHref}>
              Create an account
            </a>
          ) : (
            <a className="auth-link" href={signupHref}>
              Request beta access
            </a>
          )}
        </div>
      </form>
    </main>
  );
}
