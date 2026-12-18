import { expect, test } from "@playwright/test";

const linkTo = (page, name) => page.getByRole("link", { name, exact: true });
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
  await linkTo(page, "PDF Studio").last().click();
  await page.getByLabel("Page theme").selectOption("dark");
  await expect(
    page.frameLocator("iframe").locator(".theme-dark"),
  ).toBeVisible();
  await expect(theme).toHaveValue("Light");
  await page.getByLabel("Exclude my prompts").check();
  await expect(
    page.frameLocator("iframe").locator(".message-user"),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /save to My Files/i })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("sample library keeps the search across all views", async ({ page }) => {
  await page.goto("/");
  await linkTo(page, "Cloud storage").click();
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
      "PDF Studio",
      "My Files",
      "Folders",
      "Tree",
    ]) {
      await (
        ["Folders", "Tree"].includes(name)
          ? button(page, name)
          : linkTo(page, name).first()
      ).click();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
    }
  });
}

test("tree selection and keyboard folder collapse", async ({ page }) => {
  await page.goto("/");
  await linkTo(page, "Cloud storage").click();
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

test("feature routes keep a single active export and preserve it across navigation", async ({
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
  await linkTo(page, "Import a file").click();
  await page.locator("#conversation-file").setInputFiles({
    name: "example.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Assistant:\nUploaded from the hero"),
  });
  await expect(
    page
      .frameLocator("iframe")
      .getByText("Uploaded from the hero", { exact: false })
      .first(),
  ).toBeVisible();
  await expect(preview).toHaveCount(1);
  await linkTo(page, "Features").click();
  await linkTo(page, "Text to PDF").click();
  await page
    .locator("#paste-content")
    .fill("Assistant:\nA replacement conversation");
  await button(page, "Import pasted content").click();
  await expect(preview).toHaveCount(1);
  await linkTo(page, "My Files").click();
  await expect(page.getByRole("searchbox")).toBeVisible();
  await linkTo(page, "PDF Studio").click();
  await expect(
    page.frameLocator("iframe").getByText("A replacement conversation"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /save to My Files/i })).toHaveCount(0);
  expect(context.pages()).toHaveLength(1);
  const popup = page.waitForEvent("popup");
  await preview.click();
  await expect(
    page.getByRole("button", { name: "Log in to save to My Files" }),
  ).toBeEnabled();
  await expect((await popup).locator(".export-document")).toContainText(
    "A replacement conversation",
  );
});

test("unknown pages link back to the working converter", async ({ page }) => {
  const response = await page.goto("/missing-cobalt-page");
  expect(response.status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Return home" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByLabel("ChatGPT shared link")).toBeEditable();
});

test("Home has one navigation, one link input and six distinct feature destinations", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("navigation")).toHaveCount(1);
  await expect(page.locator("main input, main textarea")).toHaveCount(1);
  await expect(page.getByLabel("ChatGPT shared link")).toBeVisible();
  await expect(
    page.locator("main details, main #import-studio, main #how-it-works"),
  ).toHaveCount(0);
  await expect(page.locator("main button")).toHaveCount(1);
  const cards = page.locator("#features a");
  await expect(cards).toHaveCount(6);
  const paths = await cards.evaluateAll((cards) =>
    cards.map((a) => a.pathname),
  );
  expect(new Set(paths).size).toBe(6);
  for (const path of [...paths, "/features/how-it-works"]) {
    const response = await page.goto(path);
    expect(response.status()).toBe(200);
    await expect(page.getByRole("navigation")).toHaveCount(1);
    await expect(page.getByRole("navigation").getByRole("link")).toHaveText([
      "Chat to PDF",
      "Features",
      "PDF Studio",
      "My Files",
      "How it works",
      "Extension",
    ]);
    await expect(page.locator("#features")).toHaveCount(0);
    await expect(
      page.locator("main").getByRole("heading").first(),
    ).toBeVisible();
  }
});

test("saved HTML has one transcript preview and survives navigating to the guide", async ({
  page,
}) => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(
    new URL("../fixtures/share-mobile-v2.synthetic.html", import.meta.url),
    "utf8",
  );
  await page.goto("/");
  await linkTo(page, "Import saved HTML").click();
  await page.locator("#html-probe").fill(html);
  await button(page, "Extract HTML locally").click();
  const messages = page.frameLocator("iframe").locator(".message");
  await expect(messages).toHaveCount(4);
  await expect(
    page.getByText("DUPLICATE_PROMPT_MARKER", { exact: true }),
  ).toHaveCount(0);
  await linkTo(page, "How it works").click();
  await expect(
    page.getByRole("heading", { name: "How it works" }),
  ).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("region", { name: "PDF Studio" })).toBeVisible();
  await expect(messages).toHaveCount(4);
});
