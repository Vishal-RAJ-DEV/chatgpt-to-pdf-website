import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { validateShareFixture } from "../scripts/validate-share-fixture.mjs";

const fixturePath = new URL("./fixtures/share-mobile-v2.synthetic.html", import.meta.url);
const manifestPath = new URL("./fixtures/share-mobile-v2.synthetic.manifest.json", import.meta.url);

async function readFixture() {
  const [fixtureBytes, manifestText] = await Promise.all([
    readFile(fixturePath),
    readFile(manifestPath, "utf8")
  ]);
  return {
    fixtureBytes,
    html: fixtureBytes.toString("utf8"),
    manifest: JSON.parse(manifestText)
  };
}

test("share fixture validator checks ordered mobile messages and print handoff", async () => {
  const report = validateShareFixture(await readFixture());

  assert.equal(report.ok, true, JSON.stringify(report.issues));
  assert.equal(report.classification, "synthetic");
  assert.equal(report.detectedProtocol, "web-mobile-data-v2");
  assert.equal(report.actual.messageCount, 4);
  assert.deepEqual(report.actual.roles, ["user", "user", "assistant", "assistant"]);
  assert.equal(report.actual.uniqueMessageIds, 4);
  assert.equal(report.printHandoff.passed, true);
  assert.equal(report.printHandoff.messageCount, 4);
  assert.equal(report.liveAcceptancePassed, false);
});

test("share fixture validator fails when source identity expectations drift", async () => {
  const input = await readFixture();
  input.manifest.expected.messages[0].id = "user-002";
  const report = validateShareFixture(input);

  assert.equal(report.ok, false);
  assert.ok(report.issues.some((issue) => issue.code === "MESSAGE_ID_MISMATCH"));
});

test("share fixture validator rejects a fixture digest mismatch", async () => {
  const input = await readFixture();
  input.manifest.fixtureSha256 = "0".repeat(64);
  const report = validateShareFixture(input);

  assert.equal(report.ok, false);
  assert.ok(report.issues.some((issue) => issue.code === "FIXTURE_DIGEST_MISMATCH"));
});

test("share fixture validator requires human-reviewed source evidence for live acceptance", async () => {
  const input = await readFixture();
  input.manifest.classification = "sanitized-live-share";
  const report = validateShareFixture(input);

  assert.equal(report.ok, false);
  assert.equal(report.liveAcceptancePassed, false);
  assert.ok(report.issues.some((issue) => issue.code === "LIVE_CAPTURE_DATE_MISSING"));
  assert.ok(report.issues.some((issue) => issue.code === "LIVE_MANUAL_CHECK_MISSING"));
});
