import { expect, test } from "@playwright/test";

import { signUp } from "./helpers";

test("public pages send signed-in people on, and a dead session back to sign in", async ({ page, context, baseURL }) => {
  await signUp(page, "Session Company");

  for (const path of ["/", "/login", "/signup"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/home$/);
  }
  await page.goto("/login?next=/reports");
  await expect(page).toHaveURL(/\/reports$/);
  await page.goto("/login?next=//example.com");
  await expect(page).toHaveURL(`${baseURL}/home`);

  // Search loads when it is first used, from the keyboard too.
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search pages/).fill("trial");
  await page.getByRole("option", { name: /Reports/ }).or(page.getByText("Nothing matched that search.")).first().waitFor();
  await page.keyboard.press("Escape");

  // A cookie that no longer opens a session must not bounce between /home and /login.
  const cookies = await context.cookies();
  await context.clearCookies();
  await context.addCookies(cookies.filter((c) => c.name.includes("session_token")).map((c) => ({ ...c, value: "gone.invalid" })));
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?expired=1$/);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await page.goto("/signup");
  await expect(page).toHaveURL(/\/signup$/);
});

test("people can change their own name and password", async ({ page }) => {
  await signUp(page, "Profile Company");
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "My profile" }).click();
  await page.getByLabel("Full name").fill("Renamed Owner");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Name saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "RO, account menu" })).toBeVisible();

  await page.getByLabel("Current password").fill("Not-the-password-1");
  await page.getByLabel(/^New password(?! again)/).fill("Another-horse-battery-7");
  await page.getByLabel("New password again").fill("Another-horse-battery-7");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /password/i })).toBeVisible();
  await page.getByLabel("Current password").fill("Correct-horse-battery-9");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText(/Password changed/)).toBeVisible();
});

test("a lost connection says so and keeps the form", async ({ page, context }) => {
  await signUp(page, "Offline Company");
  await page.goto("/jobs/new");
  await page.getByLabel("Name", { exact: false }).first().fill("Shop fit-out");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Create job" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not reach Ledgerly" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Create job" }).click();
  await page.waitForURL(/\/jobs\/(?!new)[^/]+$/);
});

test("signing out closes the app", async ({ page }) => {
  await signUp(page, "Leaving Company");
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/home");
  await expect(page).toHaveURL(/\/login/);
});

test("a change shows at once on a page opened moments before", async ({ page }) => {
  await signUp(page, "Fresh Company");
  await page.goto("/jobs");
  await expect(page.getByText("No jobs yet.")).toBeVisible();
  await page.getByRole("link", { name: "New job" }).click();
  await page.getByLabel("Name", { exact: false }).first().fill("Shop fit-out");
  await page.getByRole("button", { name: "Create job" }).click();
  await page.waitForURL(/\/jobs\/(?!new)[^/]+$/);
  await page.getByRole("link", { name: "Job Center" }).first().click();
  await expect(page.getByRole("link", { name: "Shop fit-out" }).first()).toBeVisible();
});
