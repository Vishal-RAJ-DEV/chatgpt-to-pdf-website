import assert from "node:assert/strict";
import test from "node:test";
import { extractSharedConversation } from "../src/lib/extractors/shared-page-import.ts";
import { retrieveSharedConversation } from "../src/lib/extractors/shared-link-import.ts";

const url = "https://chatgpt.com/share/6ae00e67-ccd0-83ee-9e89-4dc44c105407";

function message(id, role, text, extra = {}) {
  return {
    id,
    author: { role },
    recipient: "all",
    content: { content_type: "text", parts: [text] },
    ...extra,
  };
}

function mobileHtml(payload) {
  return "<!doctype html><html><head><title>Mobile share</title></head><body><script id=\"__WEB_MOBILE_DATA__\" type=\"application/json\">"
    + JSON.stringify(payload)
    + "</script></body></html>";
}

function encodeGraph(root) {
  const values = [];
  function encode(value) {
    if (value === null) return -5;
    const index = values.length;
    values.push(null);
    if (Array.isArray(value)) values[index] = value.map(encode);
    else if (value && typeof value === "object") {
      values[index] = Object.fromEntries(Object.entries(value).map(([key, child]) => ["_" + encode(key), encode(child)]));
    } else values[index] = value;
    return index;
  }
  encode(root);
  return values;
}

function turboHtml(data, chunks = 1) {
  const stream = JSON.stringify(encodeGraph({ loaderData: { share: { serverResponse: { data } } } }));
  const size = Math.ceil(stream.length / chunks);
  const calls = [];
  for (let offset = 0; offset < stream.length; offset += size) {
    calls.push("streamController.enqueue(" + JSON.stringify(stream.slice(offset, offset + size)) + ");");
  }
  return "<html><body><script>" + calls.join("\n") + "</script></body></html>";
}

test("the __WEB_MOBILE_DATA__ protocol imports ordered rich messages", () => {
  const payload = {
    conversationSourceProtocol: "2",
    kind: "conversation",
    conversation: {
      title: "Mobile share fixture",
      messages: [
        message("u-1", "user", "Explain a loop."),
        message("a-1", "assistant", "## Example\n\n- first\n- second\n\n```ts\nconst count = 2;\n```"),
      ],
    },
  };

  const result = extractSharedConversation(mobileHtml(payload), url);
  assert.equal(result.conversation.title, "Mobile share fixture");
  assert.deepEqual(result.conversation.messages.map(item => item.role), ["user", "assistant"]);
  assert.equal(result.conversation.messages[0].plainText, "Explain a loop.");
  assert.equal(result.conversation.stats.codeBlocks, 1);
  assert.equal(result.conversation.url, url);
  assert.equal(result.conversation.capturedUrl, url);
});

test("the mobile payload maps not_found with upstream HTTP 503 to a distinct error", () => {
  const payload = {
    conversationSourceProtocol: "2",
    kind: "not_found",
    failedEntity: { kind: "conversation", status: 503 },
  };

  assert.throws(
    () => extractSharedConversation(mobileHtml(payload), url),
    error => error.code === "UPSTREAM_UNAVAILABLE" && error.statusCode === 502,
  );
});

test("unknown mobile protocol and unknown message schema fail explicitly", () => {
  assert.throws(
    () => extractSharedConversation(mobileHtml({
      conversationSourceProtocol: "99",
      kind: "conversation",
      conversation: { messages: [] },
    }), url),
    { code: "UNSUPPORTED_SHARE_FORMAT" },
  );

  assert.throws(
    () => extractSharedConversation(mobileHtml({
      conversationSourceProtocol: "2",
      kind: "conversation",
      conversation: { messages: ["redacted-placeholder"] },
    }), url),
    { code: "UNSUPPORTED_SHARE_FORMAT" },
  );
});

