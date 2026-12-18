import { expect, test } from "@playwright/test";

const button = (page, name) => page.getByRole("button", { name, exact: true });

test("sample controls stay separate from the website theme and real imports", async ({
  page,
}) => {
  const requests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/")) requests.push(request.url());
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const theme = page.getByLabel("Website theme");
  await expect(theme).toHaveValue("System");
  await expect(page.locator("[data-theme]")).toHaveCSS("color-scheme", "dark");
  await theme.selectOption("Light");
  await button(page, "Try a sample document").click();
  await page.getByLabel("Page theme").selectOption("Dark");
  await expect(page.getByRole("article")).toHaveAttribute("data-paper", "Dark");
  await expect(theme).toHaveValue("Light");
  await page.getByLabel("Include my prompts").uncheck();
  await expect(page.locator("blockquote")).toHaveCount(0);
  await button(page, "Save to My Files").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("Cloud saving is coming soon");
  await expect(page.getByRole("dialog").locator("input")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button(page, "Save to My Files")).toBeFocused();
  expect(requests).toEqual([]);
});

test("sample library keeps the search across all views", async ({ page }) => {
  await page.goto("/");
  await button(page, "Explore sample files").click();
  await page.getByRole("searchbox").fill("trees");
  for (const view of ["Folders", "Tree", "List"]) {
    await button(page, view).click();
    await expect(button(page, view)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(
      page.getByRole("listitem").getByText("Decision trees.pdf"),
    ).toBeVisible();
  }
  await page.getByRole("searchbox").fill("nothing");
  await expect(page.getByText("No matching files.")).toBeVisible();
});

for (const width of [320, 390, 768, 1440]) {
  test(`Cobalt preview fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    for (const name of [
      "Chat to PDF",
      "Try a sample document",
      "My Files",
      "Folders",
      "Tree",
    ]) {
      await button(page, name).click();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
    }
  });
}

test("tree selection and keyboard folder collapse", async ({ page }) => {
  await page.goto("/");
  await button(page, "Explore sample files").click();
  await button(page, "Tree").click();
  const file = button(page, "Operating systems.pdf");
  await file.click();
  await expect(
    page.getByRole("heading", { name: "Operating systems.pdf" }),
  ).toBeVisible();
  await page
    .locator("summary")
    .filter({ hasText: "Study notes" })
    .press("Enter");
  await expect(file).toBeHidden();
});

test("the previous preview address leads to the live converter", async ({
  page,
}) => {
  await page.goto("/cobalt");
  await expect(page).toHaveURL("/");
  await expect(page.getByLabel("ChatGPT shared link")).toBeEditable();
  await expect(button(page, "Import conversation")).toBeDisabled();
  await expect(
    page.getByText("Your conversations deserve", { exact: false }),
  ).toHaveCount(0);
});

test("hero shortcuts focus local import and leave a single active export", async ({
  page,
  context,
}) => {
  const url = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000000";
  const { longFixture } = await import("./fixtures.mjs");
  await page.route("**/api/shared-link/inspect", (route) =>
    route.fulfill({
      json: {
        ok: true,
        canonicalUrl: url,
        retrieval: "complete",
        conversionReady: true,
        message: "Ready",
        conversation: { ...longFixture(2), url, capturedUrl: url },
      },
    }),
  );
  await page.goto("/");
  const link = page.getByLabel("ChatGPT shared link");
  await link.fill(url);
  await link.press("Enter");
  await expect(
    page.getByText("Conversation ready", { exact: true }),
  ).toBeVisible();
  const preview = button(page, "Open print preview / Save as PDF");
  await expect(preview).toHaveCount(1);
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Upload file").click();
  await (
    await chooser
  ).setFiles({
    name: "example.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Assistant:\nUploaded from the hero"),
  });
  await expect(
    page.getByText("Uploaded from the hero", { exact: false }).first(),
  ).toBeVisible();
  await expect(preview).toHaveCount(1);
  await page.getByRole("link", { name: "Paste text" }).click();
  await expect(page.locator("#paste-content")).toBeFocused();
  await page
    .locator("#paste-content")
    .fill("Assistant:\nA replacement conversation");
  await button(page, "Import pasted content").click();
  await expect(preview).toHaveCount(1);
  expect(context.pages()).toHaveLength(1);
  const popup = page.waitForEvent("popup");
  await preview.click();
  await expect((await popup).locator(".export-document")).toContainText(
    "A replacement conversation",
  );
});

test("unknown pages link back to the working converter", async ({ page }) => {
  const response = await page.goto("/missing-cobalt-page");
  expect(response.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Return home" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByLabel("ChatGPT shared link")).toBeEditable();
});
