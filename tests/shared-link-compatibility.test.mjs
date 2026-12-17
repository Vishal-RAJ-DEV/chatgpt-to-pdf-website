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
    { "_7": 9 },
    "data",
  ];
  const deferredFlat = encodeGraph(deferredConversation);
  const stream = JSON.stringify(rootFlat) + "\nP9:" + JSON.stringify(deferredFlat);
  const html = "<html><body><script>streamController.enqueue(" + JSON.stringify(stream) + ");</script></body></html>";

  const result = extractSharedConversation(html, url);
  assert.equal(result.conversation.messageCount, 2);
  assert.deepEqual(result.conversation.messages.map(item => item.plainText), ["Deferred question.", "Deferred answer."]);
});


test("malformed, duplicate, and missing required deferred slots fail closed", () => {
  const rootFlat = [
    { "_1": 2 },
    "loaderData",
    { "_3": 4 },
    "share",
    { "_5": 6 },
    "serverResponse",
    { "_7": 9 },
    "data",
  ];
  const validDeferred = JSON.stringify(encodeGraph({
    title: "Deferred failure fixture",
    linear_conversation: [
      { message: message("u-1", "user", "Question.") },
      { message: message("a-1", "assistant", "Answer.") },
    ],
  }));
  const rootLine = JSON.stringify(rootFlat);

  const malformed = "<html><body><script>streamController.enqueue("
    + JSON.stringify(rootLine + "\nP9:{invalid-json")
    + ");</script></body></html>";
  assert.throws(
    () => extractSharedConversation(malformed, url),
    error => error.code === "INVALID_SHARE_PAYLOAD",
  );

  const duplicate = "<html><body><script>streamController.enqueue("
    + JSON.stringify(rootLine + "\nP9:" + validDeferred + "\nP9:" + validDeferred)
    + ");</script></body></html>";
  assert.throws(
    () => extractSharedConversation(duplicate, url),
    error => error.code === "INVALID_SHARE_PAYLOAD",
  );

  const missing = "<html><body><script>streamController.enqueue("
    + JSON.stringify(rootLine)
    + ");</script></body></html>";
  assert.throws(
    () => extractSharedConversation(missing, url),
    error => error.code === "INVALID_SHARE_PAYLOAD",
  );
});

test("full browser-capture diagnostics mark only verified stable histories complete", () => {
  const diagnostics = {
    state: "complete",
    collectedMessages: 2,
    uniqueParsedMessages: 2,
    iterations: 18,
    elapsedMs: 4200,
    noProgressPasses: 0,
    topStabilityPasses: 3,
    tailStabilityPasses: 2,
    verifiedBeginning: true,
    verifiedEnd: true,
    continuityVerified: true,
    beginningEvidence: "turn-ordinal",
    gapsDetected: 0,
    gapsRecovered: 0,
    unresolvedGaps: 0,
  };
  const html = "<!doctype html><html><head><title>Verified virtual thread</title>"
    + "<meta name='chatpdf-capture-source' content='" + url + "'>"
    + "<meta name='chatpdf-capture-diagnostics' content='" + encodeURIComponent(JSON.stringify(diagnostics)) + "'>"
    + "</head><body><main>"
    + '<article data-message-author-role="user" data-message-id="user:u-0" data-testid="conversation-turn-0"><p>Question</p></article>'
    + '<article data-message-author-role="assistant" data-message-id="assistant:a-1" data-testid="conversation-turn-1"><p>Answer</p></article>'
    + "</main></body></html>";

  const result = extractSharedConversation(html, url);
  assert.equal(result.conversation.completeness.state, "complete");
  assert.equal(result.conversation.possiblyPartial, false);
  assert.equal(result.conversation.completeness.verifiedBeginning, true);
  assert.equal(result.conversation.completeness.verifiedEnd, true);
  assert.equal(result.conversation.completeness.continuityVerified, true);
  assert.ok(result.warnings.some(warning => /stable beginning and end/.test(warning)));
  assert.doesNotMatch(result.warnings.join(" "), /Static HTML snapshot only/);
});

