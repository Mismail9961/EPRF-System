import type { Metadata } from "next";

import { ConfirmAction } from "@/components/common/confirm-action";
import { Panel } from "@/components/common/display";
import { InviteDialog, RoleSelect } from "@/components/settings/team";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { MODULES, MODULE_LABELS, PERMISSION_MATRIX, ROLES, ROLE_LABELS, assignableRoles, can } from "@/lib/permissions";
import { removeMember, revokeInvitation } from "@/server/actions/settings";
import { listTeam } from "@/server/services/team";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Users & roles" };

const ACTION_SHORT = { view: "V", create: "C", edit: "E", delete: "D", approve: "A" } as const;

export default async function UsersPage() {
  const ctx = await requirePagePermission("users", "view");
  const { members, invitations } = await listTeam(ctx);
  const f = formatters(ctx);
  const roles = assignableRoles(ctx.role);
  const canInvite = can(ctx.permissions, "users", "create");
  const canEdit = can(ctx.permissions, "users", "edit");
  const canRemove = can(ctx.permissions, "users", "delete");

  return (
    <>
      <Panel title="Members" actions={canInvite ? <InviteDialog roles={roles} /> : null} bodyClassName="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="hidden md:table-cell">Joined</TableHead>
              <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => {
              const self = m.userId === ctx.userId;
              return (
                <TableRow key={m.id}>
                  <TableCell>
                    <div className="font-medium">{m.user.name}{self ? <span className="text-muted-foreground font-normal"> (you)</span> : null}</div>
                    <div className="text-muted-foreground text-xs">{m.user.email}</div>
                  </TableCell>
                  <TableCell>
                    {canEdit && !self ? <RoleSelect memberId={m.id} role={m.role} roles={roles} /> : ROLE_LABELS[m.role]}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{f.date(m.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    {canRemove && !self ? (
                      <ConfirmAction
                        label="Remove"
                        size="sm"
                        variant="ghost"
                        destructive
                        title={`Remove ${m.user.name}?`}
                        description="They lose access to this company immediately. Their past entries stay in the books and the audit log."
                        action={removeMember}
                        input={{ id: m.id }}
                        successMessage="Member removed."
                      />
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Panel>

      {invitations.length > 0 ? (
        <Panel title="Pending invitations" bodyClassName="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead className="hidden md:table-cell">Expires</TableHead><TableHead className="w-24" /></TableRow>
            </TableHeader>
            <TableBody>
              {invitations.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <div className="font-medium">{i.email}</div>
                    <div className="text-muted-foreground text-xs">Invited by {i.inviter.name}</div>
                  </TableCell>
                  <TableCell>{ROLE_LABELS[i.role]}</TableCell>
                  <TableCell className="hidden md:table-cell">{f.dateTime(i.expiresAt)}</TableCell>
                  <TableCell className="text-right">
                    {canEdit ? (
                      <ConfirmAction label="Revoke" size="sm" variant="ghost" destructive title={`Revoke the invitation for ${i.email}?`}
                        description="The link in their email stops working." action={revokeInvitation} input={{ id: i.id }} successMessage="Invitation revoked." />
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      ) : null}

      <Panel title="What each role can do" bodyClassName="p-0">
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Module</TableHead>
                {ROLES.map((r) => <TableHead key={r} className="text-center">{ROLE_LABELS[r]}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {MODULES.map((mod) => (
                <TableRow key={mod}>
                  <TableCell className="font-medium whitespace-nowrap">{MODULE_LABELS[mod]}</TableCell>
                  {ROLES.map((r) => {
                    const acts = PERMISSION_MATRIX[r][mod] ?? [];
                    return (
                      <TableCell key={r} className="text-muted-foreground text-center font-mono text-xs">
                        {acts.length ? acts.map((a) => ACTION_SHORT[a]).join("") : "—"}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-muted-foreground border-t px-5 py-3 text-xs">V view, C create, E edit, D delete or void, A approve.</p>
      </Panel>
    </>
  );
}
