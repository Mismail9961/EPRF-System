"use client";

import { useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import { switchCompanyAction } from "@/server/actions/auth";
import { cn } from "@/lib/utils";
import { reach } from "@/lib/reach";

// Rarely opened, and it brings the form and validation libraries with it.
const CreateCompanyForm = dynamic(() => import("@/components/auth/create-company-form").then((m) => m.CreateCompanyForm), { ssr: false });

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  role: Role;
}

export function OrgSwitcher({
  organizations,
  activeId,
}: {
  organizations: OrgSummary[];
  activeId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);

  const active = organizations.find((o) => o.id === activeId) ?? organizations[0];

  function switchTo(organizationId: string) {
    if (organizationId === activeId) return;
    startTransition(async () => {
      const result = await reach(switchCompanyAction(organizationId));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const name = organizations.find((o) => o.id === organizationId)?.name;
      toast.success(`Switched to ${name ?? "company"}.`);
      router.refresh();
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            disabled={pending}
            className="h-9 max-w-[13rem] min-w-0 shrink gap-2 px-2 font-medium"
          >
            <span className="bg-accent text-accent-foreground flex size-6 shrink-0 items-center justify-center rounded-md">
              <Building2 className="size-3.5" aria-hidden="true" />
            </span>
            <span className="truncate max-sm:sr-only">{active?.name ?? "Select company"}</span>
            <ChevronsUpDown
              className="text-muted-foreground size-3.5 shrink-0"
              aria-hidden="true"
            />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel className="text-muted-foreground text-xs">
            Your companies
          </DropdownMenuLabel>
          {organizations.map((organization) => (
            <DropdownMenuItem
              key={organization.id}
              onClick={() => switchTo(organization.id)}
              className="gap-2"
            >
              <Building2 className="text-muted-foreground" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{organization.name}</p>
                <p className="text-muted-foreground text-xs">
                  {ROLE_LABELS[organization.role]}
                </p>
              </div>
              <Check
                aria-hidden="true"
                className={cn(
                  "size-4 shrink-0",
                  organization.id === activeId ? "opacity-100" : "opacity-0",
                )}
              />
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setDialogOpen(true)}>
            <Plus aria-hidden="true" />
            Add another company
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a company</DialogTitle>
            <DialogDescription>
              Each company keeps its own books, chart of accounts and documents.
              You can switch between them at any time.
            </DialogDescription>
          </DialogHeader>
          <CreateCompanyForm
            redirectTo="/home"
            onDone={() => setDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
