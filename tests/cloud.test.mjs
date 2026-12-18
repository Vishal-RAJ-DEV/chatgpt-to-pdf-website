import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { createSaveHandler } from "../src/lib/cloud/save.ts";
import {
  displayName,
  newObjectName,
  maxRequestBytes,
  fileLabel,
  folderPath,
} from "../src/lib/cloud/file.ts";
import { publicAddress } from "../src/lib/cloud/remote-image.ts";
import { richFixture, preferences } from "./browser/fixtures.mjs";

const id = crypto.randomUUID();
const document = {
  conversation: richFixture(),
  preferences: preferences({
    messageFilter: "assistant",
    excludeUserMessages: true,
  }),
  userId: "untrusted",
  path: "other/unsafe.pdf",
};
const request = (data = document, token = "test", compressed = false) =>
  new Request("https://example.org/api/files", {
    method: "POST",
    headers: {
      ...(token ? { authorization: "Bearer " + token } : {}),
      "content-type": compressed ? "application/gzip" : "application/json",
    },
    body: compressed ? gzipSync(JSON.stringify(data)) : JSON.stringify(data),
  });
function clientFor(token, uploads = [], fail = false) {
  return createClient("https://fixture.supabase.co", "sb_publishable_fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: "Bearer " + token },
      fetch: async (url, opts) => {
        const path = new URL(url).pathname;
        if (path === "/auth/v1/user")
          return token === "test"
            ? Response.json({ id })
            : Response.json({ message: "expired" }, { status: 401 });
        uploads.push({
          path,
          token: new Headers(opts.headers).get("Authorization"),
          body: opts.body,
        });
        return fail
          ? Response.json({ message: "internal diagnostics" }, { status: 403 })
          : Response.json({ Key: path, Id: crypto.randomUUID() });
      },
    },
  });
}
const fake = async () => ({
  pdf: Buffer.from("%PDF-1.7"),
  missing: 0,
  diagrams: 0,
});

test("the upload uses only the validated user path and filtered messages", async () => {
  const uploads = [];
  const handler = createSaveHandler(
    (token) => clientFor(token, uploads),
    async (payload) => {
      assert.deepEqual(
        payload.conversation.messages.map((m) => m.role),
        ["assistant"],
      );
      return fake();
    },
  );
  for (const compressed of [true, false]) {
    const res = await handler(request(document, "test", compressed));
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(displayName(data.name), "Chunk 9 PDF Real Browser.pdf");
    assert.equal(
      uploads.at(-1).path,
      "/storage/v1/object/cobalt-pdfs/" + id + "/" + data.name,
    );
    assert.equal(uploads.at(-1).token, "Bearer test");
    assert.equal(uploads.at(-1).body.toString(), "%PDF-1.7");
  }
  assert.notEqual(uploads[0].path, uploads[1].path);
});

test("guests, expired sessions, invalid data and oversized bodies cannot start a renderer", async () => {
  let runs = 0;
  const handler = createSaveHandler(clientFor, async () => {
    runs++;
    return fake();
  });
  for (const [input, status] of [
    [request(document, ""), 401],
    [request(document, "expired"), 401],
    [request({}), 400],
    [request("a".repeat(maxRequestBytes)), 413],
  ]) {
    const res = await handler(input);
    assert.equal(res.status, status);
    assert.match(res.headers.get("cache-control"), /no-store/);
  }
  assert.equal(runs, 0);
});

test("concurrent saves are bounded and failed uploads are never reported as success", async () => {
  let notify, release;
  const ready = new Promise((r) => {
    notify = r;
  });
  const gate = new Promise((r) => {
    release = r;
  });
  const handler = createSaveHandler(
    (t) => clientFor(t, [], true),
    async () => {
      notify();
      await gate;
      return fake();
    },
  );
  const first = handler(request());
  await ready;
  assert.equal((await handler(request())).status, 429);
  release();
  const res = await first;
  assert.equal(res.status, 502);
  assert.doesNotMatch(await res.text(), /internal diagnostics/);
  assert.equal((await handler(request())).status, 502);
});

test("Unicode names round-trip and path separators cannot be introduced", () => {
  const name = newObjectName("परीक्षा 📝/Q1.pdf");
  assert.equal(displayName(name), "परीक्षा 📝 Q1.pdf");
  assert.equal(displayName("../" + name), null);
  assert.equal(displayName("bad.pdf"), null);
});

test("only public IPv4 image destinations can be requested by the renderer", () => {
  for (const ip of [
    "127.0.0.1",
    "169.254.169.254",
    "10.0.0.2",
    "172.16.0.1",
    "192.168.100.1",
    "100.64.0.1",
    "::1",
    "0.0.0.0",
    "168.63.129.16",
  ])
    assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress("1.1.1.1"), true);
});

test("logical folders stay in one owner key, preserve Unicode and reject unsafe paths", () => {
  const key = newObjectName("Study.pdf", "Engineering / गणित");
  assert.deepEqual(fileLabel(key), {
    title: "Study.pdf",
    folder: "Engineering/गणित",
  });
  assert.equal(key.includes("/"), false);
  assert.equal(fileLabel(newObjectName("Notes")).folder, "");
  assert.ok(newObjectName("🌐".repeat(96), "x".repeat(160)).length <= 554);
  for (const input of [
    "../other",
    "A//B",
    "A/./B",
    "a\\b",
    "x".repeat(161),
    {},
    null,
  ])
    assert.throws(() => folderPath(input));
});

test("reject invalid folder before rendering or uploading", async () => {
  let runs = 0;
  const handler = createSaveHandler(clientFor, async () => {
    runs++;
    return fake();
  });
  assert.equal(
    (await handler(request({ ...document, folder: "../other" }))).status,
    400,
  );
  assert.equal(runs, 0);
});
