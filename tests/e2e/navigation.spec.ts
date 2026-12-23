import { expect, test } from "@playwright/test";

import { signUp } from "./helpers";

test("a link always opens its page on the first click", async ({ page, context }) => {
  await signUp(page, "Clicking Company");
  // Without NavigationNudge about one click in six does nothing, so 24 clean ones in a row are no accident.
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let i = 0; i < 6; i++) {
        const tab = await context.newPage();
        await tab.goto("/customers");
        await tab.waitForTimeout(300);
        await tab.getByRole("link", { name: "New customer" }).first().click();
        await expect(tab.getByLabel("Customer name")).toBeVisible({ timeout: 6_000 });
        await tab.close();
      }
    }),
  );
});
