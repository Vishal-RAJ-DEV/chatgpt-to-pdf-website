import assert from "node:assert/strict";
import test from "node:test";
import { CHATGPT_DOM_CAPTURE_SCRIPT } from "../src/lib/extractors/shared-page-capture-script.ts";

test("full-history bookmarklet is local-only and never reads credentials or calls remote APIs", () => {
  assert.match(CHATGPT_DOM_CAPTURE_SCRIPT, /navigator\.clipboard\.writeText/);
  assert.doesNotMatch(CHATGPT_DOM_CAPTURE_SCRIPT, /\bfetch\s*\(/);
  assert.doesNotMatch(CHATGPT_DOM_CAPTURE_SCRIPT, /XMLHttpRequest|sendBeacon|document\.cookie|localStorage|sessionStorage/);
});

test("DOM collector includes bounded overlapping traversal, settling, continuity and restoration", () => {
  for (const feature of [
    "FAST_RATIO",
    "RECOVERY_RATIO",
    "NO_PROGRESS_LIMIT",
    "MAX_DURATION_MS",
    "MAX_HTML_BYTES",
    "MutationObserver",
    "checkContinuity",
    "ordinalGaps",
    "restoreScroll",
    "REQUIRED_TOP_PASSES",
    "REQUIRED_TAIL_PASSES",
    "chatpdf-capture-diagnostics",
    "chatpdf-capture-cancel",
    "chatpdf-capture-copy",
  ]) {
    assert.ok(CHATGPT_DOM_CAPTURE_SCRIPT.includes(feature), "Missing collector feature: " + feature);
  }
});
