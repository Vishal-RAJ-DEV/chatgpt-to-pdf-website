import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(fileURLToPath(new URL("../../src/lib/extractors/shared-page-capture-script.ts", import.meta.url)), "utf8");
const scriptMatch = /CHATGPT_DOM_CAPTURE_SCRIPT = String\.raw\x60([\s\S]*?)\x60;/.exec(source);
if (!scriptMatch) throw new Error("Could not load the production ChatGPT capture script.");
const captureScript = scriptMatch[1];

const share = "https://chatgpt.com/share/6adfb5d3-f814-83ee-9e27-ae27a037d94f";

function mobileHtml(payload) {
  const json = JSON.stringify(payload).replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html><head><title>Mobile fixture - ChatGPT</title></head><body>
    <script id="__WEB_MOBILE_DATA__" type="application/json">${json}</script>
  </body></html>`;
}

const validPayload = {
  conversationSourceProtocol: "2",
  kind: "conversation",
  conversation: {
    title: "Embedded mobile fixture",
    messages: [
      { id: "u-1", author: { role: "user" }, content: { content_type: "text", parts: ["Mobile user question."] } },
      { id: "a-1", author: { role: "assistant" }, content: { content_type: "text", parts: ["Mobile assistant answer."] } },
    ],
  },
};

test("protocol-2 mobile capture offers a download link when clipboard access is denied", async ({ browser }) => {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  await page.route(share, route => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: mobileHtml(validPayload),
  }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("clipboard denied"); } },
    });
  });

  await page.goto(share);
  await page.addScriptTag({ content: captureScript });
  const downloadLink = page.locator("#chatpdf-capture-download");
  await expect(downloadLink).toBeVisible();
  await expect(page.locator("#chatpdf-full-capture-panel")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await downloadLink.click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe("chatgpt-conversation-capture.html");
  const downloadedPath = await download.path();
  expect(downloadedPath).not.toBeNull();
  const html = await readFile(downloadedPath, "utf8");
  expect(html).toContain("chatpdf-capture-source");
  expect(html).toContain(share);
  expect(html).toContain("__WEB_MOBILE_DATA__");
  expect(html).toContain("Mobile user question.");
  expect(html).toContain("Mobile assistant answer.");
  await context.close();
});

test("unsupported embedded protocol falls back to rendered-message capture", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const unsupportedPayload = {
    conversationSourceProtocol: "99",
    kind: "conversation",
    conversation: { messages: ["not a supported protocol-2 message"] },
  };
  const fixture = mobileHtml(unsupportedPayload).replace(
    "</body>",
    `<main><section data-turn-key="dom-fallback">
      <article data-message-author-role="user" data-message-id="dom-user"><p>Rendered user message.</p></article>
      <article data-message-author-role="assistant" data-message-id="dom-assistant"><p>Rendered assistant message.</p></article>
    </section></main></body>`,
  );
  await page.route(share, route => route.fulfill({ status: 200, contentType: "text/html", body: fixture }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async html => { window.__capturedMobileFallback = html; } },
    });
  });

  await page.goto(share);
  await page.addScriptTag({ content: captureScript });
  await expect(page.locator("#chatpdf-capture-copy")).toBeVisible({ timeout: 30_000 });
  await page.locator("#chatpdf-capture-copy").click();
  await expect(page.locator("#chatpdf-capture-copy")).toHaveText("Copied");

  const captured = await page.evaluate(() => window.__capturedMobileFallback);
  expect(captured).toContain("Rendered user message.");
  expect(captured).toContain("Rendered assistant message.");
  expect(captured).not.toContain("__WEB_MOBILE_DATA__");
  await context.close();
});

test("protocol-2 envelope with unknown message schema falls back to rendered DOM", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const malformedPayload = {
    conversationSourceProtocol: 2,
    kind: "conversation",
    conversation: { messages: [{ message: "not a conversation record" }] },
  };
  const fixture = mobileHtml(malformedPayload).replace(
    "</body>",
    `<main><section data-turn-key="dom-fallback">
      <article data-message-author-role="user" data-message-id="dom-user"><p>Fallback after schema mismatch.</p></article>
      <article data-message-author-role="assistant" data-message-id="dom-assistant"><p>Fallback assistant response.</p></article>
    </section></main></body>`,
  );
  await page.route(share, route => route.fulfill({ status: 200, contentType: "text/html", body: fixture }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async html => { window.__capturedMobileSchemaFallback = html; } },
    });
  });

  await page.goto(share);
  await page.addScriptTag({ content: captureScript });
  await expect(page.locator("#chatpdf-capture-copy")).toBeVisible({ timeout: 30_000 });
  await page.locator("#chatpdf-capture-copy").click();
  await expect(page.locator("#chatpdf-capture-copy")).toHaveText("Copied");

  const captured = await page.evaluate(() => window.__capturedMobileSchemaFallback);
  expect(captured).toContain("Fallback after schema mismatch.");
  expect(captured).toContain("Fallback assistant response.");
  expect(captured).not.toContain("__WEB_MOBILE_DATA__");
  await context.close();
});
