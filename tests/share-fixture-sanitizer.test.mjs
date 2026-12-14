import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { extractSharedConversation } from "../src/lib/extractors/shared-page-import.ts";
import { sanitizeShareFixture } from "../scripts/lib/share-fixture-sanitizer.mjs";

const execFileAsync = promisify(execFile);
const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const sourceUrl = "https://chatgpt.com/share/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function wrap(payload) {
  return "<!doctype html><html><head><title>PRIVATE_PROJECT_TITLE</title>"
    + "<meta name=\"session-token\" content=\"PRIVATE_SESSION_TOKEN\">"
    + "</head><body><script id=\"__WEB_MOBILE_DATA__\" type=\"application/json\">"
    + JSON.stringify(payload)
    + "</script><script>const requestId = \"PRIVATE_REQUEST_ID\";</script></body></html>";
}

const successPayload = {
  conversationSourceProtocol: "2",
  kind: "conversation",
  conversation: {
    title: "PRIVATE_PROJECT_TITLE",
    id: "PRIVATE_CONVERSATION_ID",
    messages: [
      {
        id: "PRIVATE_USER_MESSAGE_ID",
        author: { role: "user" },
        recipient: "all",
        content: { content_type: "text", parts: ["PRIVATE_EMAIL someone@example.com\n\nSee [private link](https://private.example/path)."] },
      },
      {
        id: "PRIVATE_ASSISTANT_MESSAGE_ID",
        author: { role: "assistant" },
        recipient: "all",
        content: {
          content_type: "text",
          parts: ["# PRIVATE_HEADING\n\n- PRIVATE_LIST_ITEM\n\n\u0060\u0060\u0060ts\nconst privateToken = \"PRIVATE_TOKEN\";\n\u0060\u0060\u0060\n\n| PRIVATE_HEADER | PRIVATE_VALUE |\n|---|---|\n| PRIVATE_CELL | PRIVATE_CELL_VALUE |"],
        },
      },
    ],
  },
  request_id: "PRIVATE_REQUEST_ID",
  requestId: 987654321,
  account_id: 123456789,
  createdAt: 1765728000000,
  "someone@example.com": "PRIVATE_DYNAMIC_KEY_VALUE",
  source_url: "https://private.example/share",
};

test("sanitizer removes identifiers, URLs and transcript text while retaining message and rich-content structure", () => {
  const result = sanitizeShareFixture({
    html: wrap(successPayload),
    httpStatus: 200,
    capturedAt: "2026-12-14T10:00:00.000Z",
  });

  for (const secret of [
    "PRIVATE_PROJECT_TITLE", "PRIVATE_CONVERSATION_ID", "PRIVATE_USER_MESSAGE_ID",
    "PRIVATE_ASSISTANT_MESSAGE_ID", "PRIVATE_EMAIL", "someone@example.com",
    "PRIVATE_TOKEN", "PRIVATE_REQUEST_ID", "PRIVATE_SESSION_TOKEN",
    "https://private.example", "private link",
    "PRIVATE_DYNAMIC_KEY_VALUE", "someone@example.com",
    "987654321", "123456789", "1765728000000",
  ]) {
    assert.equal(result.html.includes(secret), false, "leaked value: " + secret);
  }

  const imported = extractSharedConversation(result.html, sourceUrl).conversation;
  assert.equal(imported.messageCount, 2);
  assert.deepEqual(imported.messages.map(message => message.role), ["user", "assistant"]);
  assert.equal(new Set(imported.messages.map(message => message.id)).size, 2);
  const blocks = imported.messages.flatMap(message => message.blocks.map(block => block.type));
  assert.ok(blocks.includes("code"));
  assert.ok(blocks.includes("table"));
  assert.ok(blocks.includes("unordered-list"));
  assert.equal(result.manifest.classification, "sanitized-live-share");
  assert.equal(result.manifest.sourceEvidence.manualChecks.messageCountAndOrder, false);
  assert.equal(result.manifest.sourceEvidence.manualChecks.previewReviewed, false);
  assert.equal(result.manifest.sourceEvidence.manualChecks.pdfReviewed, false);
  assert.equal(result.manifest.expected.messageCount, 2);
  assert.equal(result.summary.responseStatus, 200);
});

