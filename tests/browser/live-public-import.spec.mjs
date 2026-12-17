import { test, expect } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// Opt in with a public test link. Never commit conversation data or URLs.
test("live public URL opens a printable transcript in one click", async ({ context, page, browserName }) => {
  const url = process.env.CHATPDF_TEST_SHARE;
  test.skip(!url || browserName !== "chromium", "Requires a public sample and Chromium");
  test.setTimeout(90000);
  await context.addInitScript(() => {
    window.print = () => { document.body.setAttribute("data-print-requested", "true"); };
  });
  await page.goto("/");
  await page.locator("#shared-link").fill(url);
  const opened = page.waitForEvent("popup");
  const received = page.waitForResponse(r => r.url().endsWith("/api/shared-link/inspect") && r.request().method() === "POST", { timeout: 60000 });
  await page.getByRole("button", { name: "Convert shared link to PDF" }).click();
  const preview = await opened;
  const body = await (await received).json();
  expect(body.conversionReady, body.code + " " + body.message).toBe(true);
  const expected = Number(process.env.CHATPDF_TEST_MESSAGES || body.conversation.messageCount);
  expect(expected).toBeGreaterThan(0);
  await expect(preview.locator("body")).toHaveAttribute("data-print-requested", "true", { timeout: 25000 });
  await expect(preview.locator("article .message")).toHaveCount(expected);
  const data = await preview.pdf({ printBackground: true, preferCSSPageSize: true });
  const task = getDocument({ data: new Uint8Array(data), useSystemFonts: true });
  const pdf = await task.promise;
  try {
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      text += " " + content.items.map(item => item.str).join(" ");
    }
    expect(text.trim().length).toBeGreaterThan(0);
    const labels = text.match(/\b(?:USER|ASSISTANT)\b/g) ?? [];
    expect(labels).toEqual(body.conversation.messages.map(message => message.role.toUpperCase()));
    console.log("Printed", expected, "messages on", pdf.numPages, "pages with", text.length, "text characters");
  } finally {
    await task.destroy();
  }
});
