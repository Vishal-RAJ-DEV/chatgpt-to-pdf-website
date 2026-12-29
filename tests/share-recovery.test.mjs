import assert from "node:assert/strict";
import test from "node:test";
import { extractSharedConversation, importMobilePayload } from "../src/lib/extractors/shared-page-import.ts";
import { readPublicPage } from "../src/lib/extractors/share-browser.ts";
import { preparePrintPayload } from "../src/lib/pdf/print-job.ts";

const url = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000000";
const marker = "This response couldn’t load.";
const user = { id: "q", role: "user", content: marker };
const missing = { id: "a", role: "assistant", content: marker,
  source: { markdown: marker, status: "complete" }, renderedHtml: "" };
const payload = (...messages) => JSON.stringify({
  conversationSourceProtocol: 2, kind: "conversation", conversation: { messages },
});
const parse = (...messages) => importMobilePayload(payload(...messages), url).conversation;
const incomplete = { code: "INCOMPLETE_SHARE", statusCode: 422 };

test("a failed answer marked complete blocks even a partially healthy share", () => {
  assert.throws(() => parse(user, missing), incomplete);
  assert.throws(() => parse(user, { id: "other", role: "assistant", content: "OK" }, missing), incomplete);
  assert.throws(() => parse(user, { ...missing, content: "This response couldn't load." }), incomplete);
});

test("either valid text field recovers the answer without changing prompts or quoted examples", () => {
  for (const reply of [{ ...missing, content: "Recovered" },
    { ...missing, source: { markdown: "Recovered" } }]) {
    const conversation = parse(user, reply);
    assert.deepEqual(conversation.messages.map(m => m.plainText), [marker, "Recovered"]);
    const print = preparePrintPayload(conversation, { messageFilter: "assistant" });
    assert.deepEqual(print.conversation.messages.map(m => m.plainText), ["Recovered"]);
  }
  for (const content of ["> " + marker, "The page says " + marker]) {
    assert.equal(parse(user, { ...missing, content, source: { markdown: content } }).messageCount, 2);
  }
});

test("inert rendered HTML recovers formatting for the same message only", () => {
  const html = "<p>Real <strong>answer</strong></p><script>bad()</script>";
  const answer = parse(user, { ...missing, renderedHtml: html }).messages[1];
  assert.equal(answer.plainText, "Real answer");
  assert.throws(() => parse(user, missing, { ...missing, content: "another" }), incomplete);
  assert.throws(() => parse(user, { ...missing, renderedHtml: "<p>" + marker + "</p>" }), incomplete);
});

test("a matching DOM turn can repair a share, unrelated and wrong-role turns cannot", () => {
  const fromDom = (id, role) => extractSharedConversation(
    '<script id="__WEB_MOBILE_DATA__">' + payload(user, missing) + '</script>' +
    '<div data-message-author-role="' + role + '" data-message-id="' + id + '"><p>Recovered</p></div>', url);
  assert.equal(fromDom("a", "assistant").conversation.messages[1].plainText, "Recovered");
  assert.throws(() => fromDom("b", "assistant"), incomplete);
  assert.throws(() => fromDom("a", "user"), incomplete);
});

test("a transient placeholder recovers once and a persistent placeholder stops", async () => {
  for (const recover of [true, false]) {
    let count = 0;
    const result = readPublicPage(async () => {
      count++;
      return { status: 200, read: async () => parse(user,
        recover && count === 2 ? { ...missing, content: "Recovered" } : missing) };
    }, async () => {});
    if (recover) assert.equal((await result).messages[1].plainText, "Recovered");
    else await assert.rejects(result, incomplete);
    assert.equal(count, 2);
  }
});
