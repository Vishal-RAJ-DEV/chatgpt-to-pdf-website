import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import { TextEncoder } from "node:util";
import { parseHTML } from "linkedom";
import { CHATGPT_CAPTURE_BOOKMARKLET } from "../src/lib/extractors/shared-page-bookmarklet.ts";
import { extractSharedConversation } from "../src/lib/extractors/shared-page-import.ts";

const share = "https://chatgpt.com/share/6adfb5d3-f814-83ee-9e27-ae27a037d94f";

async function executeBookmarklet(markup, locationHref = share) {
  const { document, window } = parseHTML(markup);
  let copied = null;
  const alerts = [];
  const location = new URL(locationHref);
  const context = {
    document,
    window,
    location,
    navigator: { clipboard: { writeText: async value => { copied = value; } } },
    alert: message => alerts.push(message),
    TextEncoder,
    Blob,
    URL,
    performance,
    Event: window.Event,
  };
  const pending = vm.runInNewContext(CHATGPT_CAPTURE_BOOKMARKLET.slice("javascript:".length), context, { timeout: 1000 });
  await pending;
  return { copied, alerts, document };
}

test("capture bookmarklet is explicit user-side code, without remote fetches", () => {
  assert.match(CHATGPT_CAPTURE_BOOKMARKLET, /^javascript:/);
  assert.doesNotMatch(CHATGPT_CAPTURE_BOOKMARKLET, /\bfetch\s*\(/);
  assert.doesNotMatch(CHATGPT_CAPTURE_BOOKMARKLET, /XMLHttpRequest|sendBeacon|document\.cookie|localStorage|sessionStorage/);
  assert.match(CHATGPT_CAPTURE_BOOKMARKLET, /chatpdf-capture-cancel/);
  assert.match(CHATGPT_CAPTURE_BOOKMARKLET, /chatpdf-capture-diagnostics/);
  assert.match(CHATGPT_CAPTURE_BOOKMARKLET, /restoreScroll/);
});

test("prefers and preserves the embedded mobile conversation payload", async () => {
  const payload = {
    conversationSourceProtocol: "2",
    kind: "conversation",
    conversation: {
      title: "Embedded share",
      messages: [
        { id: "u-1", author: { role: "user" }, recipient: "all", content: { content_type: "text", parts: ["Question"] } },
        { id: "a-1", author: { role: "assistant" }, recipient: "all", content: { content_type: "text", parts: ["Answer"] } },
      ],
    },
  };
  const markup = "<html><head><title>Embedded share - ChatGPT</title></head><body><main><p>Shell only</p></main><script id='__WEB_MOBILE_DATA__' type='application/json'>"
    + JSON.stringify(payload)
    + "</script></body></html>";
  const result = await executeBookmarklet(markup);
  assert.equal(result.alerts.length, 1);
  assert.match(result.alerts[0], /embedded ChatGPT transcript/);
  assert.match(result.copied, /__WEB_MOBILE_DATA__/);

  const imported = extractSharedConversation(result.copied, share);
  assert.equal(imported.conversation.title, "Embedded share");
  assert.deepEqual(imported.conversation.messages.map(message => message.plainText), ["Question", "Answer"]);
});

test("rejects unrelated and private pages before reading or copying page content", async () => {
  const html = "<html><body><main><p>Do not capture this.</p></main></body></html>";
  for (const href of [
    "https://example.com/share/6adfb5d3-f814-83ee-9e27-ae27a037d94f",
    "https://chatgpt.com/c/6adfb5d3-f814-83ee-9e27-ae27a037d94f",
  ]) {
    const result = await executeBookmarklet(html, href);
    assert.equal(result.copied, null);
    assert.match(result.alerts.join(" "), /public shared conversation/);
  }
});

test("reports upstream not_found payloads without treating them as an empty capture", async () => {
  const payload = {
    conversationSourceProtocol: "2",
    kind: "not_found",
    failedEntity: { kind: "conversation", status: 503 },
  };
  const html = "<html><body><script id='__WEB_MOBILE_DATA__' type='application/json'>"
    + JSON.stringify(payload)
    + "</script></body></html>";
  const result = await executeBookmarklet(html);
  assert.equal(result.copied, null);
  assert.match(result.alerts[0], /upstream HTTP 503/);
});
