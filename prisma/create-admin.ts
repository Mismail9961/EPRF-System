/**
 * npm run admin:create — make or repair a Ledgerly Admin login (PLAN.md D45).
 *
 * Creates a verified user with a password, or, if the address already has an
 * account, sets its password and marks the address verified. It touches no
 * company. The password is typed at a hidden prompt (or given in
 * ADMIN_PASSWORD for a non-interactive run) and is never printed or stored
 * anywhere but as Better Auth's hash. Run it against the production database
 * with that database's DATABASE_URL in .env.local (`vercel env pull`).
 */
import path from "node:path";
import { createInterface } from "node:readline";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(path.join(process.cwd(), file));
  } catch {
    // optional, as in prisma.config.ts
  }
}

function ask(question: string, hidden: boolean): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      const write = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput;
      (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => write.call(rl, s.startsWith(question) ? s : s.replace(/[^\r\n]/g, "*"));
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main() {
  const { db } = await import("@/lib/db");
  const { auth } = await import("@/server/auth");
  const { parsePlatformAdmins } = await import("@/lib/platform");

  const email = (process.env.ADMIN_EMAIL || (await ask("Admin email: ", false))).trim().toLowerCase();
  if (!email.includes("@")) throw new Error("That is not an email address.");
  const password = process.env.ADMIN_PASSWORD || (await ask("Password (8 to 128 characters): ", true));
  if (password.length < 8 || password.length > 128) throw new Error("The password must be 8 to 128 characters.");

  console.log(`Database: ${new URL(process.env.DATABASE_URL!).host}`);
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);

  const existing = await db.user.findUnique({ where: { email }, select: { id: true, accounts: { where: { providerId: "credential" }, select: { id: true } } } });
  if (existing) {
    if (existing.accounts.length > 0) await ctx.internalAdapter.updatePassword(existing.id, hash);
    else await ctx.internalAdapter.linkAccount({ userId: existing.id, providerId: "credential", accountId: existing.id, password: hash });
    await db.user.update({ where: { id: existing.id }, data: { emailVerified: true } });
    console.log(`${email} already had an account: its password is now the one you typed and the address is verified.`);
  } else {
    const user = await ctx.internalAdapter.createUser({ email, name: "Ledgerly Admin", emailVerified: true }, { method: "email-password" });
    await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
    console.log(`Created ${email}, verified, with the password you typed.`);
  }

  if (!parsePlatformAdmins(process.env.PLATFORM_ADMIN_EMAILS).has(email)) {
    console.log(`Note: ${email} is not in PLATFORM_ADMIN_EMAILS here. Make sure it is in the deployment's PLATFORM_ADMIN_EMAILS, or /admin will answer 404.`);
  }
  console.log("Sign in at /admin/login.");
  await db.$disconnect();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
