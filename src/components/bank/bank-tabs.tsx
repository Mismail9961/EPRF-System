import { LinkTabs } from "@/components/common/link-tabs";

export function ReconciliationTabs({ active }: { active: "reconciliations" | "statements" }) {
  return (
    <LinkTabs
      label="Reconciliation sections"
      items={[
        { href: "/bank/reconciliation", label: "Reconciliations", active: active === "reconciliations" },
        { href: "/bank/reconciliation/statements", label: "Statement lines", active: active === "statements" },
      ]}
    />
  );
}
