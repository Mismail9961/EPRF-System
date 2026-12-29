import { cn } from "@/lib/utils";

type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "brand";

const TONES: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-info/12 text-info",
  success: "bg-success/12 text-success",
  warning: "bg-warning/20 text-warning-foreground dark:text-warning",
  danger: "bg-destructive/10 text-destructive",
  brand: "bg-primary/12 text-primary",
};

/** One colour map for every status enum in the app. */
const STATUS_TONE: Record<string, Tone> = {
  DRAFT: "neutral",
  PENDING_APPROVAL: "warning",
  APPROVED: "info",
  SENT: "info",
  PARTIAL: "warning",
  COMPLETED: "success",
  PAID: "success",
  CANCELLED: "neutral",
  REJECTED: "danger",
  VOID: "danger",
  OVERDUE: "danger",
  OPEN: "info",
  CLOSED: "neutral",
  FILED: "info",
  ACTIVE: "success",
  INACTIVE: "neutral",
  TERMINATED: "danger",
  PENDING: "warning",
  DEPOSITED: "info",
  CLEARED: "success",
  BOUNCED: "danger",
  IN_PROGRESS: "warning",
  PROCESSING: "warning",
  POSTED: "brand",
  PLANNED: "neutral",
  ON_HOLD: "warning",
  PRESENT: "success",
  ABSENT: "danger",
  LEAVE: "info",
  HALF_DAY: "warning",
  LATE: "warning",
  HOLIDAY: "neutral",
  WEEKEND: "neutral",
  RECEIVED: "info",
  ISSUED: "info",
  UNAPPLIED: "warning",
  SETTLED: "success",
  QUEUED: "warning",
  ACCEPTED: "success",
  OFFLINE: "warning",
};

export function humanize(value: string): string {
  const s = value.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function StatusBadge({
  status,
  label,
  tone,
  className,
}: {
  status: string;
  label?: string;
  tone?: Tone;
  className?: string;
}) {
  const t = tone ?? STATUS_TONE[status] ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONES[t],
        className,
      )}
    >
      {label ?? humanize(status)}
    </span>
  );
}
