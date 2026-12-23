import { type Page, expect, test } from "@playwright/test";

import { cells, choose, signUp } from "./helpers";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const now = new Date();
// Last month: complete, whatever day the test runs on.
const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
const monday = new Date(first.getTime() + ((8 - first.getUTCDay()) % 7) * 86_400_000);
const day = (n: number) => iso(new Date(monday.getTime() + n * 86_400_000));

async function confirm(page: Page, open: string, action: string | RegExp = open) {
  await page.getByRole("button", { name: open, exact: true }).first().click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: action }).last().click();
  await expect(dialog).toBeHidden();
}

test("an employee's absence and unpaid leave reduce the pay that is posted and paid", async ({ page }) => {
  await signUp(page, "Payroll Company");

  // 26,000 over 26 working days: 1,000 a day. House rent (45%) and medical (10%) come as standard: 40,300 gross, too little to be taxed.
  await page.goto("/employees/new");
  await page.getByLabel("First name").fill("Nadia");
  await page.getByLabel("Joining date").fill(iso(first));
  await page.getByLabel(/Basic salary/).fill("26000");
  await page.getByRole("button", { name: "Add employee" }).click();
  await page.waitForURL(/\/employees\/(?!new)[^/]+$/);

  // Absent on the Monday.
  await page.goto(`/employees/attendance?date=${day(0)}`);
  await page.getByLabel("Status for Nadia").selectOption("ABSENT");
  await page.getByRole("button", { name: "Save attendance" }).click();
  await expect(page.getByRole("button", { name: "Save attendance" })).toBeDisabled();

  // Tuesday and Wednesday on unpaid leave.
  await page.goto("/employees/leave");
  await page.getByRole("button", { name: "New request" }).click();
  await choose(page, "Employee", "Nadia");
  await choose(page, "Leave type", "Unpaid Leave");
  await page.getByLabel("First day").fill(day(1));
  await page.getByLabel("Last day").fill(day(2));
  await page.getByRole("button", { name: "Request leave" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await confirm(page, "Approve");
  await page.goto(`/employees/attendance?date=${day(1)}`);
  await expect(page.getByLabel("Status for Nadia")).toHaveValue("LEAVE");

  // Draft, approve, post.
  await page.goto(`/employees/periods?year=${first.getUTCFullYear()}`);
  await page.getByRole("button", { name: "Add a year" }).click();
  await page.getByRole("button", { name: "Add periods" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const period = page.getByRole("row").filter({ hasText: first.toLocaleString("en", { month: "long", timeZone: "UTC" }) });
  await period.getByRole("button", { name: "Run payroll" }).click();
  await page.getByRole("alertdialog").getByRole("button").last().click();
  await page.waitForURL(/\/employees\/generation$/);
  await page.getByRole("row").getByRole("link").first().click();
  await page.waitForURL(/\/employees\/generation\/[^/]+$/);
  await confirm(page, "Approve");
  await confirm(page, "Post to ledger", /post/i);

  // Three days off at 1,000 each.
  await page.goto(`/reports/payslip-register?from=${iso(first)}&to=${iso(last)}`);
  const slip = await cells(page, /Nadia/);
  expect([slip[3], slip[4], slip[9]]).toEqual(["40,300.00", "3,000.00", "37,300.00"]);

  await page.goto("/employees/salary-payments");
  await page.getByLabel("Pay Nadia").check();
  await page.getByRole("button", { name: /^Pay 1 salary/ }).click();
  // It leaves the waiting list and joins the paid one.
  await expect(page.getByLabel("Pay Nadia")).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "Nadia" })).toContainText("37,300.00");
  await page.goto("/reports/cash-flow");
  expect((await cells(page, /Salaries paid/))[1]).toBe("(37,300.00)");
  await page.goto("/reports/trial-balance");
  await expect(page.getByText("Debits equal credits.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Salaries Payable" })).toHaveCount(0);
});

test("an expense tagged with a job shows in what the job earned", async ({ page }) => {
  await signUp(page, "Job Company");
  await page.goto("/jobs/new");
  await page.getByLabel("Name", { exact: false }).first().fill("Shop fit-out");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.waitForURL(/\/jobs\/(?!new)[^/]+$/);
  const job = page.url();

  await page.goto("/expenses/new");
  await choose(page, "Expense account", "Repairs & Maintenance");
  await choose(page, "Job", "Shop fit-out");
  await page.getByLabel("Amount before tax").fill("1500");
  await page.getByRole("button", { name: "Post expense" }).click();
  await page.waitForURL(/\/expenses\/(?!new)[^/]+$/);
  await expect(page.getByRole("link", { name: /Shop fit-out/ })).toBeVisible();

  await page.goto(job);
  await expect(page.getByText("1,500.00").first()).toBeVisible();
  await page.goto("/reports/job-profitability");
  const row = await cells(page, /Shop fit-out/);
  expect([row[3], row[4], row[5]]).toEqual(["0.00", "1,500.00", "(1,500.00)"]);
});