test("count mismatches and cancelled full captures are explicitly downgraded to partial", () => {
  const diagnostics = {
    state: "known-partial",
    reason: "user-cancelled",
    collectedMessages: 3,
    verifiedBeginning: false,
    verifiedEnd: true,
    continuityVerified: true,
    unresolvedGaps: 0,
  };
  const html = "<!doctype html><html><head><title>Cancelled capture</title>"
    + "<meta name='chatpdf-capture-source' content='" + url + "'>"
    + "<meta name='chatpdf-capture-diagnostics' content='" + encodeURIComponent(JSON.stringify(diagnostics)) + "'>"
    + "</head><body><main>"
    + '<article data-message-author-role="user" data-message-id="user:u-0"><p>One</p></article>'
    + '<article data-message-author-role="assistant" data-message-id="assistant:a-1"><p>Two</p></article>'
    + "</main></body></html>";

  const result = extractSharedConversation(html, url);
  assert.equal(result.conversation.completeness.state, "known-partial");
  assert.equal(result.conversation.completeness.reason, "user-cancelled");
  assert.equal(result.conversation.possiblyPartial, true);
  assert.ok(result.warnings.some(warning => /partial \(user-cancelled\)/.test(warning)));
  assert.ok(result.warnings.some(warning => /counts did not match/.test(warning)));
});


test("complete labels are rejected when stable-pass or unique-message evidence is missing", () => {
  const diagnostics = {
    state: "complete",
    collectedMessages: 2,
    uniqueParsedMessages: 2,
    iterations: 12,
    topStabilityPasses: 1,
    tailStabilityPasses: 2,
    verifiedBeginning: true,
    verifiedEnd: true,
    continuityVerified: true,
    gapsDetected: 0,
    gapsRecovered: 0,
    unresolvedGaps: 0,
    noProgressPasses: 0,
  };
  const html = "<!doctype html><html><head><title>Insufficient diagnostics</title>"
    + "<meta name='chatpdf-capture-source' content='" + url + "'>"
    + "<meta name='chatpdf-capture-diagnostics' content='" + encodeURIComponent(JSON.stringify(diagnostics)) + "'>"
    + "</head><body><main>"
    + '<article data-message-author-role="user" data-message-id="user:u-0"><p>Question</p></article>'
    + '<article data-message-author-role="assistant" data-message-id="assistant:a-1"><p>Answer</p></article>'
    + "</main></body></html>";

  const result = extractSharedConversation(html, url);
  assert.equal(result.conversation.completeness.state, "known-partial");
  assert.equal(result.conversation.possiblyPartial, true);
  assert.equal(result.conversation.completeness.verifiedBeginning, false);
  assert.ok(result.warnings.some(warning => /partial/.test(warning)));
});

test("public Conversation list preserves repeated prompts, order and rich blocks", async () => {
  const turns = Array.from({ length: 6 }, (_, i) => `
    <li><h4 aria-label="You said:"></h4><div data-user-message-bubble><p>Again</p></div></li>
    <li><h4 aria-label="ChatGPT said:"></h4><p>Answer ${i}</p><pre><code class="language-cpp">int x = ${i};</code></pre>
      <ol><li>detail</li></ol><button>Copy</button></li>`).join("");
  const html = `<ol aria-label="Conversation">${turns}</ol>`;
  const { conversation } = await retrieveSharedConversation(url, async () =>
    new Response(html, { headers: { "Content-Type": "text/html" } }));
  assert.equal(conversation.messages.length, 12);
  assert.equal(conversation.stats.codeBlocks, 6);
  assert.equal(conversation.possiblyPartial, true);
  for (const [i, message] of conversation.messages.entries()) {
    assert.equal(message.role, i % 2 ? "assistant" : "user");
    assert.doesNotMatch(message.plainText, /said:|Copy/);
    if (i % 2) assert.ok(message.plainText.includes("Answer " + Math.floor(i / 2)));
    else assert.equal(message.plainText, "Again");
  }
});

test("unrelated lists and quoted role headings cannot manufacture a transcript", () => {
  for (const html of [
    '<ol><li><h4>You said:</h4>example</li></ol>',
    '<ol aria-label="Conversation"><li><div><h4>You said:</h4>quoted</div></li></ol>',
    '<ol aria-label="Conversation"><li><h4>You said: something</h4>quoted</li></ol>',
  ]) assert.throws(() => extractSharedConversation(html, url), { code: "NO_CONVERSATION" });
});

test("a public preview with only a self-link is distinct from an expired share", () => {
  const preview = `<title>Check out this chat</title><body><a href="${url}">Check out this chat</a></body>`;
  assert.throws(() => extractSharedConversation(preview, url), { code: "SHARE_PREVIEW_ONLY" });
});

test("protocol 2 shares preserve direct role and Markdown content records in order", () => {
  const html = mobileHtml({
    conversationSourceProtocol: 2, kind: "conversation",
    conversation: { title: "Test", messages: [
      { id: "u1", role: "user", content: "Explain" },
      { id: "a1", role: "assistant", content: "## Example\n\n```cpp\nint x = 42;\n```" },
      { id: "u2", role: "user", content: "Explain" },
      { id: "a2", role: "assistant", content: "Last reply" },
    ] },
  });
  const { conversation } = extractSharedConversation(html, url);
  assert.deepEqual(conversation.messages.map(m => m.role), ["user", "assistant", "user", "assistant"]);
  assert.equal(conversation.stats.codeBlocks, 1);
  assert.equal(conversation.messages[3].plainText, "Last reply");
});

