import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = readFileSync(fileURLToPath(new URL("../../src/lib/extractors/shared-page-capture-script.ts", import.meta.url)), "utf8");
const scriptMatch = /CHATGPT_DOM_CAPTURE_SCRIPT = String\.raw\x60([\s\S]*?)\x60;/.exec(source);
if (!scriptMatch) throw new Error("Could not load the production ChatGPT capture script.");
const captureScript = scriptMatch[1];
const share = "https://chatgpt.com/share/6adfb5d3-f814-83ee-9e27-ae27a037d94f";

const fixture = `<!doctype html><html><head><title>Delayed DOM fixture - ChatGPT</title>
<style>
  html,body { margin:0; padding:0; }
  #viewport { height:320px; width:900px; overflow-y:auto; position:relative; }
  #main { position:relative; width:860px; height:1200px; }
  .turn { position:absolute; left:0; width:840px; height:220px; box-sizing:border-box; padding:12px; }
</style></head><body>
<div id="viewport"><main id="main">
  <article class="turn" style="top:0" data-message-author-role="user" data-message-id="user-0"><p>Question zero.</p></article>
  <article class="turn" style="top:240px" data-message-author-role="assistant" data-message-id="assistant-1"><div id="assistant-content">Initial assistant response.</div></article>
  <article class="turn" style="top:480px" data-message-author-role="user" data-message-id="user-2"><p>Question two.</p></article>
  <article class="turn" style="top:720px" data-message-author-role="assistant" data-message-id="assistant-3"><p>Final answer.</p></article>
</main></div>
</body></html>`;

test("capture waits for delayed conversation mutations during final history verification", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route(share, route => route.fulfill({ status: 200, contentType: "text/html", body: fixture }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async html => { window.__quietWindowCapturedHtml = html; } },
    });

    const panelObserver = new MutationObserver(() => {
      const status = document.getElementById("chatpdf-capture-status");
      if (!status || status.dataset.settleObserverInstalled === "true") return;
      status.dataset.settleObserverInstalled = "true";
      let lastText = status.textContent || "";
      let delayedMutationScheduled = false;
      const statusObserver = new MutationObserver(() => {
        const currentText = status.textContent || "";
        if (currentText === lastText) return;
        lastText = currentText;
        if (delayedMutationScheduled
          || !currentText.startsWith("Verifying the beginning of the conversation...")) return;
        delayedMutationScheduled = true;

        window.setTimeout(() => {
          const viewport = document.getElementById("viewport");
          const trigger = document.createElement("span");
          trigger.hidden = true;
          trigger.textContent = "non-content mutation";
          viewport.appendChild(trigger);
          window.setTimeout(() => {
            document.getElementById("assistant-content")
              .appendChild(document.createTextNode(" DELAYED_DOM_CHUNK"));
          }, 150);
        }, 0);
      });
      statusObserver.observe(status, { childList: true, characterData: true, subtree: true });
      panelObserver.disconnect();
    });
    panelObserver.observe(document.documentElement, { childList: true, subtree: true });
  });

  await page.goto(share);
  await page.addScriptTag({ content: captureScript });
  await expect(page.locator("#chatpdf-capture-copy")).toBeVisible({ timeout: 60_000 });
  await page.locator("#chatpdf-capture-copy").click();
  await expect(page.locator("#chatpdf-capture-copy")).toHaveText("Copied");

  const captured = await page.evaluate(() => {
    const html = window.__quietWindowCapturedHtml;
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const diagnostics = JSON.parse(decodeURIComponent(
      parsed.querySelector('meta[name="chatpdf-capture-diagnostics"]').content
    ));
    return { html, diagnostics };
  });
  expect(captured.html).toContain("DELAYED_DOM_CHUNK");
  expect(captured.diagnostics.state).toBe("complete");
  expect(captured.diagnostics.verifiedBeginning).toBe(true);
  expect(captured.diagnostics.verifiedEnd).toBe(true);
  await context.close();
});
