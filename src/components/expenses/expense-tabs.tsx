import { LinkTabs } from "@/components/common/link-tabs";

export function ExpenseTabs({ active }: { active: "expenses" | "recurring" }) {
  return (
    <LinkTabs
      label="Expense sections"
      items={[
        { href: "/expenses", label: "Expenses", active: active === "expenses" },
        { href: "/expenses/recurring", label: "Recurring", active: active === "recurring" },
      ]}
    />
  );
}
