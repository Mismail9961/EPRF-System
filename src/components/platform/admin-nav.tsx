"use client";

import { useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { adminSignOut } from "@/server/actions/admin";

const ITEMS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/companies", label: "Companies", exact: false },
  { href: "/admin/users", label: "Users", exact: false },
] as const;

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections" className="-mb-px flex gap-1 overflow-x-auto">
      {ITEMS.map((i) => {
        const active = i.exact ? pathname === i.href : pathname.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "focus-visible:ring-ring/60 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none",
              active ? "border-primary text-foreground font-medium" : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AdminSignOut() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          // Ends both kinds of administrator sign-in: the password cookie and any account session.
          const result = await adminSignOut();
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          const { authClient } = await import("@/lib/auth-client");
          await authClient.signOut();
          router.push("/admin/login");
          router.refresh();
        })
      }
    >
      <LogOut className="size-4" aria-hidden="true" />
      {pending ? "Signing out…" : "Sign out"}
    </Button>
  );
}
