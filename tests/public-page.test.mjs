import test from "node:test";
import assert from "node:assert/strict";
import { readPublicPage } from "../src/lib/extractors/share-browser.ts";
import { importMobilePayload } from "../src/lib/extractors/shared-page-import.ts";

const url = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000000";
const noDelay = async () => {};

test("503 followed by a long transcript imports every turn in order", async () => {
  const messages = Array.from({length: 240}, (_, i) => ({
    id: String(i), role: i % 2 ? "assistant" : "user", content: "Marker " + i,
  }));
  const data = JSON.stringify({conversationSourceProtocol: 2, kind: "conversation",
    conversation: {messages}, padding: "x".repeat(8_000_000)});
  let attempts = 0;
  const {conversation} = await readPublicPage(async () => ({
    status: ++attempts === 1 ? 503 : 200,
    read: async () => importMobilePayload(data, url),
  }), noDelay);
  assert.equal(attempts, 2);
  assert.deepEqual(conversation.messages.map(m => m.plainText), messages.map(m => m.content));
});

test("persistent upstream failure stops after one retry and access errors stop immediately", async () => {
  for (const [status, code, expected] of [[503,"UPSTREAM_UNAVAILABLE",2],[404,"SHARE_NOT_FOUND",1],[403,"SHARE_UNAVAILABLE",1]]) {
    let attempts = 0;
    await assert.rejects(readPublicPage(async () => {
      attempts++;
      return {status, read: async () => assert.fail("No transcript")};
    }, noDelay), {code});
    assert.equal(attempts, expected);
  }
});
