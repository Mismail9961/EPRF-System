import { FBR_EDIT_WINDOW_MS, FBR_OFFLINE_WINDOW_MS, type FbrReferenceKindName } from "./constants";

/** The 72-hour window FBR allows for a bona fide cancel or edit (guide §6.5). */
export function editWindowEndsAt(acceptedAt: Date): Date {
  return new Date(acceptedAt.getTime() + FBR_EDIT_WINDOW_MS);
}

export function withinEditWindow(acceptedAt: Date | null, now: Date): boolean {
  return acceptedAt !== null && now.getTime() < editWindowEndsAt(acceptedAt).getTime();
}

/**
 * The sandbox scenario an invoice was actually sent to FBR under, read from
 * the exact request text stored on the document. An invoice left on the
 * company's default scenario has no scenario of its own, so this is the only
 * record of which one it passed.
 */
export function scenarioSent(request: string | null | undefined): string | null {
  if (!request) return null;
  try {
    const id = (JSON.parse(request) as { scenarioId?: unknown }).scenarioId;
    return typeof id === "string" && /^SN\d{3}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** An invoice issued offline must reach FBR within 24 hours (guide §6.2). */
export function offlineDeadline(queuedAt: Date): Date {
  return new Date(queuedAt.getTime() + FBR_OFFLINE_WINDOW_MS);
}

/** "2 days 5 hours", "3 hours 10 minutes", "12 minutes". */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return "none";
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const part = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (days > 0) return [part(days, "day"), hours ? part(hours, "hour") : ""].filter(Boolean).join(" ");
  if (hours > 0) return [part(hours, "hour"), mins ? part(mins, "minute") : ""].filter(Boolean).join(" ");
  return part(Math.max(mins, 1), "minute");
}

/**
 * Reads a PRAL reference list. Each kind names its fields differently
 * (`stateProvinceCode`, `hS_CODE`, `transactioN_TYPE_ID`, `uoM_ID`…), so the
 * code is the first field ending in code/id and the label the first ending in desc.
 */
export function parseReferenceList(kind: FbrReferenceKindName, body: unknown): { code: string; description: string }[] {
  if (!Array.isArray(body)) return [];
  const out = new Map<string, string>();
  for (const row of body) {
    if (typeof row !== "object" || row === null) continue;
    const entries = Object.entries(row as Record<string, unknown>).map(([k, v]) => [k.toLowerCase(), v] as const);
    const value = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
    const codeKey = entries.find(([k]) => kind === "HS_CODE" ? k === "hs_code" : /(code|_id|id)$/.test(k));
    const descKey = entries.find(([k]) => /desc/.test(k));
    const code = value(codeKey?.[1]);
    const description = value(descKey?.[1]);
    if (!code || !description) continue;
    out.set(code, description);
  }
  return [...out].map(([code, description]) => ({ code, description }));
}

/** What the forms and the payload use as the value: the HS code itself, the description for the rest. */
export function referenceValue(kind: FbrReferenceKindName, row: { code: string; description: string }): string {
  return kind === "HS_CODE" ? row.code : row.description;
}
