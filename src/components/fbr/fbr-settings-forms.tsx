"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, PlugZap, Trash2 } from "lucide-react";
import { useFormContext } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmAction } from "@/components/common/confirm-action";
import { SelectField, SwitchField, TextField } from "@/components/forms/fields";
import { ImageUpload } from "@/components/forms/file-upload";
import { FormSection, FormShell } from "@/components/forms/form-shell";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FBR_ENVIRONMENTS, FBR_ENVIRONMENT_LABELS, FBR_SCENARIOS, type FbrEnvironmentName } from "@/lib/fbr/constants";
import { reach } from "@/lib/reach";
import { type FbrSettingsInput, fbrSettingsSchema } from "@/lib/validations/fbr";
import { checkFbrConnection, deleteFbrToken, saveFbrSettings, storeFbrToken } from "@/server/actions/fbr";

import { FbrActionButton } from "./fbr-controls";

function LogoField() {
  const { watch, setValue } = useFormContext<FbrSettingsInput>();
  return (
    <div className="space-y-2 sm:col-span-2">
      <p className="text-sm font-medium">FBR Digital Invoicing logo</p>
      <ImageUpload kind="logo" label="FBR Digital Invoicing logo" value={watch("fbrLogoUrl")} onChange={(url) => setValue("fbrLogoUrl", url, { shouldDirty: true })} />
      <p className="text-muted-foreground text-xs">
        Upload the official logo image FBR/PRAL provide, as PNG or JPG. It prints beside the QR code on every invoice FBR accepts. Until one is uploaded, the words
        “FBR Digital Invoicing System” print there instead.
      </p>
    </div>
  );
}

/** Shown only when the environment picked differs from the saved one. */
function EnvironmentChangeConfirm({ saved, scenariosPassed }: { saved: FbrEnvironmentName; scenariosPassed: number }) {
  const { watch } = useFormContext<FbrSettingsInput>();
  const env = watch("fbrEnvironment");
  if (env === saved) return null;
  const toProduction = env === "PRODUCTION";
  return (
    <div className="border-destructive/40 bg-destructive/5 space-y-2 rounded-lg border p-4 sm:col-span-2" role="alert">
      <p className="text-sm font-medium">{toProduction ? "You are about to go live with FBR" : "You are about to leave production"}</p>
      <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-xs">
        {toProduction ? (
          <>
            <li>Every invoice and credit note approved from now on is reported to FBR as a real tax invoice under the company&apos;s NTN.</li>
            <li>An invoice FBR has accepted cannot be deleted or edited; it can only be reversed with a credit note.</li>
            <li>
              {scenariosPassed > 0
                ? `${scenariosPassed} sandbox scenario${scenariosPassed === 1 ? " has" : "s have"} passed. Make sure every scenario IRIS assigned you is among them.`
                : "No sandbox scenario has passed yet. IRIS issues the production token only once your assigned scenarios pass."}
            </li>
            <li>Check the company NTN, name and address in Company profile match IRIS exactly.</li>
          </>
        ) : (
          <>
            <li>Invoices approved from now on go to FBR&apos;s sandbox only. They are not reported for real and carry no valid FBR number.</li>
            <li>Invoices already accepted in production are not affected.</li>
          </>
        )}
      </ul>
      <SwitchField name="confirmEnvironmentChange" label={toProduction ? "I understand: report live invoices to FBR" : "I understand: stop reporting live invoices"} />
    </div>
  );
}

