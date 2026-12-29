import { test, expect } from "@playwright/test";
import { preferences, richFixture } from "./fixtures.mjs";

test("extension document retains print settings and rich content", async ({ page }) => {
  await page.goto("/features/import");
  const document = {
    schemaVersion: 1,
    conversation: richFixture(),
    preferences: preferences({ pageSize: "Letter", bodyFontSize: 11, pdfTheme: "dark" }),
  };
  await page.locator("#conversation-file").setInputFiles({
    name: "conversation.chatpdf (1).json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(document)),
  });
  await expect(page.getByLabel("Page theme")).toHaveValue("dark");
  await expect(page.getByLabel("Paper size")).toHaveValue("Letter");
  await expect(page.getByText("Body font size: 11 pt")).toBeVisible();
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: /Open print preview/ }).click();
  const preview = await opened;
  await expect(preview.locator("article")).toContainText("CHUNK9_PDF_RICH_FIDELITY");
  await expect(preview.locator("article table").first()).toBeVisible();
  await expect(preview.locator("article .katex").first()).toBeVisible();
  await expect(preview.locator("article pre").first()).toContainText("const value");
  await expect(preview.locator("article pre code").first()).toHaveCSS("font-family", "monospace");
  await expect(preview.getByAltText("Raster test pixel")).toHaveCSS("height", "90px");
});

test("invalid extension version cannot open a print job", async ({ page }) => {
  await page.goto("/features/import");
  await page.locator("#conversation-file").setInputFiles({
    name: "conversation.chatpdf.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"schemaVersion":2}'),
  });
  await expect(page.getByText(/Invalid extension document/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Open print preview/ })).toHaveCount(0);
});