test("public writing blocks use the authored text once without app metadata", () => {
  const original = ':::writing{title="Notes"}\n**Keep me**\n:::';
  const {conversation} = extractSharedConversation(mobileHtml({
    kind: "conversation", conversationSourceProtocol: 2,
    conversation: {messages: [
      {role: "user", content: "Original", source: {markdown: "Wrong"}},
      {role: "assistant", content: 'Keep me {"showLoginRequiredCard":false}',
        source: {markdown: original, references: [{type: "writing"}]}},
    ]},
  }), url);
  assert.deepEqual(conversation.messages.map(m => m.plainText), ["Original", "Keep me"]);
  assert.equal(conversation.messages[1].blocks[0].children[0].bold, true);
});

test("public rich source restores the heading and referenced code without executing scripts", () => {
  const dil = {renderer: "dil-v2", constants: {0: "Heading"},
    code: 'DIL.render(__dil.jsx(__dil.Fragment,null,__dil.jsx("title",{size:"xl"},__dilConstants["0"]),__dil.jsx("__chatgptClientDefinedWidget",{invocationId:"w"})))',
    clientDefinedWidgets: {w: {refIndex: 0}}};
  const {conversation} = extractSharedConversation(mobileHtml({
    kind: "conversation", conversationSourceProtocol: 2,
    conversation: {messages: [{role: "assistant", content: "Log in to view this content.# Heading",
      source: {dil, references: [{data: {category: "code_block", data: {language: "cpp", content: "a < b"}}}]}}]},
  }), url);
  const [heading, code] = conversation.messages[0].blocks;
  assert.equal(heading.type, "heading");
  assert.equal(code.code, "a < b");
  assert.doesNotMatch(conversation.messages[0].plainText, /Log in/);
});

test("rich cards use theme borders and extension-compatible computed colors", () => {
  const dil = { renderer: "dil-v2",
    code: 'DIL.render(__dil.jsx("box",{border:true},__dil.jsx("text",{color:"secondary"},"Output")))' };
  const {conversation} = extractSharedConversation(mobileHtml({
    kind: "conversation", conversationSourceProtocol: 2,
    conversation: {messages: [{role: "assistant", content: "Output", source: {dil}}]},
  }), url);
  const card = conversation.messages[0].blocks[0];
  assert.equal(card.card, true);
  assert.equal(card.sourceBorder, undefined);
  assert.equal(card.blocks[0].children[0].sourceColor, "rgb(115, 115, 115)");
});

test("file citations preserve sibling images, SVG connectors and masked upload turns", () => {
  const dil = {
    renderer: "dil-v2",
    code: `DIL.render(__dil.jsx(__dil.Fragment,null,
      __dil.jsx(AsyncImage,{maxWidth:"88px",__resolutionId:"photo"}),
      __dil.jsx("svg",{viewBox:"0 0 320 55",width:"100%"},
        __dil.jsx("path",{d:"M160 0 L80 48",strokeWidth:1.5,stroke:"currentColor",fill:"none"})),
      __dil.jsx(FileCite,{__resolutionId:"file"}),
      __dil.jsx("text",null,"Final paragraph")))`,
    appData: {opGenui: {componentResults: {
      photo: {state: {images: [{
        content_url:"https://example.org/full.png", original_content_url:"https://example.org/original.png",
        thumbnail_url:"https://example.org/small.png", content_size: {width:2048,height:1448},
      }]}},
      file: {state: {file_name:"Lecture.pptx",file_id:"private-id"}},
    }}},
  };
  const {conversation} = extractSharedConversation(mobileHtml({
    kind:"conversation", conversationSourceProtocol:2,
    conversation:{messages:[
      {role:"user",content:"",maskedUploads:["file"]},
      {role:"assistant",content:"Flattened text",source:{dil}},
    ]},
  }),url);
  assert.equal(conversation.messageCount,2);
  assert.equal(conversation.stats.images,2);
  const reply=conversation.messages[1];
  const [photo,diagram]=reply.blocks;
  assert.equal(photo.width,88);
  assert.deepEqual(photo.alternateSources,["https://example.org/original.png","https://example.org/small.png"]);
  assert.match(decodeURIComponent(diagram.src),/stroke-width="1.5"/);
  assert.match(reply.plainText,/Lecture.pptx/);
  assert.match(reply.plainText,/Final paragraph/);
  assert.doesNotMatch(JSON.stringify(conversation),/private-id|Flattened text/);
});
