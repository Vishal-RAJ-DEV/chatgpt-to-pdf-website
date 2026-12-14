import assert from "node:assert/strict";
import test from "node:test";
import { describeSharedImportFailure, getSharedImportFailureCode, ShareImportUiError } from "../src/lib/extractors/shared-import-errors.ts";

test("upstream, missing, unsupported and malformed imports have different recovery guidance", () => {
  const upstream = describeSharedImportFailure("UPSTREAM_UNAVAILABLE");
  const missing = describeSharedImportFailure("SHARE_NOT_FOUND");
  const unsupported = describeSharedImportFailure("UNSUPPORTED_SHARE_FORMAT");
  const malformed = describeSharedImportFailure("INVALID_SHARE_PAYLOAD");

  assert.equal(upstream.kind, "upstream");
  assert.equal(upstream.canRetry, true);
  assert.notEqual(upstream.title, missing.title);
  assert.equal(missing.kind, "not-found");
  assert.equal(missing.canRetry, false);
  assert.equal(unsupported.kind, "unsupported");
  assert.equal(unsupported.canRetry, false);
  assert.equal(malformed.kind, "malformed");
  assert.notEqual(malformed.nextStep, unsupported.nextStep);
});

test("oversized and disabled retrieval results do not offer a pointless retry", () => {
  assert.equal(describeSharedImportFailure("SHARE_TOO_LARGE").canRetry, false);
  assert.equal(describeSharedImportFailure("SERVER_RETRIEVAL_DISABLED").kind, "disabled");
  assert.equal(describeSharedImportFailure("SERVER_RETRIEVAL_DISABLED").canRetry, false);
});

test("known retryable transport errors allow a deliberate user retry", () => {
  for (const code of ["UPSTREAM_TIMEOUT", "UPSTREAM_UNAVAILABLE", "SHARE_UNAVAILABLE", "EMPTY_RESPONSE", "IMPORT_FAILED", "NETWORK_ERROR"]) {
    assert.equal(describeSharedImportFailure(code).canRetry, true, code);
  }
});

test("unknown error codes fail closed with safe generic guidance", () => {
  const result = describeSharedImportFailure("UNEXPECTED_PRIVATE_SERVER_DETAIL");
  assert.equal(result.kind, "unknown");
  assert.equal(result.canRetry, false);
  assert.doesNotMatch(JSON.stringify(result), /UNEXPECTED_PRIVATE_SERVER_DETAIL/);
});

test("structured errors expose a stable code without trusting arbitrary error values", () => {
  const error = new ShareImportUiError("CAPTURE_SOURCE_MISMATCH", "Source marker mismatch.");
  assert.equal(getSharedImportFailureCode(error), "CAPTURE_SOURCE_MISMATCH");
  assert.equal(getSharedImportFailureCode(new Error("Oops")), "UNKNOWN_IMPORT_ERROR");
  assert.equal(getSharedImportFailureCode({ code: "bad code" }), "UNKNOWN_IMPORT_ERROR");
});
