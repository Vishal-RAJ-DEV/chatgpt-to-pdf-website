#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";
import { extractSharedConversation } from "../../src/lib/extractors/shared-page-import.ts";

const MAX_CAPTURE_BYTES = 8_000_000;
const REDACTED_SHARE_URL = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000003";
const SAFE_PROPERTY_KEYS = new Set(["conversationSourceProtocol","kind","conversation","title","id","messages","author","role","recipient","content","content_type","parts","metadata","is_visually_hidden_from_conversation","channel","message_type","status","failedEntity","failed_entity","parent","mapping","current_node","linear_conversation","message","create_time","update_time","timestamp","weight","recipient_metadata","model_slug","format","type","language","name","mime_type","url","uri","asset","asset_pointer","file_id","image","video","audio","file","filename","width","height","alt","caption","text","markdown","code","source","size","duration","encoding","speaker","object","modality","finish_reason"]);
const ID_KEYS = new Set([
  "id", "message_id", "conversation_id", "share_id", "user_id", "account_id",
  "parent", "current_node", "root", "node_id", "turn_id", "asset_id"
]);
const SAFE_CHANNELS = new Set([
  "analysis", "final", "commentary", "summary", "justify", "confidence",
  "complete", "notification", "delegate_summary", "juicepred", "safety"
]);
const SAFE_ROLES = new Set(["user", "assistant", "system", "developer", "tool"]);
const SAFE_CONTENT_TYPES = new Set([
  "text", "code", "image", "video", "audio", "file", "multimodal_text",
  "thoughts", "execution_output"
]);
const TICK = String.fromCharCode(96);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function findMobileScript(html) {
  const document = parse(html);
  const stack = [document];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (node.tagName === "script" && node.attrs?.some(attr => attr.name === "id" && attr.value === "__WEB_MOBILE_DATA__")) {
      return (node.childNodes ?? []).map(child => typeof child.value === "string" ? child.value : "").join("");
    }
    if (Array.isArray(node.childNodes)) {
      for (let index = node.childNodes.length - 1; index >= 0; index--) stack.push(node.childNodes[index]);
    }
    if (node.content) stack.push(node.content);
  }
  throw new Error("No script#__WEB_MOBILE_DATA__ was found. This sanitizer intentionally refuses unknown formats rather than guessing how to redact them.");
}

function nextMarker(state, prefix = "SANITIZED_TEXT") {
  state.marker += 1;
  return prefix + "_" + String(state.marker).padStart(4, "0");
}

function redactId(value, state) {
  if (!state.ids.has(value)) {
    state.ids.set(value, "message-" + String(state.ids.size + 1).padStart(4, "0"));
  }
  return state.ids.get(value);
}

