import { prisma } from "../lib/prisma";
import { hashPassword } from "../lib/auth/password";

async function main() {
  const email = process.env.INITIAL_USER_EMAIL;
  const password = process.env.INITIAL_USER_PASSWORD;

  if (!email || !password) {
    throw new Error("Set INITIAL_USER_EMAIL and INITIAL_USER_PASSWORD before seeding.");
  }

  await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      role: "owner",
      passwordHash: await hashPassword(password),
    },
  });

  console.log(`Seeded owner account: ${email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
