// Run with Node 22+ and the repository's Playwright Chromium installation.
// Synthetic input only. No account, upload or external conversation required.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const [base, mode] = process.argv.slice(2);
const modes = {
  enabled: "enabled-by-configuration",
  disabled: "disabled-by-default",
  vercel: "blocked-by-vercel-policy",
};
assert.ok(base && Object.hasOwn(modes, mode),
  "Usage: node scripts/check-deployment.mjs <origin> enabled|disabled|vercel");
const url = new URL(base);
assert.ok(url.protocol === "https:" ||
  (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)));
assert.ok(!url.username && !url.password && url.pathname === "/" && !url.search && !url.hash);
const { origin } = url;

async function check(path) {
  const response = await fetch(origin + path, {
    redirect: "error",
    signal: AbortSignal.timeout(90000),
  });
  assert.equal(response.status, 200, path + " failed with HTTP " + response.status);
  return response.json();
}

assert.equal((await check("/api/health")).status, "ok");
const service = await check("/api/shared-link/inspect");
assert.equal(service.retrieval, modes[mode],
  "Unexpected share retrieval mode: " + service.retrieval);
console.log("Healthy. Share retrieval:", service.retrieval);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(origin + "/features/text-to-pdf");
  await page.locator("#paste-content").waitFor();
  const marker = "Cobalt print verification";
  await page.locator("#paste-content").fill("User:\nPrint check\n\nAssistant:\n## " + marker);
  await page.getByRole("button", { name: "Import pasted content", exact: true }).click();
  const [preview] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: /Open print preview/ }).click(),
  ]);
  await preview.locator(".print-toolbar button.primary:enabled").waitFor();
  assert.equal(new URL(preview.url()).origin, origin);
  assert.ok((await preview.locator("article").allTextContents()).join(" ").includes(marker));
  const pdf = await preview.pdf({ printBackground: true, preferCSSPageSize: true });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 1000);
  assert.deepEqual(errors, []);
  console.log("PDF Studio generated", pdf.length, "bytes using synthetic text.");
} finally {
  await browser.close();
}