test("linear_conversation arrays import in display order and preserve repeated messages", () => {
  const linear = [
    { message: message("u-1", "user", "Repeat this.") },
    { message: message("a-1", "assistant", "First answer.") },
    { message: message("u-2", "user", "Repeat this.") },
    { message: message("a-2", "assistant", "Second answer.") },
  ];
  const html = turboHtml({ title: "Linear fixture", linear_conversation: linear });

  const result = extractSharedConversation(html, url);
  assert.equal(result.conversation.messageCount, 4);
  assert.deepEqual(result.conversation.messages.map(item => item.plainText), [
    "Repeat this.",
    "First answer.",
    "Repeat this.",
    "Second answer.",
  ]);
  assert.notEqual(result.conversation.messages[0].id, result.conversation.messages[2].id);
});

test("direct linear message records are also normalized", () => {
  const linear = [
    message("u-1", "user", "Question."),
    message("a-1", "assistant", "Answer."),
  ];
  const result = extractSharedConversation(turboHtml({ title: "Direct linear", linear_conversation: linear }), url);
  assert.deepEqual(result.conversation.messages.map(item => item.role), ["user", "assistant"]);
});

test("split Turbo Stream enqueue chunks are concatenated before decoding", () => {
  const data = {
    title: "Split stream fixture",
    linear_conversation: [
      { message: message("u-1", "user", "A split stream question.") },
      { message: message("a-1", "assistant", "The complete stream was decoded.") },
    ],
  };
  const result = extractSharedConversation(turboHtml(data, 3), url);
  assert.equal(result.conversation.messageCount, 2);
  assert.equal(result.conversation.messages[1].plainText, "The complete stream was decoded.");
});

test("a permitted local capture larger than 2 MB can still be parsed", () => {
  const payload = {
    conversationSourceProtocol: "2",
    kind: "conversation",
    conversation: {
      title: "Large captured payload",
      messages: [
        message("u-1", "user", "Large fixture."),
        message("a-1", "assistant", "Still importable."),
      ],
    },
    fixturePadding: "x".repeat(2_100_000),
  };
  const html = mobileHtml(payload);
  assert.ok(html.length > 2_000_000);
  const result = extractSharedConversation(html, url);
  assert.equal(result.conversation.messageCount, 2);
});


test("server fetch accepts a valid share page larger than the previous 2 MB cap", async () => {
  const payload = {
    conversationSourceProtocol: "2",
    kind: "conversation",
    conversation: {
      title: "Large server fixture",
      messages: [
        message("u-1", "user", "Large server fixture."),
        message("a-1", "assistant", "Imported above the old cap."),
      ],
    },
    fixturePadding: "x".repeat(2_100_000),
  };
  const html = mobileHtml(payload);
  assert.ok(new TextEncoder().encode(html).byteLength > 2_000_000);

  const result = await retrieveSharedConversation(url, async target => {
    assert.equal(target, url);
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  });

  assert.equal(result.conversation.title, "Large server fixture");
  assert.equal(result.conversation.messageCount, 2);
});


test("Turbo Stream deferred promise lines resolve their flattened graph", () => {
  const deferredConversation = {
    title: "Deferred stream fixture",
    linear_conversation: [
      { message: message("u-1", "user", "Deferred question.") },
      { message: message("a-1", "assistant", "Deferred answer.") },
    ],
  };
  const rootFlat = [
    { "_1": 2 },
    "loaderData",
    { "_3": 4 },
    "share",
    { "_5": 6 },
    "serverResponse",
    { "_7": 8 },
    "data",
    9,
  ];
  const deferredFlat = encodeGraph(deferredConversation);
  const stream = JSON.stringify(rootFlat) + "\nP9:" + JSON.stringify(deferredFlat);
  const html = "<html><body><script>streamController.enqueue(" + JSON.stringify(stream) + ");</script></body></html>";

  const result = extractSharedConversation(html, url);
  assert.equal(result.conversation.messageCount, 2);
  assert.deepEqual(result.conversation.messages.map(item => item.plainText), ["Deferred question.", "Deferred answer."]);
});
