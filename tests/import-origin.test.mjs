import test from "node:test";
import assert from "node:assert/strict";
import { OPTIONS, POST } from "../src/app/api/shared-link/inspect/route.ts";
import { importOrigin } from "../src/lib/security/import-origin.ts";

test("only explicit HTTPS origins can receive shares", () => {
  assert.equal(importOrigin(), "");
  assert.equal(importOrigin("https://app.example/"), "https://app.example");
  for (const value of ["http://app.example", "https://app.example/path", "*", "https://a@b.example"]) {
    assert.throws(() => importOrigin(value));
  }
});

test("import service accepts only the configured cross-origin frontend", async t => {
  const saved = process.env.SHARED_LINK_FRONTEND_ORIGIN;
  t.after(() => {
    if (saved === undefined) delete process.env.SHARED_LINK_FRONTEND_ORIGIN;
    else process.env.SHARED_LINK_FRONTEND_ORIGIN = saved;
  });
  const app = "https://app.example";
  process.env.SHARED_LINK_FRONTEND_ORIGIN = app;
  const request = origin => new Request("https://import.example/api/shared-link/inspect", {
    method: "POST", headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://chatgpt.com/c/private", retrieve: true }),
  });
  for (const handler of [OPTIONS, POST]) {
    assert.equal((await handler(request(app + ".invalid"))).status, 403);
    const response = await handler(request(app));
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), app);
    assert.equal(response.status, handler === OPTIONS ? 204 : 400);
  }
});
