import { expect, test } from "@playwright/test";

import { signUp } from "./helpers";

test.use({ viewport: { width: 375, height: 800 } });

/** Wide tables scroll inside their own box; the page itself never scrolls sideways. */
test("pages fit a phone screen", async ({ page }) => {
  await signUp(page, "A company with quite a long name");

  for (const path of ["/home", "/dashboard", "/sales/invoice", "/sales/invoice/new", "/customers/new", "/items/new", "/employees/attendance", "/employees/leave", "/jobs/new", "/reports", "/reports/trial-balance", "/reports/general-ledger", "/analytics", "/settings/company"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(extra, `${path} is ${extra}px too wide`).toBeLessThanOrEqual(1);
  }
});
