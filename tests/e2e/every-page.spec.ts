import { spawnSync } from "node:child_process";
import path from "node:path";

import { expect, test } from "@playwright/test";

/**
 * Every page, signed in as the owner of a seeded company with six months of
 * trading: follows each link the app shows, from the sidebar down to the
 * detail pages, and fails on any page that answers 404 or 5xx, shows the
 * error screen, throws in the browser or logs a console error.
 *
 * Detail pages are sampled: two of each kind (".../invoice/:id"), which is
 * enough to render every component a kind of page uses.
 */

const PASSWORD = "Every-page-check-2026";
const SKIP = [/^\/api\//, /^\/admin/, /\.(pdf|csv|xlsx)$/, /\/(print|export|download)(\/|$)/];
const PER_PATTERN = 2;
const MAX_PAGES = 600;

const isId = (segment: string) => /^c[a-z0-9]{20,}$/.test(segment) || /^[0-9a-f-]{32,36}$/.test(segment);
const pattern = (p: string) => p.split("/").map((s) => (isId(s) ? ":id" : s)).join("/");

test("every page opens without an error", async ({ page, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const email = `every-page-${Date.now().toString(36)}@ledgerly.test`;

  // The seed posts through the app's own services, so its ledger is as real as a customer's.
  const seed = spawnSync("npx", ["tsx", "--tsconfig", "prisma/tsconfig.json", "prisma/seed.ts"], {
    cwd: path.resolve(__dirname, "../.."),
    env: { ...process.env, DATABASE_URL: process.env.E2E_DATABASE_URL, DATABASE_URL_UNPOOLED: process.env.E2E_DATABASE_URL, SEED_EMAIL: email, SEED_PASSWORD: PASSWORD },
    encoding: "utf8",
  });
  expect(seed.status, seed.stderr || seed.stdout).toBe(0);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/home/);

  const problems: string[] = [];
  let current = "";
  page.on("pageerror", (e) => problems.push(`${current}: browser error: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`${current}: console error: ${m.text().slice(0, 300)}`);
  });
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (url.origin === new URL(baseURL!).origin && r.status() >= 500) problems.push(`${current}: ${r.status()} from ${url.pathname}`);
  });

  const queue = ["/home"];
  const seen = new Set<string>(queue);
  const perPattern = new Map<string, number>();
  let visited = 0;

  while (queue.length > 0 && visited < MAX_PAGES) {
    const target = queue.shift()!;
    current = target;
    visited += 1;
    const response = await page.goto(target, { waitUntil: "networkidle" });
    const status = response?.status() ?? 0;
    if (status >= 400) problems.push(`${target}: answered ${status}`);
    if (await page.getByRole("heading", { name: "Something went wrong" }).isVisible()) problems.push(`${target}: shows the error screen`);
    if (await page.getByRole("heading", { name: "We could not find that page" }).isVisible()) problems.push(`${target}: links to a missing page`);

    const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href") ?? ""));
    for (const href of hrefs) {
      if (!href.startsWith("/") || href.startsWith("//")) continue;
      // Visit the link as the app wrote it (some pages need their query), but count each path once.
      const withQuery = href.split("#")[0]!;
      const pathOnly = withQuery.split("?")[0]!;
      if (!pathOnly || SKIP.some((r) => r.test(pathOnly)) || seen.has(pathOnly)) continue;
      const key = pattern(pathOnly);
      const n = perPattern.get(key) ?? 0;
      if (key !== pathOnly && n >= PER_PATTERN) continue;
      perPattern.set(key, n + 1);
      seen.add(pathOnly);
      queue.push(withQuery);
    }
  }

  console.log(`Visited ${visited} pages (${perPattern.size} kinds).`);
  expect(visited).toBeGreaterThan(50);
  expect(problems, problems.join("\n")).toEqual([]);
});
