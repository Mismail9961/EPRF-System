import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { parseRole } from "@/lib/permissions";
import { isPlatformAdmin, parsePlatformAdmins } from "@/lib/platform";
import type { PlatformAdmin } from "@/server/platform";

/** Everyone with a Ledgerly login (PLAN.md D45). Never selects a password hash, session token or OAuth token. */
export async function listUsers(_admin: PlatformAdmin, p: { q: string; page: number; pageSize: number }) {
  const q = p.q.trim();
  const where: Prisma.UserWhereInput = q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {};
  const [total, users] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
      select: {
        id: true, name: true, email: true, emailVerified: true, createdAt: true, lastLoginAt: true,
        accounts: { select: { providerId: true } },
        members: { orderBy: { createdAt: "asc" }, select: { role: true, organization: { select: { id: true, name: true } } } },
        sessions: { orderBy: { updatedAt: "desc" }, take: 1, select: { updatedAt: true } },
      },
    }),
  ]);
  return {
    total,
    rows: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      emailVerified: u.emailVerified,
      createdAt: u.createdAt,
      lastActiveAt: [u.lastLoginAt, u.sessions[0]?.updatedAt ?? null].filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null,
      signIn: [...new Set(u.accounts.map((a) => (a.providerId === "credential" ? "Password" : a.providerId === "google" ? "Google" : a.providerId)))],
      companies: u.members.map((m) => ({ id: m.organization.id, name: m.organization.name, role: parseRole(m.role) })),
      admin: isPlatformAdmin(u),
      /** On PLATFORM_ADMIN_EMAILS, verified or not: never offered for deletion. */
      listedAdmin: parsePlatformAdmins(process.env.PLATFORM_ADMIN_EMAILS).has(u.email.trim().toLowerCase()),
    })),
  };
}
