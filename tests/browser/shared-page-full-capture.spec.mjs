import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(fileURLToPath(new URL("../../src/lib/extractors/shared-page-capture-script.ts", import.meta.url)), "utf8");
const scriptMatch = /CHATGPT_DOM_CAPTURE_SCRIPT = String\.raw\x60([\s\S]*?)\x60;/.exec(source);
if (!scriptMatch) throw new Error("Could not load the production ChatGPT capture script.");
const captureScript = scriptMatch[1];

const share = "https://chatgpt.com/share/6adfb5d3-f814-83ee-9e27-ae27a037d94f";
const totalMessages = 48;
const stride = 260;
const fixture = `<!doctype html><html><head><title>Virtualized capture fixture - ChatGPT</title>
<style>
  html,body { margin:0; padding:0; }
  #viewport { height:420px; width:900px; overflow-y:auto; position:relative; }
  #main { position:relative; width:860px; }
  .turn { position:absolute; left:0; width:840px; height:${stride}px; box-sizing:border-box; padding:12px; }
</style></head><body>
<div id="viewport"><main id="main"></main></div>
<script>
(function () {
  const total = ${totalMessages};
  const stride = ${stride};
  const viewport = document.getElementById("viewport");
  const main = document.getElementById("main");
  main.style.height = (total * stride) + "px";
  let pending;
  function renderWindow() {
    const first = Math.max(0, Math.floor(viewport.scrollTop / stride) - 2);
    const last = Math.min(total - 1, Math.ceil((viewport.scrollTop + viewport.clientHeight) / stride) + 2);
    const fragment = document.createDocumentFragment();
    for (let index = first; index <= last; index++) {
      const article = document.createElement("article");
      article.className = "turn";
      article.style.top = (index * stride) + "px";
      article.dataset.messageAuthorRole = index % 2 ? "assistant" : "user";
      article.dataset.turnKey = "turn-" + Math.floor(index / 2);
      if (index % 2 === 0) article.dataset.messageId = "message-" + index;
      article.dataset.testid = "conversation-turn-" + index;
      article.innerHTML = "<p>MARKER_" + index + " This message must be retained in the full export.</p>";
      fragment.appendChild(article);
    }
    main.replaceChildren(fragment);
  }
  viewport.addEventListener("scroll", function () {
    clearTimeout(pending);
    pending = setTimeout(renderWindow, 8);
  });
  viewport.scrollTop = stride * Math.floor(total / 2);
  renderWindow();
  window.__captureFixture = { initialTop: viewport.scrollTop, total: total };
})();
</script></body></html>`;

test("full capture scans virtualized history, verifies continuity, and restores the original viewport", async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.route("https://chatgpt.com/share/**", route => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: fixture,
  }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.__chatpdfCapturedHtml = text; } },
    });
  });
  await page.goto(share);
  const originalTop = await page.evaluate(() => window.__captureFixture.initialTop);
  await page.addScriptTag({ content: captureScript });

  await expect(page.locator("#chatpdf-capture-copy")).toBeVisible({ timeout: 90_000 });
  await page.locator("#chatpdf-capture-copy").click();
  await expect(page.locator("#chatpdf-capture-copy")).toHaveText("Copied");

  const result = await page.evaluate(() => {
    const html = window.__chatpdfCapturedHtml;
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const messages = Array.from(parsed.querySelectorAll("[data-message-author-role]"));
    const diagnostics = JSON.parse(decodeURIComponent(
      parsed.querySelector('meta[name="chatpdf-capture-diagnostics"]').content
    ));
    const viewport = document.getElementById("viewport");
    return {
      count: messages.length,
      ids: messages.map(message => message.getAttribute("data-message-id")),
      text: messages.map(message => message.textContent),
      diagnostics,
      restoredTop: viewport.scrollTop,
      htmlLength: html.length,
    };
  });

  expect(result.count).toBe(totalMessages);
  expect(result.ids).toEqual(Array.from({ length: totalMessages }, (_, index) =>
    index % 2 === 0 ? "user:message-" + index : "group:assistant:turn-" + Math.floor(index / 2) + ":message:0"
  ));
  expect(result.text).toHaveLength(totalMessages);
  for (let index = 0; index < totalMessages; index++) {
    expect(result.text[index]).toContain("MARKER_" + index);
  }
  expect(result.diagnostics.state).toBe("complete");
  expect(result.diagnostics.verifiedBeginning).toBe(true);
  expect(result.diagnostics.verifiedEnd).toBe(true);
  expect(result.diagnostics.continuityVerified).toBe(true);
  expect(result.diagnostics.unresolvedGaps).toBe(0);
  expect(result.diagnostics.topStabilityPasses).toBeGreaterThanOrEqual(3);
  expect(result.diagnostics.tailStabilityPasses).toBeGreaterThanOrEqual(2);
  expect(Math.abs(result.restoredTop - originalTop)).toBeLessThan(stride * 2);
  await context.close();
});

