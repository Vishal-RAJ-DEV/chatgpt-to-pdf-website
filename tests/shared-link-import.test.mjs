import assert from "node:assert/strict";
import test from "node:test";
import { extractSharedConversation, recoverPublicShare, retrieveSharedConversation, SharedImportError } from "../src/lib/extractors/shared-link-import.ts";
import { POST } from "../src/app/api/shared-link/inspect/route.ts";

const url = "https://chatgpt.com/share/6ae00e67-ccd0-83ee-9e89-4dc44c105407";
const message = (id, role, text, extra = {}) => ({ id, author: {role}, recipient: "all", content: {content_type:"text", parts:[text]}, ...extra });
const exported = {
  title: "Shared test", current_node: "final",
  mapping: {
    user: { parent:null, message:message("u", "user", "Explain code") },
    hidden: { parent:"user", message:message("h", "assistant", "hidden", {metadata:{is_visually_hidden_from_conversation:true}}) },
    tool: { parent:"hidden", message:message("t", "assistant", "tool call", {recipient:"functions.exec"}) },
    reasoning: {parent:"tool", message:message("r", "assistant", "reasoning", {content:{content_type:"thoughts", parts:["internal"]}})},
    final: {parent:"reasoning", message:message("a", "assistant", "## Example\n\n```js\nconst x = 1;\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |")},
    alternate: {parent:"user", message:message("alternate", "assistant", "Wrong branch")},
  },
};
function streamHtml(data) {
  const values = [];
  function encode(value) {
    if (value === null) return -5;
    const index = values.length;
    values.push(null);
    values[index] = Array.isArray(value) ? value.map(encode) : typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([k,v]) => ["_"+encode(k),encode(v)])) : value;
    return index;
  }
  encode({loaderData:{share:{serverResponse:{data}}}});
  return `<script>window.__reactRouterContext.streamController.enqueue(${JSON.stringify(JSON.stringify(values))});</script>`;
}
const html = streamHtml(exported);
test("modern streamed shares preserve active branch and rich content, excluding hidden and tool messages", () => {
  const {conversation} = extractSharedConversation(html, url);
  assert.equal(conversation.title, "Shared test");
  assert.deepEqual(conversation.messages.map(m=>m.role), ["user","assistant"]);
  assert.equal(conversation.stats.codeBlocks, 1);
  assert.equal(conversation.url,url);
  assert.equal(conversation.capturedUrl,url);
  assert.doesNotMatch(JSON.stringify(conversation), /Wrong branch|tool call|internal|"hidden"/);
});
test("legacy JSON and static HTML remain supported without evaluating scripts", () => {
  assert.equal(extractSharedConversation(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:exported}})}</script>`,url).conversation.messageCount,2);
  assert.equal(extractSharedConversation('<article data-role="user">Hello</article><script>throw Error("never run")</script>',url).conversation.messageCount,1);
  assert.throws(()=>extractSharedConversation('<html>Sign in</html>',url),{code:"NO_CONVERSATION"});
});
test("retrieval canonicalizes URLs, omits credentials, disables redirects and caching", async () => {
  const result = await retrieveSharedConversation(url+"?tracking=secret", async (target,options) => {
    assert.equal(target,url);
    assert.equal(options.redirect,"manual");
    assert.equal(options.credentials,"omit");
    assert.equal(options.cache,"no-store");
    assert.ok(options.signal);
    return new Response(html,{headers:{"Content-Type":"text/html"}});
  });
  assert.equal(result.conversation.messageCount,2);
  await assert.rejects(retrieveSharedConversation("http://127.0.0.1",()=>assert.fail("must not fetch")),{code:"UNSAFE_URL"});
});
test("blocked, redirected, oversized, non-HTML and failed upstream responses produce controlled errors", async () => {
  for (const status of [302,403,429]) {
    await assert.rejects(retrieveSharedConversation(url,async()=>new Response("blocked",{status})),{code:"SHARE_UNAVAILABLE"});
  }
  for (const status of [404,410]) {
    await assert.rejects(retrieveSharedConversation(url,async()=>new Response("missing",{status})),{code:"SHARE_NOT_FOUND"});
  }
  for (const status of [500,503]) {
    await assert.rejects(retrieveSharedConversation(url,async()=>new Response("upstream failure",{status})),{code:"UPSTREAM_UNAVAILABLE"});
  }
  await assert.rejects(retrieveSharedConversation(url,async()=>new Response("{}",{headers:{"Content-Type":"application/json"}})),{code:"UNEXPECTED_RESPONSE"});
  await assert.rejects(retrieveSharedConversation(url,async()=>new Response("x".repeat(8_000_001),{headers:{"Content-Type":"text/html"}})),{code:"SHARE_TOO_LARGE"});
  await assert.rejects(retrieveSharedConversation(url,async()=>{throw new Error("network")}),{code:"IMPORT_FAILED"});
});
test("API retrieval returns a conversation the client can send to PDF controls", async () => {
  const original = globalThis.fetch;
  const originalFlag = process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
  try {
    process.env.SHARED_LINK_SERVER_FETCH_ENABLED = "true";
    globalThis.fetch = async()=>new Response(html,{headers:{"Content-Type":"text/html"}});
    const response=await POST(new Request("https://example.test/api/shared-link/inspect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url,retrieve:true})}));
    const result=await response.json();
    assert.equal(response.status,200);
    assert.equal(result.conversionReady,true);
    assert.equal(result.conversation.messageCount,2);
    assert.equal(response.headers.get("cache-control"),"no-store");
    globalThis.fetch = async()=>new Response("blocked",{status:403});
    const blocked=await POST(new Request("https://example.test/api/shared-link/inspect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url,retrieve:true})}));
    assert.equal(blocked.status,502);
    const blockedResult = await blocked.json();
    assert.equal(blockedResult.conversionReady,false);
    assert.equal(blockedResult.code,"SHARE_UNAVAILABLE");

    globalThis.fetch = async()=>new Response("upstream failure",{status:503});
    const upstream=await POST(new Request("https://example.test/api/shared-link/inspect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url,retrieve:true})}));
    assert.equal(upstream.status,502);
    const upstreamResult=await upstream.json();
    assert.equal(upstreamResult.conversionReady,false);
    assert.equal(upstreamResult.code,"UPSTREAM_UNAVAILABLE");
  } finally {
    globalThis.fetch=original;
    if (originalFlag === undefined) delete process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
    else process.env.SHARED_LINK_SERVER_FETCH_ENABLED = originalFlag;
  }
});


test("the API labels disabled server retrieval distinctly", async () => {
  const originalFlag = process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
  try {
    delete process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
    const response = await POST(new Request("https://example.test/api/shared-link/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, retrieve: true })
    }));
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.ok, true);
    assert.equal(result.conversionReady, false);
    assert.equal(result.retrieval, "disabled");
    assert.equal(result.code, "SERVER_RETRIEVAL_DISABLED");
    assert.equal(result.nextStep, "browser-capture");
  } finally {
    if (originalFlag === undefined) delete process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
    else process.env.SHARED_LINK_SERVER_FETCH_ENABLED = originalFlag;
  }
});

test("request timeout is returned as an explicit upstream timeout", async () => {
  await assert.rejects(
    retrieveSharedConversation(url, async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }),
    error => error.code === "UPSTREAM_TIMEOUT" && error.statusCode === 504
  );
});

test("a persistent upstream failure recovers the public active branch without private or alternate content", async () => {
  const initial = new SharedImportError("UPSTREAM_UNAVAILABLE", "Unavailable", 502);
  const snapshot = { ...exported, is_public: true, conversation_id: url.split("/").pop() };
  let requests = 0;
  const result = await recoverPublicShare(url + "?ogimg=plain", initial, async (endpoint, options) => {
    requests++;
    assert.equal(endpoint, url.replace("/share/", "/backend-anon/share/"));
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "manual");
    assert.equal(options.cache, "no-store");
    assert.deepEqual(options.headers, { Accept: "application/json" });
    return Response.json(snapshot);
  });
  assert.equal(requests, 1);
  assert.equal(result.canonicalUrl, url);
  assert.equal(result.conversation.url, url);
  assert.deepEqual(result.conversation.messages.map(m => m.id), ["u", "a"]);
  assert.doesNotMatch(JSON.stringify(result), /Wrong branch|tool call|internal|hidden/);
});

test("incomplete replies can recover, but a different, blocked or incomplete snapshot cannot replace the share", async () => {
  const initial = new SharedImportError("INCOMPLETE_SHARE", "Missing answer");
  const valid = { ...exported, is_public: true, conversation_id: url.split("/").pop() };
  const recovered = await recoverPublicShare(url, initial, async () => Response.json(valid));
  assert.equal(recovered.conversation.messageCount, 2);
  for (const change of [
    { is_public: false }, { conversation_id: "wrong" }, { current_node: "missing" },
    { moderation_state: { has_been_blocked: true } }, { current_node: "user" },
    { mapping: { final: { parent: null, message: message("a", "assistant", "This response couldn’t load.") } } },
  ]) {
    await assert.rejects(recoverPublicShare(url, initial, async () => Response.json({ ...valid, ...change })),
      error => error === initial);
  }
  for (const invalid of [new Response("error", { status: 503 }), new Response("preview"),
    Response.json("x".repeat(8_000_001)), new Response(null, { status: 302 })]) {
    await assert.rejects(recoverPublicShare(url, initial, async () => invalid), error => error === initial);
  }
});

test("never request an alternate snapshot for private URLs, denied access, or deleted shares", async () => {
  let calls = 0;
  for (const [input, code] of [[url, "SHARE_NOT_FOUND"], [url, "SHARE_UNAVAILABLE"],
    [url.replace("/share/", "/c/"), "INCOMPLETE_SHARE"]]) {
    const failure = new SharedImportError(code, "unavailable");
    await assert.rejects(recoverPublicShare(input, failure, async () => { calls++; }), error => error === failure);
  }
  assert.equal(calls, 0);
});
