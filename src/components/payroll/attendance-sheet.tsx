"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { StatusBadge } from "@/components/common/status-badge";
import type { Option } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ATTENDANCE_LABELS, ATTENDANCE_STATUSES, type AttendanceInput } from "@/lib/validations/payroll";
import { saveAttendance } from "@/server/actions/payroll";
import { reach } from "@/lib/reach";

type Status = AttendanceInput["rows"][number]["status"];

export interface SheetRow {
  employeeId: string;
  code: string;
  name: string;
  department: string;
  recorded: boolean;
  status: Status;
  overtimeHours: string;
  leaveTypeId: string;
  note: string;
}

const control =
  "border-input bg-background focus-visible:ring-ring/50 h-9 w-full rounded-md border px-2 text-sm focus-visible:ring-[3px] focus-visible:outline-none disabled:opacity-60";
const cell = "md:table-cell md:px-3 md:py-2 md:align-middle";

/** One day, one row per employee. Everyone starts as Present, so only the exceptions need a click. */
export function AttendanceSheet({ date, rows: initial, leaveTypes, readOnly }: { date: string; rows: SheetRow[]; leaveTypes: Option[]; readOnly: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const unsaved = rows.filter((r) => !r.recorded).length;

  const set = (id: string, patch: Partial<SheetRow>) => {
    setDirty(true);
    setRows((list) => list.map((r) => (r.employeeId === id ? { ...r, ...patch } : r)));
  };
  const setAll = (status: Status) => {
    setDirty(true);
    setRows((list) => list.map((r) => ({ ...r, status, leaveTypeId: "" })));
  };

  function save() {
    const missing = rows.find((r) => r.status === "LEAVE" && !r.leaveTypeId);
    if (missing) {
      setError(`Choose a leave type for ${missing.name}.`);
      return;
    }
    setError(null);
    start(async () => {
      const result = await reach(saveAttendance({ date, rows: rows.map(({ employeeId, status, overtimeHours, leaveTypeId, note }) => ({ employeeId, status, overtimeHours, leaveTypeId, note })) }));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDirty(false);
      setRows((list) => list.map((r) => ({ ...r, recorded: true })));
      toast.success("Attendance saved.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-sm">Set everyone to</span>
          {(["PRESENT", "HOLIDAY", "WEEKEND"] as const).map((s) => (
            <Button key={s} type="button" variant="outline" size="sm" onClick={() => setAll(s)}>{ATTENDANCE_LABELS[s]}</Button>
          ))}
        </div>
      )}
      <div className="rounded-xl border">
        <table className="block w-full text-sm md:table">
          <thead className="bg-muted/50 text-muted-foreground hidden text-left md:table-header-group">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Employee</th>
              <th scope="col" className="w-40 px-3 py-2 font-medium">Status</th>
              <th scope="col" className="w-48 px-3 py-2 font-medium">Leave type</th>
              <th scope="col" className="w-28 px-3 py-2 text-right font-medium">Overtime (h)</th>
              <th scope="col" className="px-3 py-2 font-medium">Note</th>
            </tr>
          </thead>
          <tbody className="block divide-y md:table-row-group">
            {rows.map((r) => (
              <tr key={r.employeeId} className="grid grid-cols-2 gap-2 p-3 md:table-row md:p-0">
                <th scope="row" className={cn(cell, "col-span-2 text-left font-normal")}>
                  <span className="font-medium">{r.name}</span>
                  <span className="text-muted-foreground block text-xs">{[r.code, r.department].filter(Boolean).join(" · ")}{r.recorded ? "" : " · not recorded"}</span>
                </th>
                {readOnly ? (
                  <>
                    <td className={cell}>{r.recorded ? <StatusBadge status={r.status} label={ATTENDANCE_LABELS[r.status]} /> : "—"}</td>
                    <td className={cell}>{leaveTypes.find((l) => l.value === r.leaveTypeId)?.label ?? ""}</td>
                    <td className={cn(cell, "tabular md:text-right")}>{r.overtimeHours}</td>
                    <td className={cell}>{r.note}</td>
                  </>
                ) : (
                  <>
                    <td className={cell}>
                      <select aria-label={`Status for ${r.name}`} className={control} value={r.status} onChange={(e) => set(r.employeeId, { status: e.target.value as Status, ...(e.target.value === "LEAVE" ? {} : { leaveTypeId: "" }) })}>
                        {ATTENDANCE_STATUSES.map((s) => <option key={s} value={s}>{ATTENDANCE_LABELS[s]}</option>)}
                      </select>
                    </td>
                    <td className={cell}>
                      <select aria-label={`Leave type for ${r.name}`} className={control} value={r.leaveTypeId} disabled={r.status !== "LEAVE"} onChange={(e) => set(r.employeeId, { leaveTypeId: e.target.value })}>
                        <option value="">{r.status === "LEAVE" ? "Choose" : "—"}</option>
                        {leaveTypes.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                      </select>
                    </td>
                    <td className={cell}>
                      <Input aria-label={`Overtime hours for ${r.name}`} inputMode="decimal" placeholder="Overtime" className="tabular text-right" value={r.overtimeHours} onChange={(e) => set(r.employeeId, { overtimeHours: e.target.value })} />
                    </td>
                    <td className={cell}>
                      <Input aria-label={`Note for ${r.name}`} placeholder="Note" maxLength={200} value={r.note} onChange={(e) => set(r.employeeId, { note: e.target.value })} />
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error ? <p role="alert" className="text-destructive text-sm">{error}</p> : null}
      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} disabled={pending || (!dirty && unsaved === 0)}>{pending ? "Saving…" : "Save attendance"}</Button>
          <span className="text-muted-foreground text-sm" aria-live="polite">{dirty ? "Unsaved changes" : unsaved ? `${unsaved} not recorded yet` : "All recorded"}</span>
        </div>
      )}
    </div>
  );
}