test("a skipped virtualized window is recovered with smaller overlapping steps", async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.route("https://chatgpt.com/share/**", route => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: fixture,
  }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.__chatpdfCapturedHtml = text; } },
    });
  });
  await page.goto(share);
  await page.evaluate(() => {
    const viewport = document.getElementById("viewport");
    let lastTop = viewport.scrollTop;
    let injected = false;
    viewport.addEventListener("scroll", () => {
      const currentTop = viewport.scrollTop;
      if (!injected && currentTop < lastTop && lastTop - currentTop > 250) {
        injected = true;
        viewport.scrollTop = Math.max(0, currentTop - 2700);
      }
      lastTop = viewport.scrollTop;
    }, { capture: true });
  });
  await page.addScriptTag({ content: captureScript });
  await expect(page.locator("#chatpdf-capture-copy")).toBeVisible({ timeout: 90_000 });
  await page.locator("#chatpdf-capture-copy").click();

  const result = await page.evaluate(() => {
    const parsed = new DOMParser().parseFromString(window.__chatpdfCapturedHtml, "text/html");
    const messages = Array.from(parsed.querySelectorAll("[data-message-author-role]"));
    const diagnostics = JSON.parse(decodeURIComponent(
      parsed.querySelector('meta[name="chatpdf-capture-diagnostics"]').content
    ));
    return {
      count: messages.length,
      ids: messages.map(message => message.getAttribute("data-message-id")),
      text: messages.map(message => message.textContent),
      diagnostics,
    };
  });

  expect(result.count).toBe(totalMessages);
  expect(result.ids).toHaveLength(totalMessages);
  expect(result.text).toHaveLength(totalMessages);
  for (let index = 0; index < totalMessages; index++) {
    expect(result.text[index]).toContain("MARKER_" + index);
  }
  expect(result.diagnostics.gapsDetected).toBeGreaterThanOrEqual(1);
  expect(result.diagnostics.gapsRecovered).toBeGreaterThanOrEqual(1);
  expect(result.diagnostics.unresolvedGaps).toBe(0);
  expect(result.diagnostics.state).toBe("complete");
  expect(result.diagnostics.continuityVerified).toBe(true);
  await context.close();
});

test("a cancelled scan is exported as known-partial with an explicit reason", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route("https://chatgpt.com/share/**", route => route.fulfill({ status: 200, contentType: "text/html", body: fixture }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.__chatpdfCapturedHtml = text; } },
    });
  });
  await page.goto(share);
  await page.addScriptTag({ content: captureScript });
  await expect(page.locator("#chatpdf-capture-cancel")).toBeVisible();
  await page.locator("#chatpdf-capture-cancel").click();
  await expect(page.locator("#chatpdf-capture-copy")).toBeVisible({ timeout: 30_000 });
  await page.locator("#chatpdf-capture-copy").click();
  const diagnostics = await page.evaluate(() => {
    const parsed = new DOMParser().parseFromString(window.__chatpdfCapturedHtml, "text/html");
    return JSON.parse(decodeURIComponent(parsed.querySelector('meta[name="chatpdf-capture-diagnostics"]').content));
  });
  expect(diagnostics.state).toBe("known-partial");
  expect(diagnostics.reason).toBe("user-cancelled");
  await context.close();
});


test("multiple same-role messages inside one shared turn key are retained and marked partial", async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const groupedFixture = `<!doctype html><html><head><title>Grouped assistant messages - ChatGPT</title></head><body>
    <main><section data-turn-key="shared-turn">
      <article data-message-author-role="user"><p>One user prompt.</p></article>
      <article data-message-author-role="assistant"><p>First assistant message.</p></article>
      <article data-message-author-role="assistant"><p>Second assistant message.</p></article>
    </section></main>
  </body></html>`;
  await page.route("https://chatgpt.com/share/**", route => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: groupedFixture,
  }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async text => { window.__chatpdfCapturedHtml = text; } },
    });
  });

  await page.goto(share);
  await page.addScriptTag({ content: captureScript });
  await expect(page.locator("#chatpdf-capture-copy")).toBeVisible({ timeout: 30_000 });
  await page.locator("#chatpdf-capture-copy").click();
  await expect(page.locator("#chatpdf-capture-copy")).toHaveText("Copied");

  const result = await page.evaluate(() => {
    const parsed = new DOMParser().parseFromString(window.__chatpdfCapturedHtml, "text/html");
    const messages = Array.from(parsed.querySelectorAll("[data-message-author-role]"));
    const diagnostics = JSON.parse(decodeURIComponent(
      parsed.querySelector('meta[name="chatpdf-capture-diagnostics"]').content
    ));
    return {
      messages: messages.map(message => ({
        role: message.getAttribute("data-message-author-role"),
        text: message.textContent.trim(),
      })),
      diagnostics,
    };
  });

  expect(result.messages).toHaveLength(3);
  expect(result.messages.map(message => message.text)).toEqual([
    "One user prompt.",
    "First assistant message.",
    "Second assistant message.",
  ]);
  expect(result.messages.filter(message => message.role === "assistant")).toHaveLength(2);
  expect(result.diagnostics.uniqueParsedMessages).toBe(3);
  expect(result.diagnostics.state).toBe("known-partial");
  expect(result.diagnostics.reason).toBe("identity-conflict");
  await context.close();
});

test("public share list keeps 12 ordered messages across repeated capture passes", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const turns = Array.from({ length: 12 }, (_, i) =>
    `<li><h4 aria-label="${i % 2 ? "ChatGPT" : "You"} said:"></h4><p ${i % 2 ? "" : "data-user-message-bubble"}>Turn ${i}</p></li>`).join("");
  await page.route(share, route => route.fulfill({
    contentType: "text/html",
    body: `<main><ol aria-label="Conversation">${turns}</ol></main>`,
  }));
  await page.goto(share);
  await page.addScriptTag({ content: captureScript });
  await page.locator("#chatpdf-capture-copy").click({ timeout: 20000 });
  await expect(page.locator("#chatpdf-capture-copy")).toHaveText("Copied");
  const messages = await page.evaluate(async () => {
    const doc = new DOMParser().parseFromString(await navigator.clipboard.readText(), "text/html");
    return Array.from(doc.querySelectorAll("[data-message-author-role]"), node =>
      [node.getAttribute("data-message-author-role"), node.textContent.trim()]);
  });
  expect(messages).toEqual(Array.from({ length: 12 }, (_, i) => [i % 2 ? "assistant" : "user", "Turn " + i]));
});
