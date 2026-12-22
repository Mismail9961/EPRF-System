import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";

import { AcceptInvitationButton } from "@/components/auth/accept-invitation";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS, parseRole } from "@/lib/permissions";
import { auth } from "@/server/auth";
import { getInvitation } from "@/server/services/team";

export const metadata: Metadata = { title: "Accept invitation" };

export default async function AcceptInvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [invitation, session] = await Promise.all([
    getInvitation(id),
    auth.api.getSession({ headers: await headers() }),
  ]);

  const usable = invitation && invitation.status === "pending" && invitation.expiresAt > new Date();
  const next = encodeURIComponent(`/accept-invitation/${id}`);

  if (!usable) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-semibold">This invitation can no longer be used</h1>
        <p className="text-muted-foreground text-sm">
          It has expired, been revoked or already been accepted. Ask the person who invited you to send a new one.
        </p>
        <Button asChild variant="outline"><Link href="/login">Go to sign in</Link></Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-semibold">Join {invitation.organization.name}</h1>
        <p className="text-muted-foreground text-sm">
          {invitation.inviter.name} invited <strong>{invitation.email}</strong> to join as{" "}
          {ROLE_LABELS[parseRole(invitation.role)]}.
        </p>
      </div>

      {session ? (
        session.user.email.toLowerCase() === invitation.email.toLowerCase() ? (
          <AcceptInvitationButton invitationId={id} company={invitation.organization.name} />
        ) : (
          <p className="text-sm">
            You are signed in as {session.user.email}. Sign out and sign in as {invitation.email} to accept.
          </p>
        )
      ) : (
        <div className="space-y-3">
          <Button asChild className="w-full"><Link href={`/login?next=${next}`}>Sign in to accept</Link></Button>
          <p className="text-muted-foreground text-center text-sm">
            New to Ledgerly?{" "}
            <Link href="/signup" className="text-foreground font-medium underline-offset-4 hover:underline">
              Create an account
            </Link>{" "}
            with {invitation.email}, then come back to this link.
          </p>
        </div>
      )}
    </div>
  );
}
