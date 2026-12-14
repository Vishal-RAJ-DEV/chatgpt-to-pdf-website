#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractSharedConversation } from "../src/lib/extractors/shared-page-import.ts";
import { preparePrintPayload } from "../src/lib/pdf/print-job.ts";

const MAX_FIXTURE_BYTES = 8_000_000;
const REDACTED_SHARE_URL = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000003";
const CLASSIFICATIONS = new Set(["synthetic", "sanitized-live-share", "sanitized-live-error"]);
const PROTOCOLS = new Set([
  "web-mobile-data-v2",
  "web-mobile-data-v2-error",
  "react-router-turbo-stream",
  "next-data",
  "dom-capture",
  "static-html"
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function addIssue(issues, code, message) {
  issues.push({ code, message });
}

function readMobilePayload(html) {
  const scripts = html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi);
  for (const match of scripts) {
    if (!/\bid\s*=\s*["']__WEB_MOBILE_DATA__["']/i.test(match[1])) continue;
    try {
      return JSON.parse(match[2]);
    } catch {
      return null;
    }
  }
  return null;
}

function detectShareProtocol(html) {
  const mobile = readMobilePayload(html);
  if (mobile) {
    if (mobile.conversationSourceProtocol !== "2" && mobile.conversationSourceProtocol !== 2) {
      return "web-mobile-data-unsupported";
    }
    if (mobile.kind === "not_found") return "web-mobile-data-v2-error";
    if (mobile.kind === "conversation") return "web-mobile-data-v2";
    return "web-mobile-data-unsupported";
  }
  if (/id\s*=\s*["']__WEB_MOBILE_DATA__["']/i.test(html)) return "web-mobile-data-malformed";
  if (/name\s*=\s*["']chatpdf-capture-diagnostics["']/i.test(html)) return "dom-capture";
  if (/streamController\.enqueue\s*\(/.test(html)) return "react-router-turbo-stream";
  if (/\bid\s*=\s*["']__NEXT_DATA__["']/i.test(html)) return "next-data";
  return "static-html";
}

function textDigest(value) {
  return sha256(Buffer.from(value, "utf8"));
}

function liveEvidenceIssues(manifest, fixtureDigest) {
  const issues = [];
  if (!["sanitized-live-share", "sanitized-live-error"].includes(manifest.classification)) return issues;

  const evidence = isRecord(manifest.sourceEvidence) ? manifest.sourceEvidence : {};
  if (typeof evidence.capturedAt !== "string" || !Number.isFinite(Date.parse(evidence.capturedAt))) {
    addIssue(issues, "LIVE_CAPTURE_DATE_MISSING", "A live fixture requires a valid sourceEvidence.capturedAt timestamp.");
  }
  if (typeof evidence.captureMethod !== "string" || !evidence.captureMethod.trim()) {
    addIssue(issues, "LIVE_CAPTURE_METHOD_MISSING", "A live fixture requires sourceEvidence.captureMethod.");
  }
  if (manifest.fixtureSha256 !== fixtureDigest) {
    addIssue(issues, "LIVE_FIXTURE_DIGEST_REQUIRED", "A live fixture must pin fixtureSha256 to the exact sanitized HTML bytes.");
  }

  if (manifest.classification === "sanitized-live-error") {
    if (!Number.isInteger(evidence.responseStatus) || evidence.responseStatus < 100 || evidence.responseStatus > 599
      || evidence.responseStatus !== manifest.expected?.responseStatus) {
      addIssue(issues, "LIVE_RESPONSE_STATUS_MISMATCH", "The live error fixture must record the observed HTTP response status and match expected.responseStatus.");
    }
    const checks = isRecord(evidence.manualChecks) ? evidence.manualChecks : {};
    if (checks.responseStatusAndShape !== true) {
      addIssue(issues, "LIVE_MANUAL_CHECK_MISSING", "A live error fixture requires manualChecks.responseStatusAndShape=true after checking DevTools and the sanitized payload.");
    }
    return issues;
  }

  if (!Number.isInteger(evidence.responseStatus) || evidence.responseStatus < 200 || evidence.responseStatus >= 300) {
    addIssue(issues, "LIVE_RESPONSE_STATUS_MISMATCH", "A successful live share fixture requires a successful 2xx sourceEvidence.responseStatus.");
  }
  const checks = isRecord(evidence.manualChecks) ? evidence.manualChecks : {};
  for (const key of ["messageCountAndOrder", "previewReviewed", "pdfReviewed"]) {
    if (checks[key] !== true) {
      addIssue(issues, "LIVE_MANUAL_CHECK_MISSING", "A live fixture requires manualChecks." + key + " to be true after human review.");
    }
  }
  return issues;
}

function validateErrorFixture({ html, manifest, fixtureDigest, detectedProtocol, issues }) {
  const expected = manifest.expected;
  if (typeof expected.errorCode !== "string" || !expected.errorCode.trim()
    || !Number.isInteger(expected.responseStatus) || expected.responseStatus < 100 || expected.responseStatus > 599) {
    addIssue(issues, "INVALID_ERROR_EXPECTATIONS", "An error fixture requires expected.errorCode and an observed HTTP expected.responseStatus.");
  }

  const mobile = readMobilePayload(html);
  if (manifest.sourceProtocol === "web-mobile-data-v2-error") {
    const failedStatus = mobile?.failedEntity?.status;
    if (!Number.isInteger(failedStatus)) {
      addIssue(issues, "MOBILE_ERROR_STATUS_MISSING", "The mobile not_found fixture must preserve failedEntity.status.");
    }
    if (Number.isInteger(expected.failedEntityStatus) && failedStatus !== expected.failedEntityStatus) {
      addIssue(issues, "FAILED_ENTITY_STATUS_MISMATCH", "The preserved failedEntity.status differs from the manifest.");
    }
  }

  let actualErrorCode = null;
  try {
    extractSharedConversation(html, REDACTED_SHARE_URL);
    addIssue(issues, "EXPECTED_ERROR_NOT_REPRODUCED", "The fixture imported successfully, but its manifest expects an import failure.");
  } catch (error) {
    actualErrorCode = typeof error?.code === "string" ? error.code : "EXTRACTION_FAILED";
    if (actualErrorCode !== expected.errorCode) {
      addIssue(issues, "ERROR_CODE_MISMATCH", "The actual importer error code differs from expected.errorCode.");
    }
  }

  const evidenceIssues = liveEvidenceIssues(manifest, fixtureDigest);
  issues.push(...evidenceIssues);
  const liveAcceptancePassed = manifest.classification === "sanitized-live-error"
    && evidenceIssues.length === 0
    && issues.length === 0;

  return {
    ok: issues.length === 0,
    classification: manifest.classification,
    detectedProtocol,
    fixtureSha256: fixtureDigest,
    actual: {
      outcome: "expected-error",
      errorCode: actualErrorCode,
      responseStatus: expected.responseStatus,
      failedEntityStatus: mobile?.failedEntity?.status ?? null
    },
    printHandoff: { passed: false, notApplicable: true },
    liveAcceptancePassed,
    issues
  };
}

export function validateShareFixture({ html, fixtureBytes = Buffer.from(html, "utf8"), manifest }) {
  const issues = [];
  const fixtureDigest = sha256(fixtureBytes);
  const detectedProtocol = detectShareProtocol(html);

  if (!isRecord(manifest) || manifest.schemaVersion !== 1) {
    addIssue(issues, "INVALID_MANIFEST", "Expected a fixture manifest with schemaVersion 1.");
  } else {
    if (!CLASSIFICATIONS.has(manifest.classification)) {
      addIssue(issues, "INVALID_CLASSIFICATION", "classification must be synthetic, sanitized-live-share, or sanitized-live-error.");
    }
    if (!PROTOCOLS.has(manifest.sourceProtocol)) {
      addIssue(issues, "INVALID_SOURCE_PROTOCOL", "sourceProtocol must identify a supported capture format.");
    } else if (manifest.sourceProtocol !== detectedProtocol) {
      addIssue(issues, "SOURCE_PROTOCOL_MISMATCH", "The manifest protocol does not match the detected HTML format.");
    }
    if (manifest.fixtureSha256 && manifest.fixtureSha256 !== fixtureDigest) {
      addIssue(issues, "FIXTURE_DIGEST_MISMATCH", "fixtureSha256 does not match the supplied HTML bytes.");
    }
    if (fixtureBytes.byteLength > MAX_FIXTURE_BYTES) {
      addIssue(issues, "FIXTURE_TOO_LARGE", "The fixture exceeds the local 8 MB import limit.");
    }
  }

  const expected = isRecord(manifest?.expected) ? manifest.expected : null;
  const errorExpectation = Boolean(expected && typeof expected.errorCode === "string");
  if (errorExpectation) {
    if (!Number.isInteger(expected.responseStatus) || expected.responseStatus < 100 || expected.responseStatus > 599) {
      addIssue(issues, "INVALID_ERROR_EXPECTATIONS", "Error expectations require a numeric responseStatus between 100 and 599.");
    }
  } else if (!expected || !Number.isSafeInteger(expected.messageCount) || expected.messageCount < 1
    || !Array.isArray(expected.messages) || expected.messages.length !== expected.messageCount) {
    addIssue(issues, "INVALID_EXPECTATIONS", "expected must contain a positive messageCount and an ordered messages array of the same length.");
  }

  const structuralFailure = issues.some((issue) =>
    ["INVALID_MANIFEST", "INVALID_CLASSIFICATION", "INVALID_SOURCE_PROTOCOL", "INVALID_EXPECTATIONS", "INVALID_ERROR_EXPECTATIONS"].includes(issue.code)
  );
  if (structuralFailure) {
    return {
      ok: false,
      classification: manifest?.classification ?? null,
      detectedProtocol,
      fixtureSha256: fixtureDigest,
      actual: null,
      printHandoff: { passed: false },
      liveAcceptancePassed: false,
      issues
    };
  }

  if (errorExpectation) {
    return validateErrorFixture({ html, manifest, fixtureDigest, detectedProtocol, issues });
  }

  let imported;
  try {
    imported = extractSharedConversation(html, REDACTED_SHARE_URL);
  } catch (error) {
    addIssue(issues, error?.code || "EXTRACTION_FAILED", error instanceof Error ? error.message : "The fixture could not be imported.");
    return {
      ok: false,
      classification: manifest.classification,
      detectedProtocol,
      fixtureSha256: fixtureDigest,
      actual: null,
      printHandoff: { passed: false },
      liveAcceptancePassed: false,
      issues
    };
  }

  const conversation = imported.conversation;
  const messages = conversation.messages;
  if (conversation.messageCount !== messages.length) {
    addIssue(issues, "NORMALIZED_COUNT_MISMATCH", "The normalized messageCount does not match the normalized message array.");
  }
  if (conversation.stats.totalMessages !== messages.length) {
    addIssue(issues, "STATS_COUNT_MISMATCH", "The normalized statistics count does not match the normalized message array.");
  }
  if (expected.messageCount !== messages.length) {
    addIssue(issues, "SOURCE_COUNT_MISMATCH", "The imported count differs from the manually checked source manifest.");
  }
  if (typeof expected.title === "string" && conversation.title !== expected.title) {
    addIssue(issues, "TITLE_MISMATCH", "The imported title differs from the expected title.");
  }

  const actualDigests = [];
  const seenIds = new Set();
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index];
    const expectedMessage = expected.messages[index];
    const blockTypes = message.blocks.map((block) => block.type);
    actualDigests.push({
      role: message.role,
      plainTextSha256: textDigest(message.plainText),
      blockTypes
    });

    if (seenIds.has(message.id)) {
      addIssue(issues, "DUPLICATE_MESSAGE_ID", "Two normalized messages share the same identity.");
    }
    seenIds.add(message.id);

    if (!isRecord(expectedMessage) || !["user", "assistant"].includes(expectedMessage.role)) {
      addIssue(issues, "INVALID_EXPECTED_MESSAGE", "Expected message " + (index + 1) + " must declare a user or assistant role.");
      continue;
    }
    if (message.order !== index) {
      addIssue(issues, "ORDER_FIELD_MISMATCH", "Normalized message order is not contiguous at position " + (index + 1) + ".");
    }
    if (message.role !== expectedMessage.role) {
      addIssue(issues, "ROLE_ORDER_MISMATCH", "The role at message position " + (index + 1) + " differs from the source manifest.");
    }
    if (typeof expectedMessage.id === "string" && message.id !== expectedMessage.id) {
      addIssue(issues, "MESSAGE_ID_MISMATCH", "The message identity at position " + (index + 1) + " differs from the source manifest.");
    }
    if (Array.isArray(expectedMessage.textIncludes)) {
      const searchable = message.plainText + "\n" + JSON.stringify(message.blocks);
      for (const marker of expectedMessage.textIncludes) {
        if (typeof marker !== "string" || !marker || !searchable.includes(marker)) {
          addIssue(issues, "MESSAGE_CONTENT_MISMATCH", "A content marker is missing at message position " + (index + 1) + ".");
        }
      }
    }
    if (typeof expectedMessage.plainTextSha256 === "string" && textDigest(message.plainText) !== expectedMessage.plainTextSha256) {
      addIssue(issues, "MESSAGE_TEXT_DIGEST_MISMATCH", "The plain-text digest differs at message position " + (index + 1) + ".");
    }
    if (Array.isArray(expectedMessage.requiredBlockTypes)) {
      for (const requiredType of expectedMessage.requiredBlockTypes) {
        if (!blockTypes.includes(requiredType)) {
          addIssue(issues, "RICH_BLOCK_MISSING", "A required rich-content block is missing at message position " + (index + 1) + ".");
        }
      }
    }
  }

  let printHandoff = { passed: false };
  try {
    const payload = preparePrintPayload(conversation, {});
    const printMessages = payload.conversation.messages;
    const same = printMessages.length === messages.length && printMessages.every((message, index) => {
      const source = messages[index];
      return message.id === source.id
        && message.role === source.role
        && message.order === source.order
        && message.plainText === source.plainText
        && JSON.stringify(message.blocks) === JSON.stringify(source.blocks);
    });
    printHandoff = {
      passed: same,
      messageCount: printMessages.length,
      preservesMessageOrder: same
    };
    if (!same) {
      addIssue(issues, "PRINT_HANDOFF_MISMATCH", "The transcript changed before it reached the print payload.");
    }
  } catch (error) {
    addIssue(issues, "PRINT_HANDOFF_FAILED", error instanceof Error ? error.message : "The transcript could not enter the print pipeline.");
  }

  const evidenceIssues = liveEvidenceIssues(manifest, fixtureDigest);
  issues.push(...evidenceIssues);
  const liveAcceptancePassed = manifest.classification === "sanitized-live-share"
    && evidenceIssues.length === 0
    && issues.length === 0;

  return {
    ok: issues.length === 0,
    classification: manifest.classification,
    detectedProtocol,
    fixtureSha256: fixtureDigest,
    actual: {
      title: conversation.title,
      messageCount: messages.length,
      roles: messages.map((message) => message.role),
      uniqueMessageIds: seenIds.size,
      messageDigests: actualDigests,
      warningsCount: imported.warnings.length,
      completeness: conversation.completeness.state
    },
    printHandoff,
    liveAcceptancePassed,
    issues
  };
}

async function main() {
  const args = process.argv.slice(2);
  const requireLive = args.includes("--require-live");
  const paths = args.filter((arg) => !arg.startsWith("--"));
  if (paths.length !== 2) {
    process.stderr.write("Usage: node --import tsx scripts/validate-share-fixture.mjs <fixture.html> <manifest.json> [--require-live]\n");
    process.exitCode = 2;
    return;
  }

  let fixtureBytes;
  let manifest;
  try {
    [fixtureBytes, manifest] = await Promise.all([
      readFile(resolve(paths[0])),
      readFile(resolve(paths[1]), "utf8").then((value) => JSON.parse(value))
    ]);
  } catch (error) {
    process.stderr.write("Could not read fixture or manifest: " + (error instanceof Error ? error.message : "unknown error") + "\n");
    process.exitCode = 2;
    return;
  }

  const report = validateShareFixture({
    html: fixtureBytes.toString("utf8"),
    fixtureBytes,
    manifest
  });
  if (requireLive && !report.liveAcceptancePassed) {
    report.ok = false;
    report.issues.push({
      code: "LIVE_FIXTURE_REQUIRED",
      message: "A synthetic fixture is a regression test, not live-source acceptance. Supply a sanitized current capture and complete the required human source/preview/PDF or error-response checks."
    });
  }

  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  process.exitCode = report.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