function sanitizeMarkdown(source, state) {
  const lines = String(source).split(/\r?\n/);
  const output = [];
  let fence = null;
  let codeMarkerWritten = false;

  for (const line of lines) {
    if (fence) {
      const trimmed = line.trim();
      const marker = fence.char === TICK ? TICK : "~";
      const closingPattern = new RegExp("^" + marker + "{" + fence.length + ",}$");
      if (closingPattern.test(trimmed)) {
        output.push(trimmed);
        fence = null;
        codeMarkerWritten = false;
      } else if (!codeMarkerWritten) {
        output.push(fence.indent + (["js", "jsx", "ts", "tsx"].includes(fence.language)
          ? "const sanitizedFixtureValue = true;"
          : fence.language === "python" ? "sanitized_fixture_value = True" : "SANITIZED_CODE_BLOCK"));
        codeMarkerWritten = true;
      }
      continue;
    }

    const indent = (line.match(/^\s*/) ?? [""])[0];
    const remainder = line.slice(indent.length);
    const marker = remainder[0];
    if ((marker === TICK || marker === "~") && new RegExp("^" + (marker === TICK ? TICK : "~") + "{3,}").test(remainder)) {
      const token = remainder.match(new RegExp("^" + (marker === TICK ? TICK : "~") + "{3,}"))[0];
      const languageCandidate = remainder.slice(token.length).trim().split(/\s+/)[0] || "";
      const language = /^[a-z0-9#+.-]{0,20}$/i.test(languageCandidate) ? languageCandidate.toLowerCase() : "";
      output.push(indent + token + language);
      fence = { indent, char: marker, length: token.length, language };
      continue;
    }

    if (line.includes("|")) {
      const cells = line.split("|");
      const cellValues = cells.map(cell => cell.trim());
      const isSeparator = cellValues.filter(Boolean).length > 0
        && cellValues.filter(Boolean).every(cell => /^:?-{2,}:?$/.test(cell));
      if (isSeparator) {
        output.push(line);
      } else {
        output.push(cells.map((cell, index) => {
          if ((index === 0 || index === cells.length - 1) && cell.trim() === "") return cell;
          return cell.length === 0 ? cell : " " + nextMarker(state, "CELL") + " ";
        }).join("|"));
      }
      continue;
    }

    if (!line.trim()) {
      output.push("");
      continue;
    }

    let safe = line;
    safe = safe.replace(/!\[[^\]]*\]\([^)]*\)/g, "![SANITIZED_IMAGE](https://example.invalid/image)");
    safe = safe.replace(/\[([^\]]*)\]\([^)]*\)/g, "[SANITIZED_LINK](https://example.invalid/link)");
    safe = safe.replace(/<https?:\/\/[^>]+>/gi, "<https://example.invalid/link>");
    safe = safe.replace(new RegExp(TICK + "[^" + TICK + "]*" + TICK, "g"), TICK + "SANITIZED_INLINE_CODE" + TICK);
    safe = safe.replace(/\$\$[^$]*\$\$/g, "$$x^2 + y^2 = z^2$$");
    safe = safe.replace(/\$[^$\n]+\$/g, "$x^2$");

    const heading = /^(\s{0,3}#{1,6}\s+)/.exec(safe);
    if (heading) {
      output.push(heading[1] + nextMarker(state, "SANITIZED_HEADING"));
      continue;
    }
    const list = /^(\s*(?:[-+*]|\d+[.)])\s+)/.exec(safe);
    if (list) {
      output.push(list[1] + nextMarker(state, "SANITIZED_LIST_ITEM"));
      continue;
    }
    const quote = /^(\s*>+\s?)/.exec(safe);
    if (quote) {
      output.push(quote[1] + nextMarker(state, "SANITIZED_QUOTE"));
      continue;
    }
    output.push(nextMarker(state));
  }

  if (fence) output.push(fence.indent + fence.char.repeat(fence.length));
  return output.join("\n");
}

function sanitizeValue(value, key, state) {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (/timestamp|created_at|updated_at|modified_at|expires|date/i.test(key)) return 0;
    return value;
  }
  if (typeof value === "string") {
    if (key === "conversationSourceProtocol") return value === "2" ? "2" : value;
    if (key === "kind") return value === "conversation" || value === "not_found" || SAFE_CONTENT_TYPES.has(value) ? value : "redacted-kind";
    if (key === "role") return SAFE_ROLES.has(value) ? value : "tool";
    if (key === "content_type") return SAFE_CONTENT_TYPES.has(value) ? value : "text";
    if (key === "channel") return /^[a-z0-9_-]{1,48}$/i.test(value) ? value.toLowerCase() : "other";
    if (key === "recipient") return value === "all" ? "all" : "redacted-recipient";
    if (key === "language") return /^[a-z0-9#+.-]{1,20}$/i.test(value) ? value.toLowerCase() : "text";
    if (key === "mime_type") return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(value) ? value.toLowerCase() : "application/octet-stream";
    if (key === "format" || key === "type" || key === "message_type" || key === "finish_reason"
      || key === "speaker" || key === "object" || key === "modality" || key === "encoding") {
      return /^[a-z0-9_+./-]{1,48}$/i.test(value) ? value.toLowerCase() : "redacted";
    }
    if (ID_KEYS.has(key) || /(?:^|_)id$/i.test(key)) return redactId(value, state);
    if (/url|uri|asset|pointer|token|cookie|authorization|request|email|phone/i.test(key)
      || /^(?:https?:|data:|blob:|ftp:)/i.test(value)) {
      return "https://example.invalid/redacted-resource";
    }
    if (key === "title") return "Sanitized conversation";
    if (key === "parts" || key === "text" || key === "content" || key === "markdown" || key === "code") {
      return sanitizeMarkdown(value, state);
    }
    return nextMarker(state);
  }

  if (Array.isArray(value)) {
    if (key === "parts") {
      return value.map(item => typeof item === "string" ? sanitizeMarkdown(item, state) : sanitizeValue(item, "part", state));
    }
    return value.map(item => sanitizeValue(item, key, state));
  }

  if (isRecord(value)) {
    const result = Object.create(null);
    for (const [childKey, childValue] of Object.entries(value)) {
      if (key === "mapping") {
        const safeKey = redactId(childKey, state);
        result[safeKey] = sanitizeValue(childValue, "mapping-entry", state);
      } else {
        const safeKey = SAFE_PROPERTY_KEYS.has(childKey) ? childKey : "redacted_field_" + String(++state.field).padStart(4, "0");
        result[safeKey] = sanitizeValue(childValue, childKey, state);
      }
    }
    return result;
  }

  return nextMarker(state);
}

