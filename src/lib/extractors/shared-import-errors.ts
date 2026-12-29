export type SharedImportFailureKind =
  | "disabled"
  | "upstream"
  | "not-found"
  | "blocked"
  | "unsupported"
  | "oversized"
  | "malformed"
  | "invalid-link"
  | "invalid-capture"
  | "network"
  | "unknown";

export interface SharedImportFailurePresentation {
  kind: SharedImportFailureKind;
  title: string;
  explanation: string;
  nextStep: string;
  canRetry: boolean;
}

const PRESENTATIONS: Record<string, SharedImportFailurePresentation> = {
  SERVER_RETRIEVAL_DISABLED: {
    kind: "disabled",
    title: "Server retrieval is disabled",
    explanation: "The shared-link format is valid, but this deployment did not request the transcript from ChatGPT.",
    nextStep: "Open the share in ChatGPT and use Capture ChatGPT, or import your ChatGPT data export. The website does not need your ChatGPT login or cookies.",
    canRetry: false,
  },
  INCOMPLETE_SHARE: {
    kind: "upstream",
    title: "An answer is missing from this share",
    explanation: "Import stopped so the PDF would not contain an error message in place of the answer.",
    nextStep: "Retry the import. If the full answer is visible on the shared page, use Capture ChatGPT. Otherwise import the original conversation from your ChatGPT data export.",
    canRetry: true,
  },
  UPSTREAM_UNAVAILABLE: {
    kind: "upstream",
    title: "ChatGPT could not provide this share",
    explanation: "The share endpoint returned an upstream server error before the transcript was delivered. This is an availability failure, not a PDF-rendering error.",
    nextStep: "Open the share directly in ChatGPT. When it is accessible, use Capture ChatGPT; otherwise try again later or import a ChatGPT data export.",
    canRetry: true,
  },
  UPSTREAM_TIMEOUT: {
    kind: "upstream",
    title: "ChatGPT did not respond in time",
    explanation: "The share request exceeded its time limit. No transcript was received by the website.",
    nextStep: "Retry once. If it keeps timing out, open the share directly and use browser capture or a ChatGPT data export.",
    canRetry: true,
  },
  SHARE_NOT_FOUND: {
    kind: "not-found",
    title: "This shared conversation was not found",
    explanation: "ChatGPT reported that the public share is unavailable. It may have been deleted, unshared, or restricted.",
    nextStep: "Check the link with its owner and ask them to create or publish a new share link.",
    canRetry: false,
  },
  SHARE_UNAVAILABLE: {
    kind: "blocked",
    title: "ChatGPT did not serve this share",
    explanation: "The share request was blocked or returned a non-success response that did not contain a transcript.",
    nextStep: "Open the link directly in ChatGPT. If it opens there, use Capture ChatGPT or a ChatGPT data export instead of server retrieval.",
    canRetry: true,
  },
  UNSUPPORTED_SHARE_FORMAT: {
    kind: "unsupported",
    title: "This share format is not supported yet",
    explanation: "ChatGPT returned a page, but its data structure is not one of the formats the importer can safely normalize.",
    nextStep: "Do not keep retrying the same response. Use Capture ChatGPT or import a ChatGPT data export. A sanitized copy of the page can help add compatibility later.",
    canRetry: false,
  },
  SHARE_TOO_LARGE: {
    kind: "oversized",
    title: "The captured page exceeds the safe size limit",
    explanation: "HTML snapshots are limited to 8 MB. The browser importer can read embedded conversation data up to 24 MB. Oversized imports stop without cutting off messages.",
    nextStep: "Use the browser capture bookmarklet or import a ChatGPT data export. Do not split or truncate the HTML manually.",
    canRetry: false,
  },
  SHARE_TOO_COMPLEX: {
    kind: "oversized",
    title: "The conversation data is too complex to parse safely",
    explanation: "A parser safety budget was reached while reading the conversation graph or message structure.",
    nextStep: "Use the ChatGPT data export or a browser capture. Do not increase parser limits without a representative fixture and regression test.",
    canRetry: false,
  },
  INVALID_SHARE_PAYLOAD: {
    kind: "malformed",
    title: "The returned conversation data is malformed",
    explanation: "The page contained data, but it could not be decoded into a valid conversation payload.",
    nextStep: "Capture the page again after it finishes loading, or use a ChatGPT data export. Repeated failures may indicate a changed share format.",
    canRetry: false,
  },
  INVALID_CONVERSATION_PAYLOAD: {
    kind: "malformed",
    title: "The transcript could not be normalized",
    explanation: "The source data was recognized, but its messages did not pass the website's conversation-model validation.",
    nextStep: "Use a ChatGPT data export or browser capture. Preserve a sanitized failing fixture before changing the normalizer.",
    canRetry: false,
  },
  SHARE_PREVIEW_ONLY: {
    kind: "unsupported",
    title: "Open the conversation to finish importing",
    explanation: "ChatGPT sometimes displays the messages only when you open the share in your browser.",
    nextStep: "Open the link below and use Capture ChatGPT or the extension, then return here to import.",
    canRetry: false,
  },
  NO_CONVERSATION: {
    kind: "malformed",
    title: "No readable conversation was found",
    explanation: "The supplied HTML did not contain a supported transcript or readable message elements.",
    nextStep: "Confirm that you saved the actual ChatGPT share page after it loaded, then capture it again or import a data export.",
    canRetry: false,
  },
  UNEXPECTED_RESPONSE: {
    kind: "unsupported",
    title: "ChatGPT returned an unexpected response",
    explanation: "The share request did not return an HTML conversation page.",
    nextStep: "Open the share in ChatGPT and use browser capture or a ChatGPT data export.",
    canRetry: false,
  },
  EMPTY_RESPONSE: {
    kind: "upstream",
    title: "ChatGPT returned an empty response",
    explanation: "The request completed, but the page body did not contain readable HTML.",
    nextStep: "Retry once. If the response remains empty, use browser capture or a ChatGPT data export.",
    canRetry: true,
  },
  IMPORT_FAILED: {
    kind: "network",
    title: "The share could not be imported",
    explanation: "The import request failed before a usable transcript was produced.",
    nextStep: "Retry once. If the problem persists, open the share directly and use browser capture or a ChatGPT data export.",
    canRetry: true,
  },
  NETWORK_ERROR: {
    kind: "network",
    title: "The website could not reach the import service",
    explanation: "The browser did not receive a usable response from the website.",
    nextStep: "Check your connection and retry. You can still use browser capture and local import without server-side share retrieval.",
    canRetry: true,
  },
  INVALID_API_RESPONSE: {
    kind: "network",
    title: "The import service returned an invalid response",
    explanation: "The browser received data that did not match the inspection API contract.",
    nextStep: "Retry once. If it persists, report the error code and do not treat the link as successfully imported.",
    canRetry: true,
  },
  INVALID_CONVERSATION_RESPONSE: {
    kind: "malformed",
    title: "The imported transcript failed validation",
    explanation: "The API returned a conversation, but it did not pass the website's runtime model validation.",
    nextStep: "Do not export this result. Use a ChatGPT data export or browser capture and report the validation failure.",
    canRetry: false,
  },
  INVALID_CAPTURE_FORMAT: {
    kind: "invalid-capture",
    title: "This file is not a captured HTML page",
    explanation: "The selected file does not begin with a supported HTML document.",
    nextStep: "Choose the HTML file downloaded by the Capture ChatGPT bookmarklet.",
    canRetry: false,
  },
  CAPTURE_SOURCE_MISMATCH: {
    kind: "invalid-capture",
    title: "This capture belongs to a different share link",
    explanation: "The source marker inside the captured file does not match the share link currently being reviewed.",
    nextStep: "Open the validated share link, run Capture ChatGPT again, and import that new HTML file.",
    canRetry: false,
  },
  SHARE_LINK_REQUIRED: {
    kind: "invalid-link",
    title: "Validate the share link before importing",
    explanation: "A captured HTML file can only be associated with the public share link that was validated above.",
    nextStep: "Paste and validate the matching chatgpt.com/share link, then import the capture again.",
    canRetry: false,
  },
  CLIPBOARD_UNAVAILABLE: {
    kind: "invalid-capture",
    title: "Clipboard access is unavailable",
    explanation: "This browser did not allow the website to read the captured HTML from the clipboard.",
    nextStep: "Use the downloaded HTML-file option instead of changing browser security settings.",
    canRetry: false,
  },
  INVALID_URL: {
    kind: "invalid-link",
    title: "Enter a valid shared conversation URL",
    explanation: "The supplied value is not a valid URL in the supported format.",
    nextStep: "Use the complete HTTPS link copied from ChatGPT's Share dialog.",
    canRetry: false,
  },
  INVALID_SHARE_ID: {
    kind: "invalid-link",
    title: "The share link ID is invalid",
    explanation: "The URL path does not contain a valid shared-conversation identifier.",
    nextStep: "Copy the complete public share URL again from ChatGPT.",
    canRetry: false,
  },
  UNSUPPORTED_HOST: {
    kind: "invalid-link",
    title: "Only ChatGPT share links are supported",
    explanation: "The URL host is not chatgpt.com.",
    nextStep: "Paste a public https://chatgpt.com/share/... link.",
    canRetry: false,
  },
  PRIVATE_CONVERSATION: {
    kind: "invalid-link",
    title: "Private conversation links cannot be imported",
    explanation: "A private /c/ conversation URL is not a public share and cannot be read by this website.",
    nextStep: "Create a public share link in ChatGPT or import your own ChatGPT data export.",
    canRetry: false,
  },
  UNSAFE_URL: {
    kind: "invalid-link",
    title: "This URL is not safe to import",
    explanation: "Only standard HTTPS ChatGPT share URLs without credentials or custom ports are accepted.",
    nextStep: "Copy the canonical public share link from ChatGPT.",
    canRetry: false,
  },
  MISSING_URL: {
    kind: "invalid-link",
    title: "A shared conversation URL is required",
    explanation: "No URL was supplied.",
    nextStep: "Paste a public ChatGPT share link.",
    canRetry: false,
  },
};

const UNKNOWN_FAILURE: SharedImportFailurePresentation = {
  kind: "unknown",
  title: "The conversation could not be imported",
  explanation: "The import stopped before a verified conversation was available.",
  nextStep: "Use Capture ChatGPT or import a ChatGPT data export. Keep the error code when reporting the problem.",
  canRetry: false,
};

export function describeSharedImportFailure(code: string | undefined): SharedImportFailurePresentation {
  if (!code) return UNKNOWN_FAILURE;
  return PRESENTATIONS[code] ?? UNKNOWN_FAILURE;
}

export function getSharedImportFailureCode(error: unknown, fallback = "UNKNOWN_IMPORT_ERROR"): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z][A-Z0-9_]{1,79}$/.test(code)) return code;
  }
  return fallback;
}

export class ShareImportUiError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "ShareImportUiError";
  }
}
