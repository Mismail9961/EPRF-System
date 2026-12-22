import { cn } from "@/lib/utils";

/**
 * The Ledgerly mark: an "L" whose base and the short bar above it form an
 * equals sign — debits equal credits. Colours come from the brand variables,
 * so it follows light/dark mode and the PDF templates.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn("size-8", className)}
    >
      <rect width="32" height="32" rx="9" className="fill-primary" />
      {/* Upright of the L */}
      <rect x="8.5" y="6.5" width="4.25" height="19" rx="1.5" className="fill-primary-foreground" />
      {/* Base of the L — the lower stroke of "=" */}
      <rect x="8.5" y="21.25" width="15" height="4.25" rx="1.5" className="fill-primary-foreground" />
      {/* Upper stroke of "=" */}
      <rect
        x="15.25"
        y="14.5"
        width="8.25"
        height="4.25"
        rx="1.5"
        className="fill-primary-foreground"
        opacity="0.72"
      />
    </svg>
  );
}

export function Logo({
  className,
  textClassName,
  showText = true,
}: {
  className?: string;
  textClassName?: string;
  showText?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      {showText ? (
        <span
          className={cn(
            "font-display text-[1.1875rem] leading-none font-semibold tracking-[-0.02em]",
            textClassName,
          )}
        >
          Ledgerly
        </span>
      ) : null}
    </span>
  );
}
