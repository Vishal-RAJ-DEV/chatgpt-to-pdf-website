import { CHATGPT_DOM_CAPTURE_SCRIPT } from "./shared-page-capture-script";

/**
 * User-initiated bookmarklet. The script runs on the currently open ChatGPT
 * share page, prefers the embedded transcript, and otherwise uses a bounded
 * scroll/overlap/verify collector before offering the captured HTML to copy.
 */
export const CHATGPT_CAPTURE_BOOKMARKLET = "javascript:" + CHATGPT_DOM_CAPTURE_SCRIPT;

/** Instructions for browsers that block clipboard access. */
export const CAPTURE_HELP =
  "Use Download HTML fallback on the ChatGPT page, then choose the captured .html file below.";
