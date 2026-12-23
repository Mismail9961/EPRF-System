import { expect, test } from "@playwright/test";

import { signUp } from "./helpers";

/** A PNG of random noise: about the hardest picture to make smaller. */
const noise = (side: number) =>
  `(async () => {
    const c = document.createElement("canvas"); c.width = c.height = ${side};
    const x = c.getContext("2d"); const d = x.createImageData(${side}, ${side});
    for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, i + 65536));
    x.putImageData(d, 0, 0);
    const b = await new Promise((r) => c.toBlob(r, "image/png"));
    const u = new Uint8Array(await b.arrayBuffer()); let s = "";
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  })()`;

test("a large logo is made small enough to send, and a refusal is readable", async ({ page }) => {
  await signUp(page, "Logo Company");
  await page.goto("/settings/company");
  await expect(page.getByText(/under 4 MB/)).toBeVisible();
  const buffer = Buffer.from((await page.evaluate(noise(1500))) as string, "base64");
  expect(buffer.length).toBeGreaterThan(4.5 * 1024 * 1024);

  // Storage is not connected in tests, so stand in for it and look at what was sent.
  let sent = 0;
  await page.route("**/api/upload", async (route) => {
    sent = route.request().postDataBuffer()?.length ?? 0;
    await route.fulfill({ status: 413, contentType: "text/plain", body: "Request Entity Too Large" });
  });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "logo.png", mimeType: "image/png", buffer });
  await expect(page.getByText("That file is too large. Files must be 4 MB or smaller.")).toBeVisible();
  expect(sent).toBeGreaterThan(0);
  expect(sent).toBeLessThan(4.5 * 1024 * 1024);
});

test("item photos and receipts say how big a file can be", async ({ page }) => {
  await signUp(page, "Hint Company");
  for (const path of ["/items/new", "/expenses/new"]) {
    await page.goto(path);
    await expect(page.getByText(/under 4 MB/)).toBeVisible();
  }
});
