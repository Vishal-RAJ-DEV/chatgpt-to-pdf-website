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
  await page.goto("/cobalt");
  const theme = page.getByLabel("Website theme");
  await expect(theme).toHaveValue("System");
  await expect(page.locator("[data-theme]")).toHaveCSS("color-scheme", "dark");
  await theme.selectOption("Light");
  await button(page, "Import conversation").click();
  await page.getByLabel("Page theme").selectOption("Dark");
  await expect(page.getByRole("article")).toHaveAttribute("data-paper", "Dark");
  await expect(theme).toHaveValue("Light");
  await page.getByLabel("Include my prompts").uncheck();
  await expect(page.locator("blockquote")).toHaveCount(0);
  await button(page, "Save to My Files").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Email")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(button(page, "Save to My Files")).toBeFocused();
  expect(requests).toEqual([]);
});

test("sample library keeps the search across all views", async ({ page }) => {
  await page.goto("/cobalt");
  await button(page, "My Files").click();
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
    await page.goto("/cobalt");
    await page.evaluate(() => document.fonts.ready);
    for (const name of ["Home", "PDF Studio", "My Files", "Folders", "Tree"]) {
      await button(page, name).click();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
    }
  });
}

test("tree selection and keyboard folder collapse", async ({ page }) => {
  await page.goto("/cobalt");
  await button(page, "My Files").click();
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
