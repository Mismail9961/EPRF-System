"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, LogOut, Settings, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ROLE_LABELS, type Role } from "@/lib/permissions";

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

export function UserMenu({
  name,
  email,
  image,
  role,
  emailVerified,
  platformAdmin = false,
}: {
  name: string;
  email: string;
  image?: string | null;
  role: Role;
  emailVerified: boolean;
  /** The operator of this deployment (PLAN.md D45). */
  platformAdmin?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function signOut() {
    startTransition(async () => {
      const { authClient } = await import("@/lib/auth-client");
      const { error } = await authClient.signOut();
      if (error) {
        toast.error(error.message ?? "Could not sign you out.");
        return;
      }
      router.push("/login");
      router.refresh();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full"
          aria-label={`${initials(name)}, account menu`}
        >
          <Avatar className="size-8">
            {image ? <AvatarImage src={image} alt="" /> : null}
            <AvatarFallback className="bg-accent text-accent-foreground text-xs font-medium">
              {initials(name)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="text-muted-foreground truncate text-xs">{email}</p>
          <div className="mt-2 flex items-center gap-1.5">
            <Badge variant="secondary" className="text-[0.6875rem]">
              {ROLE_LABELS[role]}
            </Badge>
            {!emailVerified ? (
              <Badge
                variant="outline"
                className="border-warning/40 text-warning text-[0.6875rem]"
              >
                Email unverified
              </Badge>
            ) : null}
          </div>
        </DropdownMenuLabel>

        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <Link href="/profile">
            <UserRound aria-hidden="true" />
            My profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings aria-hidden="true" />
            Settings
          </Link>
        </DropdownMenuItem>
        {platformAdmin ? (
          <DropdownMenuItem asChild>
            <Link href="/platform">
              <Building2 aria-hidden="true" />
              Platform console
            </Link>
          </DropdownMenuItem>
        ) : null}
        {!emailVerified ? (
          <DropdownMenuItem asChild>
            <Link href="/verify-email">
              <ShieldCheck aria-hidden="true" />
              Confirm email address
            </Link>
          </DropdownMenuItem>
        ) : null}

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onClick={signOut}
          disabled={pending}
          variant="destructive"
        >
          <LogOut aria-hidden="true" />
          {pending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
