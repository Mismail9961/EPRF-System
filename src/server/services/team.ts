import "server-only";

import { db } from "@/lib/db";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { ROLE_LABELS, type Role, assignableRoles, parseRole } from "@/lib/permissions";
import type { InviteInput, MemberRoleInput } from "@/lib/validations/settings";
import { recordAudit } from "@/server/audit";
import { sendEmail } from "@/server/services/email";
import { type TenantContext, scope } from "@/server/tenant";

const INVITE_TTL_MS = 48 * 60 * 60 * 1000;

function appUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")
  );
}

function assertCanAssign(ctx: TenantContext, role: string) {
  if (!assignableRoles(ctx.role).includes(role as Role)) {
    throw new ForbiddenError(`Your role cannot assign the ${ROLE_LABELS[parseRole(role)]} role.`);
  }
}

export async function listTeam(ctx: TenantContext) {
  const [members, invitations] = await Promise.all([
    db.member.findMany({
      where: scope(ctx),
      orderBy: { createdAt: "asc" },
      include: { user: { select: { id: true, name: true, email: true, image: true } } },
    }),
    db.invitation.findMany({
      where: { ...scope(ctx), status: "pending", expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      include: { inviter: { select: { name: true } } },
    }),
  ]);
  return {
    members: members.map((m) => ({ ...m, role: parseRole(m.role) })),
    invitations: invitations.map((i) => ({ ...i, role: parseRole(i.role) })),
  };
}

export async function inviteMember(ctx: TenantContext, input: InviteInput) {
  assertCanAssign(ctx, input.role);

  const invitation = await db.$transaction(async (tx) => {
    const existingMember = await tx.member.findFirst({
      where: { ...scope(ctx), user: { email: input.email } },
      select: { id: true },
    });
    if (existingMember) throw new ConflictError(`${input.email} is already a member of this company.`);

    // Replace any outstanding invite for the same address.
    await tx.invitation.updateMany({
      where: { ...scope(ctx), email: input.email, status: "pending" },
      data: { status: "canceled" },
    });

    const created = await tx.invitation.create({
      data: {
        ...scope(ctx),
        email: input.email,
        role: input.role,
        status: "pending",
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        inviterId: ctx.userId,
      },
    });
    await recordAudit(ctx, { action: "CREATE", entity: "Invitation", entityId: created.id, after: created, summary: `Invited ${input.email} as ${ROLE_LABELS[parseRole(input.role)]}` }, tx);
    return created;
  });

  await sendEmail({
    to: input.email,
    subject: `${ctx.userName} invited you to ${ctx.organizationName} on Ledgerly`,
    heading: `Join ${ctx.organizationName} on Ledgerly`,
    body: `${ctx.userName} has invited you to join ${ctx.organizationName} as ${ROLE_LABELS[parseRole(input.role)]}. This invitation expires in 48 hours.`,
    actionLabel: "Accept invitation",
    actionUrl: `${appUrl()}/accept-invitation/${invitation.id}`,
  });

  return { id: invitation.id };
}

export async function revokeInvitation(ctx: TenantContext, id: string) {
  return db.$transaction(async (tx) => {
    const before = await tx.invitation.findFirst({ where: { id, ...scope(ctx) } });
    if (!before) throw new NotFoundError("Invitation");
    const after = await tx.invitation.update({ where: { id }, data: { status: "canceled" } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Invitation", entityId: id, before, after, summary: `Revoked invitation for ${before.email}` }, tx);
    return { id };
  });
}

async function ownerCount(organizationId: string) {
  return db.member.count({ where: { organizationId, role: "owner" } });
}

export async function changeMemberRole(ctx: TenantContext, input: MemberRoleInput) {
  assertCanAssign(ctx, input.role);
  const member = await db.member.findFirst({ where: { id: input.memberId, ...scope(ctx) } });
  if (!member) throw new NotFoundError("Member");
  if (member.role === "owner" && input.role !== "owner" && (await ownerCount(ctx.organizationId)) <= 1) {
    throw new ConflictError("A company needs at least one owner. Make someone else owner first.");
  }
  if (member.role === "owner" && ctx.role !== "owner") {
    throw new ForbiddenError("Only an owner can change another owner's role.");
  }

  return db.$transaction(async (tx) => {
    const after = await tx.member.update({ where: { id: member.id }, data: { role: input.role } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Member", entityId: member.id, before: member, after, summary: `Changed role to ${ROLE_LABELS[parseRole(input.role)]}` }, tx);
    return { id: member.id };
  });
}

export async function removeMember(ctx: TenantContext, memberId: string) {
  const member = await db.member.findFirst({
    where: { id: memberId, ...scope(ctx) },
    include: { user: { select: { email: true } } },
  });
  if (!member) throw new NotFoundError("Member");
  if (member.userId === ctx.userId) throw new ConflictError("You cannot remove yourself. Ask another owner or admin.");
  if (member.role === "owner" && ctx.role !== "owner") throw new ForbiddenError("Only an owner can remove an owner.");
  if (member.role === "owner" && (await ownerCount(ctx.organizationId)) <= 1) {
    throw new ConflictError("A company needs at least one owner.");
  }

  return db.$transaction(async (tx) => {
    await tx.member.delete({ where: { id: member.id } });
    // Sessions pointing at this company fall back to the user's next company.
    await tx.session.updateMany({
      where: { userId: member.userId, activeOrganizationId: ctx.organizationId },
      data: { activeOrganizationId: null },
    });
    await recordAudit(ctx, { action: "DELETE", entity: "Member", entityId: member.id, before: member, summary: `Removed ${member.user.email}` }, tx);
    return { id: member.id };
  });
}

// ---------------------------------------------------------------------------
// Accepting an invitation (no tenant yet — the invitee may not belong anywhere)
// ---------------------------------------------------------------------------

export async function getInvitation(id: string) {
  return db.invitation.findUnique({
    where: { id },
    include: {
      organization: { select: { id: true, name: true } },
      inviter: { select: { name: true } },
    },
  });
}

export async function acceptInvitation(args: {
  invitationId: string;
  userId: string;
  userEmail: string;
  sessionId: string;
}) {
  const invitation = await db.invitation.findUnique({ where: { id: args.invitationId } });
  if (!invitation || invitation.status !== "pending") throw new NotFoundError("Invitation");
  if (invitation.expiresAt < new Date()) throw new ConflictError("This invitation has expired. Ask for a new one.");
  if (invitation.email.toLowerCase() !== args.userEmail.toLowerCase()) {
    throw new ForbiddenError(`This invitation was sent to ${invitation.email}. Sign in with that address to accept it.`);
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.member.findFirst({
      where: { organizationId: invitation.organizationId, userId: args.userId },
    });
    const member =
      existing ??
      (await tx.member.create({
        data: { organizationId: invitation.organizationId, userId: args.userId, role: invitation.role },
      }));
    await tx.invitation.update({ where: { id: invitation.id }, data: { status: "accepted" } });
    await tx.session.update({ where: { id: args.sessionId }, data: { activeOrganizationId: invitation.organizationId } });
    await tx.auditLog.create({
      data: {
        organizationId: invitation.organizationId,
        userId: args.userId,
        action: "CREATE",
        entity: "Member",
        entityId: member.id,
        summary: `${args.userEmail} accepted an invitation`,
      },
    });
    return { organizationId: invitation.organizationId };
  });
}
