import { test, expect } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { fileURLToPath } from "node:url";

const fixturePath = fileURLToPath(new URL("../fixtures/share-mobile-v2.synthetic.html", import.meta.url));
const sourceUrl = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000003";

test("local share HTML import preserves message order through print preview and generated PDF", async ({ page, context }, testInfo) => {
  await context.addInitScript(() => {
    window.print = () => {};
  });

  await page.route("**/api/shared-link/inspect", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ url: sourceUrl, retrieve: true });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        canonicalUrl: sourceUrl,
        retrieval: "disabled",
        conversionReady: false,
        message: "Server retrieval is disabled. Open the share in ChatGPT and import a browser-local capture."
      })
    });
  });

  await page.goto("/#inspector");
  await page.locator("#shared-link").fill(sourceUrl);
  await page.getByRole("button", { name: "Import conversation" }).click();
  await expect(page.getByText("Server retrieval is disabled", { exact: true })).toBeVisible();

  await page.locator("#captured-html-file").setInputFiles(fixturePath);
  await expect(page.getByText("Structured conversation extracted (partial snapshot)", { exact: true })).toBeVisible();
  await expect(page.getByText("4 messages found", { exact: false })).toBeVisible();
  // Each of the two original prompts appears once in the live preview.
  await expect(page.frameLocator("iframe").getByText("DUPLICATE_PROMPT_MARKER", { exact: true })).toHaveCount(2);
  await expect(page.frameLocator("iframe").getByText("ASSISTANT_START_MARKER", { exact: false }).first()).toBeVisible();
  await expect(page.frameLocator("iframe").getByText("FINAL_PDF_MARKER_004", { exact: false }).first()).toBeVisible();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open print preview / Save as PDF" }).click();
  const popup = await popupPromise;
  await popup.locator(".export-document").waitFor({ timeout: 30_000 });

  await expect(popup.locator(".export-document .message")).toHaveCount(4);
  await expect(popup.locator(".export-document .code-block")).toHaveCount(1);
  await expect(popup.locator(".export-document ul")).toHaveCount(1);

  const messageText = await popup.locator(".export-document .message").allTextContents();
  expect(messageText).toHaveLength(4);
  expect(messageText[0]).toContain("DUPLICATE_PROMPT_MARKER");
  expect(messageText[1]).toContain("DUPLICATE_PROMPT_MARKER");
  expect(messageText[2]).toContain("ASSISTANT_START_MARKER");
  expect(messageText[3]).toContain("FINAL_PDF_MARKER_004");

  const pdfBytes = await popup.pdf({
    path: testInfo.outputPath("share-mobile-v2-synthetic.pdf"),
    printBackground: true,
    preferCSSPageSize: true
  });
  expect(pdfBytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdfBytes.length).toBeGreaterThan(4_000);

  const loadingTask = getDocument({ data: new Uint8Array(pdfBytes), useSystemFonts: true });
  const pdf = await loadingTask.promise;
  const pages = [];
  for (let index = 1; index <= pdf.numPages; index++) {
    const renderedPage = await pdf.getPage(index);
    const textContent = await renderedPage.getTextContent();
    pages.push(textContent.items.map((item) => item.str).join(" "));
  }
  await loadingTask.destroy();

  const pdfText = pages.join(" ");
  expect((pdfText.match(/DUPLICATE_PROMPT_MARKER/g) ?? []).length).toBe(2);
  expect(pdfText).toContain("ASSISTANT_START_MARKER");
  expect(pdfText).toContain("LIST_ALPHA");
  expect(pdfText).toContain("parityCheck");
  expect(pdfText).toContain("FINAL_PDF_MARKER_004");
  expect(pdfText.indexOf("ASSISTANT_START_MARKER")).toBeLessThan(pdfText.indexOf("FINAL_PDF_MARKER_004"));
  await popup.close();
});
