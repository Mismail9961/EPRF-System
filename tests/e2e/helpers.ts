import { type Page } from "@playwright/test";

export async function signUp(page: Page, name: string) {
  const id = Date.now().toString(36) + Math.floor(Math.random() * 1000);
  await page.goto("/signup");
  await page.getByLabel("Full name").fill("Test Owner");
  await page.getByLabel("Work email").fill(`owner-${id}@ledgerly.test`);
  await page.getByLabel("Password", { exact: true }).fill("Correct-horse-battery-9");
  await page.getByLabel("Company name").fill(`${name} ${id}`);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/home/);
}

export async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: new RegExp(option) }).click();
}

/** Text of each cell in the first row that matches, once the row has arrived: pages stream in after they load. */
export async function cells(page: Page, name: RegExp) {
  const row = page.getByRole("row").filter({ hasText: name }).first();
  await row.waitFor();
  return (await row.getByRole("cell").allTextContents()).map((s) => s.trim());
}
