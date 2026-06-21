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

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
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
        : null;

  return (
    <main className="login-wrap">
      <form action={signup} className="login-card">
        <p className="eyebrow">FitOS account</p>
        <h1>Create account</h1>
        {allowPublicSignups ? (
          <>
            <p>Create a FitOS account with email and password.</p>
            <div className="form-stack">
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
            </div>
          </>
        ) : (
          <div className="form-stack">
            <p>FitOS is invite-only right now. Ask the owner to create your account, then sign in here or with Google.</p>
            <a className="button secondary" href={loginHref}>
              Back to sign in
            </a>
          </div>
        )}
      </form>
    </main>
  );
}