test("sanitizer reduces a not_found response to protocol, error kind and observed status", () => {
  const result = sanitizeShareFixture({
    html: wrap({
      conversationSourceProtocol: "2",
      kind: "not_found",
      failedEntity: {
        kind: "conversation",
        status: 503,
        id: "PRIVATE_FAILED_ENTITY_ID",
        request_id: "PRIVATE_REQUEST_ID",
        message: "PRIVATE_ERROR_DETAILS",
        url: "https://private.example/share",
      },
      requestId: "PRIVATE_TOP_LEVEL_REQUEST_ID",
    }),
    httpStatus: 503,
    capturedAt: "2026-12-14T10:01:00.000Z",
  });

  assert.equal(result.manifest.classification, "sanitized-live-error");
  assert.equal(result.manifest.sourceProtocol, "web-mobile-data-v2-error");
  assert.equal(result.manifest.expected.errorCode, "UPSTREAM_UNAVAILABLE");
  assert.equal(result.manifest.expected.responseStatus, 503);
  assert.equal(result.manifest.expected.failedEntityStatus, 503);
  assert.ok(result.html.includes('"status": 503'));
  assert.equal(result.html.includes("PRIVATE_"), false);
  assert.equal(result.html.includes("private.example"), false);
  assert.equal(result.html.includes("requestId"), false);
  assert.equal(result.html.includes("PRIVATE_ERROR_DETAILS"), false);
  assert.equal(result.manifest.sourceEvidence.manualChecks.responseStatusAndShape, false);
});

test("sanitizer refuses inconsistent response status and unrecognized payload kinds", () => {
  assert.throws(() => sanitizeShareFixture({
    html: wrap({ conversationSourceProtocol: "2", kind: "not_found", failedEntity: { kind: "conversation", status: 503 } }),
    httpStatus: 200,
  }), /does not match failedEntity.status/);

  assert.throws(() => sanitizeShareFixture({
    html: wrap({ conversationSourceProtocol: "2", kind: "unknown" }),
    httpStatus: 200,
  }), /not conversation or not_found/);

  assert.throws(() => sanitizeShareFixture({
    html: "<html><body>not a mobile payload</body></html>",
    httpStatus: 200,
  }), /No script#__WEB_MOBILE_DATA__/);
});

test("sanitizer CLI writes private-mode files and a manifest with human checks disabled", async () => {
  const tempDir = await mkdtemp(join(tmpdir(), "chatpdf-sanitizer-"));
  try {
    const inputPath = join(tempDir, "private-capture.html");
    const outputPath = join(tempDir, "sanitized.html");
    const manifestPath = join(tempDir, "manifest.json");
    await writeFile(inputPath, wrap(successPayload), "utf8");

    const { stdout } = await execFileAsync(process.execPath, [
      "--import", "tsx", "scripts/lib/share-fixture-sanitizer.mjs",
      inputPath, outputPath, manifestPath,
      "--http-status", "200",
      "--captured-at", "2026-12-14T10:00:00.000Z",
    ], { cwd: repoRoot });

    const report = JSON.parse(stdout);
    const [html, manifestText, fileInfo] = await Promise.all([
      readFile(outputPath, "utf8"),
      readFile(manifestPath, "utf8"),
      stat(outputPath),
    ]);
    const manifest = JSON.parse(manifestText);
    assert.equal(report.classification, "sanitized-live-share");
    assert.equal(report.manualChecksInitiallyFalse, true);
    assert.equal(manifest.sourceEvidence.manualChecks.messageCountAndOrder, false);
    assert.equal(manifest.sourceEvidence.manualChecks.previewReviewed, false);
    assert.equal(manifest.sourceEvidence.manualChecks.pdfReviewed, false);
    assert.equal(html.includes("PRIVATE_PROJECT_TITLE"), false);
    assert.equal(html.includes("PRIVATE_SESSION_TOKEN"), false);
    assert.equal(fileInfo.mode & 0o777, 0o600);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
