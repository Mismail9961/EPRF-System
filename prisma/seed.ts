/**
 * npm run seed: one demo company with six months of trading, posted through the
 * same services the app uses, so its ledger is as real as a customer's.
 *
 * It only ever adds a company. If the demo login exists it stops, and
 * `SEED_EMAIL` / `SEED_PASSWORD` choose other credentials. Without a password a
 * random one is printed, so no database ends up with a well-known login.
 */
import { randomBytes } from "node:crypto";
import path from "node:path";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(path.join(process.cwd(), file));
  } catch {
    // optional, as in prisma.config.ts
  }
}

async function main() {
  // Imported after the environment is loaded: the client reads DATABASE_URL at import.
  const { db } = await import("@/lib/db");
  const { auth } = await import("@/server/auth");
  const { resolvePermissions } = await import("@/lib/permissions");
  const { todayIn, trailingMonths } = await import("@/lib/dashboard");
  const { toIsoDate } = await import("@/lib/validations/common");
  const { createOrganizationForUser } = await import("@/server/services/organizations");
  const { buildMasters } = await import("./seed/company");
  const { trade } = await import("./seed/trading");

  const email = (process.env.SEED_EMAIL || "demo@ledgerly.test").toLowerCase();
  const password = process.env.SEED_PASSWORD || randomBytes(9).toString("base64url");
  if (password.length < 8) throw new Error("SEED_PASSWORD needs at least 8 characters.");
  console.log(`Seeding ${new URL(process.env.DATABASE_URL!).host}`);

  if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
    console.log(`${email} already exists, so nothing was changed. Set SEED_EMAIL to add another demo company.`);
    return;
  }

  // Straight into the auth tables, so no verification email goes out to a made-up address.
  const authContext = await auth.$context;
  const user = await authContext.internalAdapter.createUser({ email, name: "Demo Owner", emailVerified: true }, { method: "email-password" });
  await authContext.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: await authContext.password.hash(password) });

  const created = await createOrganizationForUser({ userId: user.id, companyName: "Karachi Office Solutions (Demo)", country: "PK", baseCurrency: "PKR" });
  const org = await db.organization.findUniqueOrThrow({ where: { id: created.id } });
  const member = await db.member.findFirstOrThrow({ where: { organizationId: org.id, userId: user.id } });
  const ctx = {
    userId: user.id, userName: user.name, userEmail: email, emailVerified: true, memberId: member.id,
    organizationId: org.id, organizationName: org.name, organizationSlug: org.slug, baseCurrency: org.baseCurrency,
    timezone: org.timezone, dateFormat: org.dateFormat, decimalPlaces: org.decimalPlaces, role: "owner" as const, permissions: resolvePermissions("owner"),
    fbrEnabled: false, fbrEnvironment: "SANDBOX" as const,
  };

  const today = todayIn(org.timezone);
  const start = toIsoDate(trailingMonths(today, 6)[0]!.from);
  console.log(`${org.name}: customers, items, staff and opening balances`);
  const masters = await buildMasters(ctx, start);
  console.log(`Trading from ${start}`);
  const count = await trade(ctx, masters, today, console.log);

  const t = await db.journalLine.aggregate({ where: { organizationId: org.id }, _sum: { debit: true, credit: true } });
  const [debit, credit] = [t._sum.debit!, t._sum.credit!];
  if (!debit.equals(credit)) throw new Error(`The seeded ledger does not balance: ${debit} against ${credit}.`);
  console.log(`Done: ${count} transactions. Debits and credits both total ${debit.toFixed(2)}.`);
  console.log(`Sign in with ${email} and ${process.env.SEED_PASSWORD ? "the password in SEED_PASSWORD" : `password ${password}`}`);
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