function makeHtml(payload) {
  const json = JSON.stringify(payload, null, 2).replace(/<\/script/gi, "<\\/script");
  return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
    + "<title>Sanitized ChatGPT share fixture</title></head><body>"
    + "<script id=\"__WEB_MOBILE_DATA__\" type=\"application/json\">"
    + json + "</script></body></html>\n";
}

function errorCodeForStatus(status) {
  if (status >= 500) return "UPSTREAM_UNAVAILABLE";
  if (status === 404 || status === 410) return "SHARE_NOT_FOUND";
  return "SHARE_UNAVAILABLE";
}

function makeSourceEvidence({ capturedAt, httpStatus, captureMethod }) {
  return {
    ...(capturedAt ? { capturedAt } : {}),
    captureMethod,
    responseStatus: httpStatus,
  };
}

function makeSuccessManifest({ html, imported, sourceEvidence }) {
  const messages = imported.conversation.messages;
  return {
    schemaVersion: 1,
    classification: "sanitized-live-share",
    sourceProtocol: "web-mobile-data-v2",
    fixtureSha256: sha256(Buffer.from(html, "utf8")),
    sourceEvidence: {
      ...sourceEvidence,
      manualChecks: {
        messageCountAndOrder: false,
        previewReviewed: false,
        pdfReviewed: false,
      },
    },
    expected: {
      title: imported.conversation.title,
      messageCount: messages.length,
      messages: messages.map(message => ({
        id: message.id,
        role: message.role,
        plainTextSha256: sha256(Buffer.from(message.plainText, "utf8")),
        requiredBlockTypes: [...new Set(message.blocks.map(block => block.type))],
      })),
    },
  };
}

function makeErrorManifest({ html, sourceEvidence, errorCode, responseStatus, failedEntityStatus }) {
  return {
    schemaVersion: 1,
    classification: "sanitized-live-error",
    sourceProtocol: failedEntityStatus === null ? "web-mobile-data-v2" : "web-mobile-data-v2-error",
    fixtureSha256: sha256(Buffer.from(html, "utf8")),
    sourceEvidence: {
      ...sourceEvidence,
      manualChecks: { responseStatusAndShape: false },
    },
    expected: {
      errorCode,
      responseStatus,
      ...(failedEntityStatus === null ? {} : { failedEntityStatus }),
    },
  };
}

/**
 * Sanitizes only the observed protocol-2 mobile-data script. Unknown formats
 * are rejected so that this tool never pretends a blind replacement is safe.
 */
