import assert from "node:assert/strict";
import test from "node:test";
import { getSharedLinkServerRetrievalMode, isVercelDeployment } from "../src/lib/extractors/shared-link-policy.ts";
import { POST } from "../src/app/api/shared-link/inspect/route.ts";

const shareUrl = "https://chatgpt.com/share/6ae00e67-ccd0-83ee-9e89-4dc44c105407";

test("server-side retrieval is disabled when no explicit opt-in is configured", () => {
  assert.equal(getSharedLinkServerRetrievalMode({}), "disabled-by-default");
  assert.equal(getSharedLinkServerRetrievalMode({ SHARED_LINK_SERVER_FETCH_ENABLED: "false" }), "disabled-by-default");
});

test("explicit opt-in enables controlled non-Vercel retrieval", () => {
  assert.equal(
    getSharedLinkServerRetrievalMode({ SHARED_LINK_SERVER_FETCH_ENABLED: "true" }),
    "enabled-by-configuration",
  );
});

test("Vercel system environment markers always block server-side retrieval", () => {
  const markers = [
    { VERCEL: "1" },
    { VERCEL_ENV: "production" },
    { VERCEL_ENV: "preview" },
    { VERCEL_URL: "project.vercel.app" },
  ];

  for (const marker of markers) {
    assert.equal(isVercelDeployment(marker), true);
    assert.equal(
      getSharedLinkServerRetrievalMode({
        ...marker,
        SHARED_LINK_SERVER_FETCH_ENABLED: "true",
      }),
      "blocked-by-vercel-policy",
    );
  }
});

test("Vercel guard prevents the API from calling the remote fetcher even when opted in", async () => {
  const originalFlag = process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
  const originalVercel = process.env.VERCEL;
  const originalVercelEnv = process.env.VERCEL_ENV;
  const originalVercelUrl = process.env.VERCEL_URL;
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  try {
    process.env.SHARED_LINK_SERVER_FETCH_ENABLED = "true";
    process.env.VERCEL = "1";
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_URL;
    globalThis.fetch = async () => {
      fetchCalls++;
      throw new Error("Remote fetch must not run on Vercel.");
    };

    const response = await POST(new Request("https://example.test/api/shared-link/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: shareUrl, retrieve: true }),
    }));
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.ok, true);
    assert.equal(result.retrieval, "disabled");
    assert.equal(result.retrievalReason, "blocked-by-vercel-policy");
    assert.equal(result.code, "SERVER_RETRIEVAL_DISABLED");
    assert.match(result.message, /blocked on Vercel/);
    assert.equal(result.nextStep, "browser-capture");
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalFlag === undefined) delete process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
    else process.env.SHARED_LINK_SERVER_FETCH_ENABLED = originalFlag;
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalVercelEnv;
    if (originalVercelUrl === undefined) delete process.env.VERCEL_URL;
    else process.env.VERCEL_URL = originalVercelUrl;
  }
});

test("inspection status endpoint reports Vercel's blocked mode", async () => {
  const originalVercel = process.env.VERCEL;
  const originalFlag = process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
  try {
    process.env.VERCEL = "1";
    process.env.SHARED_LINK_SERVER_FETCH_ENABLED = "true";
    const { GET } = await import("../src/app/api/shared-link/inspect/route.ts");
    const result = await GET().json();
    assert.equal(result.retrieval, "blocked-by-vercel-policy");
    assert.ok(result.limitations.some((item) => /blocked on Vercel/.test(item)));
  } finally {
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
    if (originalFlag === undefined) delete process.env.SHARED_LINK_SERVER_FETCH_ENABLED;
    else process.env.SHARED_LINK_SERVER_FETCH_ENABLED = originalFlag;
  }
});
