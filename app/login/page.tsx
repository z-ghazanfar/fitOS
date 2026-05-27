import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { setSessionCookie, getSessionUser } from "@/lib/auth/session";
import { verifyPassword } from "@/lib/auth/password";

async function login(formData: FormData) {
  "use server";

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    redirect("/login?error=1");
  }

  await setSessionCookie(user.id);
  redirect("/");
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getSessionUser();
  if (user) {
    redirect("/");
  }

  const params = await searchParams;

  return (
    <main className="login-wrap">
      <div className="login-orb" aria-hidden="true" />
      <form action={login} className="login-card">
        <p className="eyebrow">Private command center</p>
        <h1>FitOS</h1>
        <p>Sign in to your luxury fitness operating system for training, nutrition, recovery, and bodyweight decisions.</p>
        <div className="form-stack">
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {params.error ? <div className="error">Invalid email or password.</div> : null}
          <button type="submit">Sign in</button>
        </div>
      </form>
    </main>
  );
}