export function FbrSettingsForm({ defaults, canEdit, provinces, scenariosPassed }: { defaults: FbrSettingsInput; canEdit: boolean; provinces: string[]; scenariosPassed: number }) {
  const { form, onSubmit, formError } = useActionForm({
    schema: fbrSettingsSchema,
    defaultValues: defaults,
    action: saveFbrSettings,
    successMessage: "FBR settings saved.",
    // A confirmation covers one change only; the next one is asked for again.
    onSuccess: () => form.setValue("confirmEnvironmentChange", false),
  });
  const options = (list: readonly string[], current: string) => [...new Set([...list, ...(current ? [current] : [])])].map((v) => ({ value: v, label: v }));
  return (
    <FormShell form={form} onSubmit={onSubmit} formError={formError} submitLabel="Save FBR settings">
      <fieldset disabled={!canEdit} className="space-y-6">
        <FormSection title="Reporting" description="When on, every sale invoice, arrears invoice and credit note is checked with FBR on approval and posted to FBR in real time.">
          <SwitchField name="fbrEnabled" label="Report sales invoices to FBR" description="Needs the company NTN and address, a province and a token for the chosen environment." className="sm:col-span-2" />
          <SelectField name="fbrEnvironment" label="Environment" options={FBR_ENVIRONMENTS.map((e) => ({ value: e, label: FBR_ENVIRONMENT_LABELS[e] }))} description="Sandbox until every assigned scenario passes and IRIS issues the production token." />
          <SelectField name="fbrDefaultScenarioId" label="Default sandbox scenario" allowEmpty emptyLabel="None: choose per invoice" options={FBR_SCENARIOS.map((s) => ({ value: s, label: s }))} />
          <EnvironmentChangeConfirm saved={defaults.fbrEnvironment} scenariosPassed={scenariosPassed} />
        </FormSection>
        <FormSection title="Seller details" description="As registered in IRIS. Name, NTN and address come from Company profile.">
          <SelectField name="fbrProvince" label="Province" required options={options(provinces, defaults.fbrProvince)} description="The province of registration in IRIS; FBR rejects invoices with any other." />
          <TextField name="fbrSoftwareRegNo" label="Software registration number" autoComplete="off" description="Only if FBR issued one, exactly as issued; printed on invoices." />
          <TextField name="fbrBusinessNature" label="Business nature" description="What you chose in IRIS; it decides your sandbox scenarios." />
          <TextField name="fbrSector" label="Sector" />
        </FormSection>
        <FormSection title="Printed invoice">
          <LogoField />
        </FormSection>
      </fieldset>
    </FormShell>
  );
}

/** Paste a token from IRIS. It goes to the server once and is never shown again. */
export function FbrTokenCard({ environment, savedAt, canEdit, active }: { environment: FbrEnvironmentName; savedAt: string | null; canEdit: boolean; active: boolean }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [pending, start] = useTransition();
  const name = environment === "SANDBOX" ? "Sandbox" : "Production";
  const save = () =>
    start(async () => {
      const r = await reach(storeFbrToken({ environment, token }));
      if (!r.ok) {
        toast.error(r.fieldErrors?.token?.[0] ?? r.error);
        return;
      }
      setToken("");
      toast.success(`${name} token saved.`);
      router.refresh();
    });
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          {name} token {active ? <span className="text-primary text-xs font-normal">(in use)</span> : null}
        </p>
        <p className="text-muted-foreground text-xs">{savedAt ? `Saved ${savedAt}. Stored encrypted; it is never shown again.` : "Not saved"}</p>
      </div>
      {canEdit ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={`token-${environment}`}>{savedAt ? "Replace with a new token" : "Paste the token from IRIS"}</Label>
            <Input id={`token-${environment}`} type="password" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={token} onChange={(e) => setToken(e.target.value)} placeholder={`${name} token from IRIS → Digital Invoicing`} />
          </div>
          <p className="text-muted-foreground text-xs">
            Paste the {name.toLowerCase()} token only, from IRIS → Digital Invoicing → {name} Environment. Never share it by email or chat: anyone with it can report invoices under your NTN.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={save} disabled={pending || token.trim().length === 0}>
              <KeyRound className="size-4" aria-hidden="true" />
              Save token
            </Button>
            {savedAt ? <FbrActionButton label="Test connection" icon={<PlugZap className="size-4" aria-hidden="true" />} action={checkFbrConnection} input={{ environment }} /> : null}
            {savedAt ? (
              <ConfirmAction
                label="Remove"
                icon={<Trash2 className="size-4" aria-hidden="true" />}
                destructive
                title={`Remove the ${name.toLowerCase()} token?`}
                description="Ledgerly will no longer be able to reach FBR with it. Invoices already accepted are not affected."
                confirmLabel="Remove token"
                action={deleteFbrToken}
                input={{ environment }}
                successMessage="Token removed."
              />
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
