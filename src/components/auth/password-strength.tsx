"use client";

import { passwordStrength } from "@/lib/validations/auth";
import { cn } from "@/lib/utils";

const BAR_COLOURS = [
  "bg-muted",
  "bg-destructive",
  "bg-warning",
  "bg-info",
  "bg-success",
] as const;

export function PasswordStrength({ password }: { password: string }) {
  const { score, label, hints } = passwordStrength(password);

  if (!password) {
    return (
      <p className="text-muted-foreground mt-2 text-xs">
        At least 8 characters, with upper and lowercase letters and a number.
      </p>
    );
  }

  return (
    <div className="mt-2" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1" aria-hidden="true">
          {[1, 2, 3, 4].map((step) => (
            <span
              key={step}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors",
                step <= score ? BAR_COLOURS[score] : "bg-muted",
              )}
            />
          ))}
        </div>
        <span
          className={cn(
            "w-[4.5rem] text-right text-xs font-medium",
            score <= 1 && "text-destructive",
            score === 2 && "text-warning",
            score === 3 && "text-info",
            score === 4 && "text-success",
          )}
        >
          {label}
        </span>
      </div>
      {hints.length > 0 ? (
        <p className="text-muted-foreground mt-1.5 text-xs">
          Add {hints.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}
