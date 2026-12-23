"use client";

import type { ReactNode } from "react";

import { ComboboxField, DateField, MoneyField, type Option, SelectField, SwitchField, TextField, TextareaField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { type LeaveTypeInput, leaveEntitlementSchema, leaveRequestSchema, leaveTypeSchema } from "@/lib/validations/payroll";
import { createLeaveRequest, saveLeaveEntitlement, saveLeaveType } from "@/server/actions/payroll";

export function LeaveRequestDialog({ trigger, employees, leaveTypes, today }: { trigger: ReactNode; employees: Option[]; leaveTypes: Option[]; today: string }) {
  return (
    <FormDialog
      trigger={trigger}
      title="New leave request"
      description="Weekly days off inside the dates are not counted. Attendance changes once the request is approved."
      schema={leaveRequestSchema}
      defaultValues={{ employeeId: "", leaveTypeId: leaveTypes[0]?.value ?? "", startDate: today, endDate: today, reason: "" }}
      action={createLeaveRequest}
      successMessage="Leave requested."
      submitLabel="Request leave"
    >
      <ComboboxField name="employeeId" label="Employee" options={employees} required className="sm:col-span-2" />
      <SelectField name="leaveTypeId" label="Leave type" options={leaveTypes} required className="sm:col-span-2" />
      <DateField name="startDate" label="First day" required />
      <DateField name="endDate" label="Last day" required />
      <TextareaField name="reason" label="Reason" rows={2} className="sm:col-span-2" />
    </FormDialog>
  );
}

export function LeaveTypeDialog({ trigger, leaveType }: { trigger: ReactNode; leaveType?: LeaveTypeInput }) {
  return (
    <FormDialog
      trigger={trigger}
      title={leaveType ? `Edit ${leaveType.name}` : "New leave type"}
      schema={leaveTypeSchema}
      defaultValues={leaveType ?? { id: "", name: "", daysPerYear: "", isPaid: true, isActive: true }}
      action={saveLeaveType}
      successMessage="Leave type saved."
    >
      <TextField name="name" label="Name" required />
      <MoneyField name="daysPerYear" label="Days per year" placeholder="0" required description="Each employee's default entitlement." />
      <SwitchField name="isPaid" label="Paid" description="Unpaid leave is deducted from salary." />
      <SwitchField name="isActive" label="In use" description="Turn off to stop offering it." />
    </FormDialog>
  );
}

export function EntitlementDialog({ trigger, title, ...ids }: { trigger: ReactNode; title: string; employeeId: string; leaveTypeId: string; year: number; entitled: string }) {
  return (
    <FormDialog trigger={trigger} title={title} description="Overrides the leave type's days per year for this employee and year." schema={leaveEntitlementSchema} defaultValues={ids} action={saveLeaveEntitlement} successMessage="Entitlement saved.">
      <MoneyField name="entitled" label="Days entitled" required placeholder="0" />
    </FormDialog>
  );
}
