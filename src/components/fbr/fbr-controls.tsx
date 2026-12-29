"use client";

import { type ReactNode, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ActionResult } from "@/lib/errors";
import { FBR_SCENARIOS } from "@/lib/fbr/constants";
import { reach } from "@/lib/reach";

type ButtonProps = React.ComponentProps<typeof Button>;
type Result = { message?: unknown; valid?: unknown; ok?: unknown; status?: unknown };

const resultMessage = (d: unknown) => (d && typeof d === "object" && typeof (d as Result).message === "string" ? ((d as Result).message as string) : null);

/** `{ ok: false }` is an error, `{ valid: false }` or a status other than ACCEPTED a warning. */
function resultTone(d: unknown): "success" | "warning" | "error" {
  if (!d || typeof d !== "object") return "success";
  const r = d as Result;
  if (r.ok === false) return "error";
  if (r.valid === false) return "warning";
  if (typeof r.status === "string" && r.status !== "ACCEPTED") return "warning";
  return "success";
}

/**
 * Runs a server action from a button and says what came back. FBR calls can
 * take several seconds, so the button shows it is working.
 */
export function FbrActionButton<I, R>({
  label,
  action,
  input,
  message,
  icon,
  variant = "outline",
}: {
  label: string;
  action: (input: I) => Promise<ActionResult<R>>;
  input: I;
  /** What to tell the user; by default the result's own `message`. */
  message?: (data: R) => string;
  icon?: ReactNode;
  variant?: ButtonProps["variant"];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant={variant}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await reach(action(input));
          if (!r.ok) {
            toast.error(r.error, { duration: 12_000 });
            return;
          }
          const text = message ? message(r.data) : resultMessage(r.data);
          if (text) toast[resultTone(r.data)](text, { duration: 10_000 });
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : icon}
      {label}
    </Button>
  );
}

const DEFAULT = "__default";

/** Which sandbox scenario (SN001…) a test invoice is for. */
export function ScenarioPicker({
  id,
  value,
  fallback,
  action,
}: {
  id: string;
  value: string | null;
  fallback: string | null;
  action: (input: { id: string; scenarioId: string }) => Promise<ActionResult<{ id: string }>>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [current, setCurrent] = useState(value ?? "");
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`scenario-${id}`}>Sandbox scenario</Label>
      <Select
        value={current || DEFAULT}
        disabled={pending}
        onValueChange={(v) => {
          const next = v === DEFAULT ? "" : v;
          setCurrent(next);
          start(async () => {
            const r = await reach(action({ id, scenarioId: next }));
            if (!r.ok) toast.error(r.error);
            else router.refresh();
          });
        }}
      >
        <SelectTrigger id={`scenario-${id}`} className="w-56">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT}>{fallback ? `Company default (${fallback})` : "Choose a scenario"}</SelectItem>
          {FBR_SCENARIOS.map((s) => (
            <SelectItem key={s} value={s}>{s}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
