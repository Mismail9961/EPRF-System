"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ConfirmAction } from "@/components/common/confirm-action";
import { ComboboxField, DateField, MoneyField, type Option, SelectField, TextField, TextareaField } from "@/components/forms/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { FREQUENCY_LABELS, RECURRENCE_FREQUENCIES, type RecurringExpenseInput, recurringExpenseSchema } from "@/lib/validations/expenses";
import { deleteRecurringExpense, runDueRecurringExpenses, saveRecurringExpense, setRecurringExpenseActive } from "@/server/actions/expenses";
import { reach } from "@/lib/reach";

export interface RecurringOptions {
  banks: Option[];
  accounts: Option[];
  taxRates: Option[];
  jobs: Option[];
}

const FREQUENCIES = RECURRENCE_FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABELS[f] }));

export function RecurringDialog({ options, initial, today }: { options: RecurringOptions; initial?: RecurringExpenseInput; today: string }) {
  const editing = Boolean(initial?.id);
  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${initial?.name}`}><Pencil className="size-4" /></Button>
        ) : (
          <Button><Plus className="size-4" aria-hidden="true" />New recurring expense</Button>
        )
      }
      title={editing ? `Edit ${initial?.name}` : "New recurring expense"}
      description="Rent, subscriptions and other fixed costs. Each time one falls due, Post due expenses records it as an expense."
      schema={recurringExpenseSchema}
      defaultValues={
        initial ?? {
          id: "",
          name: "",
          frequency: "MONTHLY",
          startDate: today,
          endDate: "",
          bankAccountId: options.banks[0]?.value ?? "",
          expenseAccountId: "",
          amount: "",
          taxRateId: "",
          jobId: "",
          description: "",
        }
      }
      action={saveRecurringExpense}
      successMessage={editing ? "Saved." : "Recurring expense created."}
      wide
    >
      <TextField name="name" label="Name" required placeholder="Office rent" />
      <SelectField name="frequency" label="Repeats" options={FREQUENCIES} required />
      <DateField name="startDate" label="First due on" required />
      <DateField name="endDate" label="Ends on" description="Leave blank to repeat until paused." />
      <SelectField name="bankAccountId" label="Paid from" options={options.banks} required />
      <ComboboxField name="expenseAccountId" label="Expense account" options={options.accounts} placeholder="Choose account" required />
      <MoneyField name="amount" label="Amount before tax" required />
      <SelectField name="taxRateId" label="Tax" options={options.taxRates} allowEmpty emptyLabel="No tax" />
      {options.jobs.length > 0 ? <ComboboxField name="jobId" label="Job" options={options.jobs} allowEmpty placeholder="Optional" className="sm:col-span-2" /> : null}
      <TextareaField name="description" label="Description" rows={2} className="sm:col-span-2" />
    </FormDialog>
  );
}

export function RecurringRowActions({ id, name, isActive, canEdit, canDelete }: { id: string; name: string; isActive: boolean; canEdit: boolean; canDelete: boolean }) {
  return (
    <div className="flex justify-end gap-1">
      {canEdit ? (
        <ConfirmAction
          label={isActive ? "Pause" : "Resume"}
          ariaLabel={`${isActive ? "Pause" : "Resume"} ${name}`}
          title={isActive ? `Pause ${name}?` : `Resume ${name}?`}
          description={isActive ? "Nothing more is posted until you resume it." : "Runs due from its next date will post the next time you post due expenses."}
          action={setRecurringExpenseActive}
          input={{ id, isActive: !isActive }}
          successMessage={isActive ? "Paused." : "Resumed."}
          variant="ghost"
          size="icon-sm"
          icon={isActive ? <Pause className="size-4" /> : <Play className="size-4" />}
        />
      ) : null}
      {canDelete ? (
        <ConfirmAction
          label="Delete"
          ariaLabel={`Delete ${name}`}
          title={`Delete ${name}?`}
          description="Only a schedule that has never posted can be deleted."
          action={deleteRecurringExpense}
          input={{ id }}
          successMessage="Deleted."
          variant="ghost"
          size="icon-sm"
          destructive
          icon={<Trash2 className="size-4" />}
        />
      ) : null}
    </div>
  );
}

export function RunDueButton({ dueCount }: { dueCount: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const result = await reach(runDueRecurringExpenses({}));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { posted, failed } = result.data;
      if (posted > 0) toast.success(`Posted ${posted} expense${posted === 1 ? "" : "s"}.`);
      for (const f of failed) toast.error(`${f.name}: ${f.error}`);
      if (posted === 0 && failed.length === 0) toast.info("Nothing is due.");
      router.refresh();
    });
  return (
    <Button variant="outline" onClick={run} disabled={pending || dueCount === 0}>
      <RefreshCw className={pending ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
      {dueCount > 0 ? `Post due expenses (${dueCount})` : "Nothing due"}
    </Button>
  );
}