export function sanitizeShareFixture({ html, capturedAt, httpStatus, captureMethod = "User-initiated browser capture or DevTools response save from a public ChatGPT share page" }) {
  if (typeof html !== "string" || Buffer.byteLength(html, "utf8") > MAX_CAPTURE_BYTES) {
    throw new Error("The source HTML is missing or exceeds the 8 MB local fixture limit.");
  }
  if (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599) {
    throw new Error("Provide the observed HTTP response status with --http-status.");
  }
  if (capturedAt && !Number.isFinite(Date.parse(capturedAt))) {
    throw new Error("capturedAt must be a valid ISO-compatible timestamp.");
  }

  const sourceJson = findMobileScript(html);
  let sourcePayload;
  try {
    sourcePayload = JSON.parse(sourceJson);
  } catch {
    throw new Error("The mobile-data script contains malformed JSON; preserve it privately and report the parser error.");
  }

  if (!isRecord(sourcePayload) || (sourcePayload.conversationSourceProtocol !== "2" && sourcePayload.conversationSourceProtocol !== 2)) {
    throw new Error("The source does not use the observed conversationSourceProtocol 2 envelope.");
  }

  const sourceEvidence = makeSourceEvidence({ capturedAt, httpStatus, captureMethod });
  let sanitizedPayload;
  let failedEntityStatus = null;

  if (sourcePayload.kind === "not_found") {
    const failed = isRecord(sourcePayload.failedEntity) ? sourcePayload.failedEntity : {};
    failedEntityStatus = Number.isInteger(failed.status) ? failed.status : null;
    if (failedEntityStatus === null) throw new Error("The not_found payload has no numeric failedEntity.status; refusing to infer it.");
    if (failedEntityStatus !== httpStatus) {
      throw new Error("The DevTools HTTP status does not match failedEntity.status. Resolve the discrepancy before accepting the fixture.");
    }
    sanitizedPayload = {
      conversationSourceProtocol: "2",
      kind: "not_found",
      failedEntity: { kind: "conversation", status: failedEntityStatus },
    };
    const sanitizedHtml = makeHtml(sanitizedPayload);
    const manifest = makeErrorManifest({
      html: sanitizedHtml,
      sourceEvidence,
      errorCode: errorCodeForStatus(httpStatus),
      responseStatus: httpStatus,
      failedEntityStatus,
    });
    return {
      html: sanitizedHtml,
      manifest,
      summary: {
        classification: manifest.classification,
        sourceProtocol: manifest.sourceProtocol,
        responseStatus: httpStatus,
        errorCode: manifest.expected.errorCode,
        fixtureSha256: manifest.fixtureSha256,
      },
    };
  }

  if (sourcePayload.kind !== "conversation") {
    throw new Error("The mobile-data payload kind is not conversation or not_found; refusing to guess its meaning.");
  }
  if (httpStatus < 200 || httpStatus >= 300) {
    throw new Error("A conversation payload must be paired with a successful 2xx document response.");
  }

  const state = { marker: 0, field: 0, ids: new Map() };
  sanitizedPayload = sanitizeValue(sourcePayload, "", state);
  sanitizedPayload.conversationSourceProtocol = "2";
  sanitizedPayload.kind = "conversation";
  if (isRecord(sanitizedPayload.conversation)) sanitizedPayload.conversation.title = "Sanitized conversation";

  const sanitizedHtml = makeHtml(sanitizedPayload);
  try {
    const imported = extractSharedConversation(sanitizedHtml, REDACTED_SHARE_URL);
    const manifest = makeSuccessManifest({ html: sanitizedHtml, imported, sourceEvidence });
    return {
      html: sanitizedHtml,
      manifest,
      summary: {
        classification: manifest.classification,
        sourceProtocol: manifest.sourceProtocol,
        responseStatus: httpStatus,
        messageCount: manifest.expected.messageCount,
        roles: manifest.expected.messages.map(message => message.role),
        fixtureSha256: manifest.fixtureSha256,
      },
    };
  } catch (error) {
    const code = typeof error?.code === "string" ? error.code : "EXTRACTION_FAILED";
    const manifest = makeErrorManifest({
      html: sanitizedHtml,
      sourceEvidence,
      errorCode: code,
      responseStatus: httpStatus,
      failedEntityStatus: null,
    });
    return {
      html: sanitizedHtml,
      manifest,
      summary: {
        classification: manifest.classification,
        sourceProtocol: manifest.sourceProtocol,
        responseStatus: httpStatus,
        errorCode: code,
        fixtureSha256: manifest.fixtureSha256,
      },
    };
  }
}

function parseArgs(args) {
  const positional = [];
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error("Missing value for " + arg);
      options[key] = value;
      index++;
    } else positional.push(arg);
  }
  if (positional.length !== 3) {
    throw new Error("Usage: npm run sanitize:share-fixture -- <source.html> <sanitized.html> <manifest.json> --http-status 200 --captured-at 2026-12-14T10:00:00Z");
  }
  return { positional, options };
}

async function main() {
  try {
    const { positional, options } = parseArgs(process.argv.slice(2));
    const httpStatus = Number(options["http-status"]);
    const captureMethod = options["capture-method"] || undefined;
    const source = await readFile(resolve(positional[0]));
    const result = sanitizeShareFixture({
      html: source.toString("utf8"),
      httpStatus,
      capturedAt: options["captured-at"],
      captureMethod,
    });
    await Promise.all([
      writeFile(resolve(positional[1]), result.html, { mode: 0o600 }),
      writeFile(resolve(positional[2]), JSON.stringify(result.manifest, null, 2) + "\n", { mode: 0o600 }),
    ]);
    process.stdout.write(JSON.stringify({
      inputBytes: source.byteLength,
      outputBytes: Buffer.byteLength(result.html, "utf8"),
      ...result.summary,
      outputHtml: positional[1],
      outputManifest: positional[2],
      manualChecksInitiallyFalse: true,
    }, null, 2) + "\n");
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : "Fixture sanitization failed.") + "\n");
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
