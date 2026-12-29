import { expect, test } from "@playwright/test";
import { longFixture, richFixture } from "./fixtures.mjs";

const url = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000000";
const paper = (page) =>
  page.frameLocator('iframe[title="Live document preview"]');
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function enterStudio(page, data) {
  await page.route("**/api/shared-link/inspect", (route) =>
    route.fulfill({
      json: {
        ok: true,
        canonicalUrl: url,
        retrieval: "complete",
        conversionReady: true,
        message: "Ready",
        conversation: { ...data, url, capturedUrl: url },
      },
    }),
  );
  await page.goto("/");
  await page.locator("#shared-link").fill(url);
  await button(page, "Import conversation").click();
  await expect(paper(page).locator(".message")).toHaveCount(
    data.messages.length,
  );
}

test("only the studio paper permits same-origin framing and blocks third-party images", async ({
  request,
}) => {
  for (const path of ["/", "/print", "/print/studio"]) {
    const response = await request.get(path);
    const headers = response.headers();
    const embedded = path === "/print/studio";
    expect(headers["x-frame-options"]).toBe(embedded ? "SAMEORIGIN" : "DENY");
    expect(headers["content-security-policy"]).toContain(
      embedded ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    );
    if (embedded)
      expect(headers["content-security-policy"]).toContain(
        "img-src 'self' data:",
      );
  }
});

test("rich content follows real print preferences without opening a tab", async ({
  page,
  context,
}) => {
  await enterStudio(page, richFixture());
  const frame = paper(page);
  await expect(frame.locator("table")).toBeVisible();
  await expect(frame.locator(".katex")).toHaveCount(2);
  await expect(frame.locator("pre code")).toContainText("const value");
  await expect(frame.locator("#studio-paper a[href]")).toHaveCount(0);
  await expect(frame.locator('img[src^="data:image/svg"]')).toHaveCount(1);
  await page.getByLabel("Page theme").selectOption("dark");
  await page.getByLabel("Paper size").selectOption("Letter");
  await page.getByLabel(/Body font size/).fill("15");
  await page
    .getByRole("combobox", { name: "Messages", exact: true })
    .selectOption("assistant");
  await expect(frame.locator(".message-user")).toHaveCount(0);
  await expect(frame.locator(".theme-dark")).toHaveCSS("font-size", "20px");
  await expect(frame.locator(".theme-dark")).toHaveCSS("width", "816px");
  await button(page, "Reset to defaults").click();
  await expect(frame.locator(".message")).toHaveCount(2);
  await expect(frame.locator(".theme-light")).toBeVisible();
  expect(context.pages()).toHaveLength(1);
});

test("long conversation supports estimated page jumps, zoom and last turn", async ({
  page,
}) => {
  await enterStudio(page, longFixture(120));
  const viewport = page.getByLabel("Scrollable document preview");
  await button(page, "Next page").click();
  await expect
    .poll(() => viewport.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(300);
  await button(page, "Previous page").click();
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBe(0);
  const frame = page.locator('iframe[title="Live document preview"]');
  const before = await frame.evaluate((el) => el.style.transform);
  await button(page, "Zoom in").click();
  await expect
    .poll(() => frame.evaluate((el) => el.style.transform))
    .not.toBe(before);
  await button(page, "Fit width").click();
  await expect
    .poll(() => frame.evaluate((el) => el.style.transform))
    .toBe(before);
  await viewport.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(button(page, "Next page")).toBeDisabled();
  await expect(paper(page).locator(".message").last()).toContainText(
    "LONG_CHAT_TURN",
  );
});

test("mobile studio fits, handles an empty filter and recovers without losing input", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/features/text-to-pdf");
  await page.locator("#paste-content").fill("Assistant:\nOnly one answer.");
  await button(page, "Import pasted content").click();
  const frame = paper(page);
  await expect(frame.locator(".message")).toHaveCount(1);
  await page
    .getByRole("combobox", { name: "Messages", exact: true })
    .selectOption("user");
  await expect(
    page.getByText("No printable messages match the chosen filter."),
  ).toBeVisible();
  await expect(frame.locator(".message")).toHaveCount(0);
  await button(page, "Reset to defaults").click();
  await expect(frame.locator(".message")).toHaveText(/Only one answer/);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test("Mermaid renders in the embedded paper in both themes", async ({
  page,
}) => {
  await page.goto("/features/text-to-pdf");
  await page
    .locator("#paste-content")
    .fill("Assistant:\n```mermaid\nflowchart LR\n A[Read] --> B[Export]\n```");
  await button(page, "Import pasted content").click();
  const frame = paper(page);
  await expect(frame.locator(".diagram-block svg")).toBeVisible();
  await page.getByLabel("Page theme").selectOption("dark");
  await expect(frame.locator(".theme-dark .diagram-block svg")).toBeVisible();
  await expect(page.locator(".diagram-measurement")).toHaveCount(0);
});

test("Studio defers primary and backup image hosts until print", async ({
  page,
}) => {
  const data = richFixture();
  data.messages[1].blocks.push({
    type: "image",
    mediaKind: "image",
    sourceType: "remote",
    src: "https://example.org/illustration.png",
    alternateSources: ["https://example.org/fallback.png"],
    alt: "Illustration",
  });
  const requests = [];
  await page.route("https://example.org/**", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await enterStudio(page, data);
  await expect(paper(page).locator(".media-placeholder")).toContainText(
    "loads in print preview",
  );
  await page.getByLabel("Page theme").selectOption("dark");
  await expect(
    paper(page).locator(".theme-dark .media-placeholder"),
  ).toBeVisible();
  await expect(paper(page).locator('img[src^="http"]')).toHaveCount(0);
  expect(requests).toEqual([]);
});
