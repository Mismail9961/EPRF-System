import { expect, test } from "@playwright/test";

import { cells, choose, signUp } from "./helpers";

test("a new company sells, is paid, and its statements agree", async ({ page }) => {
  // Sign up: the company arrives with its chart of accounts.
  await signUp(page, "Test Company");
  await page.goto("/accounts");
  await expect(page.getByText("Accounts Receivable").first()).toBeVisible();

  // Customer.
  await page.goto("/customers/new");
  await page.getByLabel("Customer name").fill("Corner Shop");
  await page.getByRole("button", { name: "Save customer" }).click();
  await page.waitForURL(/\/customers\/(?!new)[^/]+$/);

  // Item: 10 in stock at 600, sold at 1,000 with 18% sales tax.
  await page.goto("/items/new");
  await page.getByLabel("Name", { exact: false }).first().fill("Desk Lamp");
  await page.getByLabel("Sale price").fill("1000");
  await choose(page, "Sales tax", "Sales Tax 18%");
  await page.getByLabel("Purchase price").fill("600");
  await page.getByLabel(/ quantity$/).first().fill("10");
  await page.getByLabel(/ unit cost$/).first().fill("600");
  await page.getByRole("button", { name: "Save item" }).click();
  await page.waitForURL(/\/items\/(?!new)[^/]+$/);

  // Invoice for two: 2,000 plus 360 tax.
  await page.goto("/sales/invoice/new");
  await choose(page, "Customer", "Corner Shop");
  await choose(page, "Line 1 item", "Desk Lamp");
  await page.getByLabel("Line 1 quantity").fill("2");
  await expect(page.getByText("2,360.00").first()).toBeVisible();
  await page.getByRole("button", { name: /approve/i }).click();
  await page.waitForURL(/\/sales\/invoice\/(?!new)[^/]+$/);

  // Paid in full, from the invoice.
  await page.getByRole("link", { name: "Receive payment" }).click();
  await expect(page.getByLabel("Amount received")).toHaveValue("2360.00");
  await page.getByRole("button", { name: "Receive payment" }).click();
  await page.waitForURL(/\/bank\/receive-payment\/(?!new)[^/]+$/);

  // The trial balance balances, and the receivable is gone.
  await page.goto("/reports/trial-balance");
  await expect(page.getByText("Debits equal credits.")).toBeVisible();
  const [, debit, credit] = await cells(page, /^Total/);
  expect(debit).toBe(credit);
  await expect(page.getByRole("row").filter({ hasText: "Accounts Receivable" })).toHaveCount(0);

  // The profit and loss shows the sale and what it cost.
  await page.goto("/reports/profit-and-loss");
  expect((await cells(page, /Sales Revenue/))[1]).toBe("2,000.00");
  expect((await cells(page, /Cost of Goods Sold/))[1]).toBe("1,200.00");
  expect((await cells(page, /^Net profit/))[1]).toBe("800.00");

  // So does the balance sheet, and the exports work.
  await page.goto("/reports/balance-sheet");
  await expect(page.getByText("Assets equal liabilities and equity.")).toBeVisible();
  for (const [format, type] of [["pdf", "application/pdf"], ["xlsx", "spreadsheetml"], ["csv", "text/csv"]] as const) {
    const res = await page.request.get(`/api/reports/profit-and-loss?format=${format}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain(type);
  }
});

test("reports are closed to visitors who are not signed in", async ({ page }) => {
  await page.goto("/reports/trial-balance");
  await expect(page).toHaveURL(/\/login/);
  const res = await page.request.get("/api/reports/trial-balance?format=csv");
  expect(res.status()).toBe(401);
});
