import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { validateShareFixture } from "../scripts/validate-share-fixture.mjs";

const execFileAsync = promisify(execFile);
const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const fixturePath = new URL("./fixtures/share-mobile-v2.synthetic.html", import.meta.url);
const manifestPath = new URL("./fixtures/share-mobile-v2.synthetic.manifest.json", import.meta.url);
const errorFixturePath = new URL("./fixtures/share-mobile-v2-not-found-503.synthetic.html", import.meta.url);
const errorManifestPath = new URL("./fixtures/share-mobile-v2-not-found-503.synthetic.manifest.json", import.meta.url);

async function readFixture(fixture = fixturePath, manifest = manifestPath) {
  const [fixtureBytes, manifestText] = await Promise.all([
    readFile(fixture),
    readFile(manifest, "utf8")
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

test("share fixture validator recognizes the documented synthetic mobile 503 error shape", async () => {
  const report = validateShareFixture(await readFixture(errorFixturePath, errorManifestPath));

  assert.equal(report.ok, true, JSON.stringify(report.issues));
  assert.equal(report.classification, "synthetic");
  assert.equal(report.detectedProtocol, "web-mobile-data-v2-error");
  assert.equal(report.actual.outcome, "expected-error");
  assert.equal(report.actual.errorCode, "UPSTREAM_UNAVAILABLE");
  assert.equal(report.actual.responseStatus, 503);
  assert.equal(report.actual.failedEntityStatus, 503);
  assert.equal(report.printHandoff.notApplicable, true);
  assert.equal(report.liveAcceptancePassed, false);
});

test("validator CLI emits a machine-readable error-fixture report", async () => {
  const { stdout } = await execFileAsync(process.execPath, [
    "--import", "tsx", "scripts/validate-share-fixture.mjs",
    "tests/fixtures/share-mobile-v2-not-found-503.synthetic.html",
    "tests/fixtures/share-mobile-v2-not-found-503.synthetic.manifest.json",
  ], { cwd: repoRoot });
  const report = JSON.parse(stdout);
  assert.equal(report.ok, true);
  assert.equal(report.actual.errorCode, "UPSTREAM_UNAVAILABLE");
  assert.equal(report.actual.responseStatus, 503);

  await assert.rejects(
    execFileAsync(process.execPath, [
      "--import", "tsx", "scripts/validate-share-fixture.mjs",
      "tests/fixtures/share-mobile-v2-not-found-503.synthetic.html",
      "tests/fixtures/share-mobile-v2-not-found-503.synthetic.manifest.json",
      "--require-live",
    ], { cwd: repoRoot }),
    error => error.code === 1 && String(error.stdout).includes("LIVE_FIXTURE_REQUIRED")
  );
});
