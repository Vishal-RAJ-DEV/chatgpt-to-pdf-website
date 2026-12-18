import type { ConversationData } from "@/lib/conversation/conversation";
import { buildConversationStats } from "@/lib/conversation/stats";
import { parseConversationData } from "@/lib/conversation/validation";
import { importExportedConversation } from "@/lib/import/export-conversation";
import { extractChatGPTConversationFromHtml } from "./chatgpt-html-extractor";
import { attr, children, descendants, parseHtmlTree, tag, textOf } from "./html-tree";

const MAX_HTML_BYTES = 8_000_000;
const MAX_GRAPH_VALUES = 100_000;
const MAX_GRAPH_READS = 500_000;
const MAX_GRAPH_DEPTH = 200;
const MAX_SEARCH_NODES = 100_000;
const MAX_SEARCH_DEPTH = 60;
const MAX_MESSAGES = 10_000;
const MAX_STREAM_CHUNKS = 10_000;
const MAX_DEFERRED_PROMISES = 10_000;

type JsonObject = Record<string, unknown>;
type ImportedConversation = { conversation: ConversationData; warnings: string[] };

export class SharedImportError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 422,
  ) {
    super(message);
    this.name = "SharedImportError";
  }
}

function asObject(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function isConversationShape(value: JsonObject): boolean {
  const mapping = value.mapping;
  const linear = value.linear_conversation;
  return Boolean(
    (mapping && typeof mapping === "object" && !Array.isArray(mapping))
    || (Array.isArray(linear) && linear.length > 0),
  );
}

/**
 * Read one double-quoted JavaScript string literal without evaluating JavaScript.
 * JSON.parse handles the escape sequences used by the serialized stream.
 */
function readJavaScriptString(source: string, start: number): { value: string; end: number } | null {
  if (source[start] !== '"') return null;
  let index = start + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === '"') {
      const end = index + 1;
      try {
        const value: unknown = JSON.parse(source.slice(start, end));
        return typeof value === "string" ? { value, end } : null;
      } catch {
        return null;
      }
    }
    index++;
  }
  return null;
}

/**
 * React Router can split one Turbo Stream payload across several enqueue calls.
 * Decode each string literal and concatenate in document order before parsing.
 */
function extractTurboStreamPayload(scriptSources: string[]): string {
  const chunks: string[] = [];
  for (const source of scriptSources) {
    const calls = /streamController\.enqueue\s*\(/g;
    while (calls.exec(source) !== null) {
      if (chunks.length >= MAX_STREAM_CHUNKS) {
        throw new SharedImportError("UNSUPPORTED_SHARE_FORMAT", "The shared page contains too many stream chunks.");
      }
      let start = calls.lastIndex;
      while (start < source.length && /\s/.test(source[start])) start++;
      const parsed = readJavaScriptString(source, start);
      if (!parsed) continue;
      chunks.push(parsed.value);
      calls.lastIndex = parsed.end;
    }
  }
  return chunks.join("");
}

/**
 * Decode the positional-flatten object graph used by React Router's Turbo Stream.
 * Scripts are treated as data only: no JavaScript is evaluated.
 */
function decodeGraph(values: unknown[], promises: Map<number, unknown> = new Map()): unknown {
  if (values.length > MAX_GRAPH_VALUES) {
    throw new SharedImportError("SHARE_TOO_COMPLEX", "The shared conversation contains too many graph entries.");
  }

  const cache = new Map<number, unknown>();
  const active = new Set<number>();
  let budget = MAX_GRAPH_READS;

  function resolveEdge(edge: unknown, depth: number): unknown {
    if (typeof edge !== "number" || !Number.isInteger(edge)) return edge;
    if (edge < 0) return edge === -5 ? null : undefined;
    if (promises.has(edge)) return promises.get(edge);
    return readIndex(edge, depth + 1);
  }

  function readIndex(index: number, depth: number): unknown {
    if (--budget < 0 || depth > MAX_GRAPH_DEPTH) {
      throw new SharedImportError("SHARE_TOO_COMPLEX", "The shared conversation graph is too complex.");
    }
    if (index < 0 || index >= values.length) {
      throw new SharedImportError("INVALID_SHARE_PAYLOAD", "The shared page contains an invalid data reference.");
    }
    if (promises.has(index)) return promises.get(index);
    if (cache.has(index)) return cache.get(index);
    if (active.has(index)) return null;

    active.add(index);
    const value = values[index];
    let result: unknown;

    if (Array.isArray(value)) {
      const array: unknown[] = [];
      cache.set(index, array);
      for (const edge of value) array.push(resolveEdge(edge, depth));
      result = array;
    } else if (value !== null && typeof value === "object") {
      const object: Record<string, unknown> = Object.create(null);
      cache.set(index, object);
      for (const [encodedKey, edge] of Object.entries(value)) {
        const keyMatch = /^_(\d+)$/.exec(encodedKey);
        const key = keyMatch ? resolveEdge(Number(keyMatch[1]), depth) : encodedKey;
        if (typeof key === "string") object[key] = resolveEdge(edge, depth);
      }
      result = object;
    } else {
      result = value;
      cache.set(index, result);
    }

    active.delete(index);
    return result;
  }

  return readIndex(0, 0);
}

/** Parse deferred promise slots (P<index>:<flattened-json>) after the root graph line. */
function decodeTurboStream(stream: string): unknown {
  const lines = stream.split(/\r?\n/);
  const rootLine = lines.shift()?.trim();
  if (!rootLine) throw new SharedImportError("INVALID_SHARE_PAYLOAD", "The shared page contains an empty conversation stream.");

  let values: unknown;
  try {
    values = JSON.parse(rootLine);
  } catch {
    throw new SharedImportError("INVALID_SHARE_PAYLOAD", "The shared page contains malformed conversation stream data.");
  }
  if (!Array.isArray(values)) {
    throw new SharedImportError("INVALID_SHARE_PAYLOAD", "The shared conversation stream does not contain a data graph.");
  }

  const promises = new Map<number, unknown>();
  let deferredCount = 0;
  for (const line of lines) {
    if (!line) continue;
    if (!line.startsWith("P")) continue;

    const match = /^P(\d+):(.*)$/.exec(line);
    if (!match) {
      throw new SharedImportError("INVALID_SHARE_PAYLOAD", "The shared page contains a malformed deferred stream entry.");
    }
    if (++deferredCount > MAX_DEFERRED_PROMISES) {
      throw new SharedImportError("SHARE_TOO_COMPLEX", "The shared page contains too many deferred conversation entries.");
    }

    const index = Number(match[1]);
    if (!Number.isSafeInteger(index) || promises.has(index)) {
      throw new SharedImportError("INVALID_SHARE_PAYLOAD", "The shared page contains an invalid or duplicate deferred stream reference.");
    }

    let deferred: unknown;
    try {
      deferred = JSON.parse(match[2]);
    } catch {
      throw new SharedImportError("INVALID_SHARE_PAYLOAD", "The shared page contains malformed deferred conversation data.");
    }

    // Deferred values are normally positional-flatten arrays. Preserve valid
    // scalar/object values too, and reject malformed flattened graphs instead
    // of silently dropping the promise and importing a partial root graph.
    if (Array.isArray(deferred) && deferred.length > 0) {
      promises.set(index, decodeGraph(deferred));
    } else {
      promises.set(index, deferred);
    }
  }
  return decodeGraph(values, promises);
}

function findConversation(root: unknown): JsonObject | null {
  const queue: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 0 }];
  const seen = new Set<object>();

  for (let cursor = 0; cursor < queue.length && cursor < MAX_SEARCH_NODES; cursor++) {
    const { value, depth } = queue[cursor];
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    const object = value as JsonObject;
    if (isConversationShape(object)) return object;
    if (depth >= MAX_SEARCH_DEPTH) continue;

    for (const child of Object.values(object)) {
      if (queue.length >= MAX_SEARCH_NODES) break;
      queue.push({ value: child, depth: depth + 1 });
    }
  }
  return null;
}

function importLinearConversation(data: JsonObject): ImportedConversation {
  const linear = data.linear_conversation;
  if (!Array.isArray(linear) || linear.length === 0) {
    throw new SharedImportError("UNSUPPORTED_SHARE_FORMAT", "The shared page contains an unsupported linear conversation.");
  }
  if (linear.length > MAX_MESSAGES) {
    throw new SharedImportError("SHARE_TOO_COMPLEX", "The conversation exceeds the 10,000-message import limit.");
  }

  const mapping: Record<string, unknown> = Object.create(null);
  let parent: string | null = null;

  for (const [index, entry] of linear.entries()) {
    const node = asObject(entry);
    const wrappedMessage = node ? asObject(node.message) : null;
    const message = wrappedMessage ?? node;
    if (!message || !asObject(message.author) || typeof asObject(message.author)?.role !== "string" || !asObject(message.content)) {
      throw new SharedImportError(
        "UNSUPPORTED_SHARE_FORMAT",
        "The linear conversation uses a message schema this importer does not recognize. Import a ChatGPT JSON export or use the browser capture fallback.",
      );
    }

    const messageId = typeof message.id === "string" && message.id.trim()
      ? message.id.trim()
      : node && typeof node.id === "string" && node.id.trim()
        ? node.id.trim()
        : "message-" + index;
    const key = "linear-" + index + "-" + messageId.slice(0, 160);
    mapping[key] = { parent, message };
    parent = key;
  }

  try {
    return importExportedConversation({
      title: typeof data.title === "string" ? data.title : "ChatGPT conversation",
      current_node: parent,
      mapping,
    });
  } catch (error) {
    throw new SharedImportError(
      "INVALID_CONVERSATION_PAYLOAD",
      error instanceof Error ? error.message : "The linear conversation could not be normalized.",
    );
  }
}

function importConversationData(data: JsonObject): ImportedConversation {
  try {
    if (data.mapping && typeof data.mapping === "object" && !Array.isArray(data.mapping)) {
      return importExportedConversation(data);
    }
    if (Array.isArray(data.linear_conversation)) return importLinearConversation(data);
  } catch (error) {
    if (error instanceof SharedImportError) throw error;
    throw new SharedImportError(
      "INVALID_CONVERSATION_PAYLOAD",
      error instanceof Error ? error.message : "The shared conversation could not be normalized.",
    );
  }

  throw new SharedImportError(
    "UNSUPPORTED_SHARE_FORMAT",
    "The shared page was retrieved, but its conversation format is not supported yet.",
  );
}

function withSource(imported: ImportedConversation, sourceUrl: string): ImportedConversation {
  imported.conversation.url = sourceUrl;
  imported.conversation.capturedUrl = sourceUrl;
  imported.conversation.capturedAt = new Date().toISOString();
  return imported;
}

type CaptureDiagnostics = {
  state: "complete" | "known-partial";
  reason?: string;
  iterations?: number;
  collectedMessages?: number;
  elapsedMs?: number;
  noProgressPasses?: number;
  topStabilityPasses?: number;
  tailStabilityPasses?: number;
  reachedBeginning?: boolean;
  verifiedBeginning?: boolean;
  verifiedEnd?: boolean;
  continuityVerified?: boolean;
  beginningEvidence?: "turn-ordinal" | "stable-top";
  gapsDetected?: number;
  gapsRecovered?: number;
  unresolvedGaps?: number;
  uniqueParsedMessages?: number;
  duplicateCandidatesSkipped?: number;
  oldestMessageId?: string;
  newestMessageId?: string;
  scrollRangePx?: number;
  scrollPositionPx?: number;
  scrollCoordinateMode?: "standard" | "negative";
};

const CAPTURE_REASONS = new Set([
  "load-limit", "timeout", "no-progress", "page-changed", "streaming-started",
  "scroll-container-lost", "identity-conflict", "user-cancelled", "unresolved-gap",
  "continuity-unverified", "tail-missing", "unknown",
]);

function readCaptureDiagnostics(doc: ReturnType<typeof parseHtmlTree>): CaptureDiagnostics | null {
  const meta = descendants(doc, node =>
    tag(node) === "meta" && attr(node, "name") === "chatpdf-capture-diagnostics",
  )[0];
  const encoded = meta ? attr(meta, "content") : undefined;
  if (!encoded || encoded.length > 16_000) return null;

  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(encoded));
    const value = asObject(parsed);
    if (!value || (value.state !== "complete" && value.state !== "known-partial")) return null;

    const diagnostics: CaptureDiagnostics = {
      state: value.state,
    };
    if (typeof value.reason === "string" && CAPTURE_REASONS.has(value.reason)) diagnostics.reason = value.reason;
    for (const key of [
      "iterations", "collectedMessages", "elapsedMs", "noProgressPasses",
      "topStabilityPasses", "tailStabilityPasses", "gapsDetected", "gapsRecovered",
      "unresolvedGaps", "uniqueParsedMessages", "duplicateCandidatesSkipped",
      "scrollRangePx",
    ] as const) {
      const number = value[key];
      if (typeof number === "number" && Number.isFinite(number) && number >= 0 && number <= 1_000_000_000) {
        diagnostics[key] = number;
      }
    }
    if (typeof value.scrollPositionPx === "number" && Number.isFinite(value.scrollPositionPx)
      && Math.abs(value.scrollPositionPx) <= 1_000_000_000) diagnostics.scrollPositionPx = value.scrollPositionPx;

    for (const key of ["reachedBeginning", "verifiedBeginning", "verifiedEnd", "continuityVerified"] as const) {
      if (typeof value[key] === "boolean") diagnostics[key] = value[key];
    }
    if (value.beginningEvidence === "turn-ordinal" || value.beginningEvidence === "stable-top") {
      diagnostics.beginningEvidence = value.beginningEvidence;
    }
    if (value.scrollCoordinateMode === "standard" || value.scrollCoordinateMode === "negative") {
      diagnostics.scrollCoordinateMode = value.scrollCoordinateMode;
    }
    if (typeof value.oldestMessageId === "string") diagnostics.oldestMessageId = value.oldestMessageId.slice(0, 512);
    if (typeof value.newestMessageId === "string") diagnostics.newestMessageId = value.newestMessageId.slice(0, 512);
    return diagnostics;
  } catch {
    return null;
  }
}

function applyCaptureDiagnostics(
  imported: ImportedConversation,
  diagnostics: CaptureDiagnostics | null,
): ImportedConversation {
  if (!diagnostics) return imported;

  const countMatches = diagnostics.collectedMessages === imported.conversation.messageCount;
  const hasVerifiedCompletion = diagnostics.state === "complete"
    && countMatches
    && diagnostics.uniqueParsedMessages === imported.conversation.messageCount
    && (diagnostics.topStabilityPasses ?? 0) >= 3
    && (diagnostics.tailStabilityPasses ?? 0) >= 2
    && diagnostics.verifiedBeginning === true
    && diagnostics.verifiedEnd === true
    && diagnostics.continuityVerified === true
    && (diagnostics.gapsDetected ?? 0) >= (diagnostics.gapsRecovered ?? 0)
    && (diagnostics.unresolvedGaps ?? 0) === 0
    && (diagnostics.noProgressPasses ?? 0) < 6
    && imported.conversation.messages.every(message => message.identityQuality === "strong");

  const state = hasVerifiedCompletion ? "complete" : "known-partial";
  imported.conversation.possiblyPartial = state !== "complete";
  imported.conversation.completeness = {
    state,
    ...(state === "complete" ? {} : {
      reason: diagnostics.reason && CAPTURE_REASONS.has(diagnostics.reason)
        ? diagnostics.reason as NonNullable<ConversationData["completeness"]["reason"]>
        : "continuity-unverified" as const,
    }),
    ...(diagnostics.iterations === undefined ? {} : { iterations: diagnostics.iterations }),
    collectedMessages: imported.conversation.messageCount,
    ...(diagnostics.elapsedMs === undefined ? {} : { elapsedMs: diagnostics.elapsedMs }),
    ...(diagnostics.noProgressPasses === undefined ? {} : { noProgressPasses: diagnostics.noProgressPasses }),
    ...(diagnostics.topStabilityPasses === undefined ? {} : { topStabilityPasses: diagnostics.topStabilityPasses }),
    ...(diagnostics.tailStabilityPasses === undefined ? {} : { tailStabilityPasses: diagnostics.tailStabilityPasses }),
    ...(diagnostics.reachedBeginning === undefined ? {} : { reachedBeginning: diagnostics.reachedBeginning }),
    verifiedBeginning: hasVerifiedCompletion,
    verifiedEnd: diagnostics.verifiedEnd === true && countMatches,
    continuityVerified: diagnostics.continuityVerified === true && countMatches,
    ...(diagnostics.beginningEvidence === undefined ? {} : { beginningEvidence: diagnostics.beginningEvidence }),
    ...(diagnostics.gapsDetected === undefined ? {} : { gapsDetected: diagnostics.gapsDetected }),
    ...(diagnostics.gapsRecovered === undefined ? {} : { gapsRecovered: diagnostics.gapsRecovered }),
    ...(diagnostics.unresolvedGaps === undefined ? {} : { unresolvedGaps: diagnostics.unresolvedGaps }),
    ...(diagnostics.uniqueParsedMessages === undefined ? {} : { uniqueParsedMessages: diagnostics.uniqueParsedMessages }),
    ...(diagnostics.duplicateCandidatesSkipped === undefined ? {} : { duplicateCandidatesSkipped: diagnostics.duplicateCandidatesSkipped }),
    ...(diagnostics.oldestMessageId === undefined ? {} : { oldestMessageId: diagnostics.oldestMessageId }),
    ...(diagnostics.newestMessageId === undefined ? {} : { newestMessageId: diagnostics.newestMessageId }),
    ...(diagnostics.scrollRangePx === undefined ? {} : { scrollRangePx: diagnostics.scrollRangePx }),
    ...(diagnostics.scrollPositionPx === undefined ? {} : { scrollPositionPx: diagnostics.scrollPositionPx }),
    ...(diagnostics.scrollCoordinateMode === undefined ? {} : { scrollCoordinateMode: diagnostics.scrollCoordinateMode }),
  };

  if (hasVerifiedCompletion) {
    imported.warnings = imported.warnings.filter(warning => !warning.startsWith("Static HTML snapshot only:"));
    imported.warnings.push("The browser capture reached a stable beginning and end and passed message continuity checks.");
  } else {
    const reason = imported.conversation.completeness.reason ?? "continuity-unverified";
    imported.warnings.push(
      "The browser capture is partial (" + reason + "). Review the message count and source conversation before exporting.",
    );
    if (diagnostics.gapsDetected || diagnostics.unresolvedGaps) {
      imported.warnings.push(
        "Capture diagnostics: " + (diagnostics.gapsDetected ?? 0) + " suspected gap(s), "
        + (diagnostics.gapsRecovered ?? 0) + " recovered, " + (diagnostics.unresolvedGaps ?? 0) + " unresolved.",
      );
    }
    if (diagnostics.collectedMessages !== undefined && !countMatches) {
      imported.warnings.push("Capture metadata and parsed message counts did not match; completeness was downgraded.");
    }
  }
  return imported;
}

// Protocol 2 can label a failed reply "complete". Only match the whole
// diagnostic, never an explanation, quoted example or user prompt.
export function failedReply(value: string) {
  return /^this response couldn['’]t load\.?$/i.test(value.trim());
}

function incompleteReply(): never {
  throw new SharedImportError("INCOMPLETE_SHARE", "A shared assistant reply contains a loading error instead of the answer.");
}

/** Prefer the assistant's authored source to the app's flattened display text.
 * The latter may duplicate writing blocks as serialized widgets and append
 * suggestions. User prompts are always preserved verbatim. */
function publicMessage(message: JsonObject, content: string) {
  const source = message.role === "assistant" ? asObject(message.source) : null;
  const model = asObject(source?.dil);
  const authored = typeof source?.markdown === "string" ? source.markdown : "";
  const markdown = authored.trim() && (!failedReply(authored) || !content.trim()) ? authored : content;
  const refs = Array.isArray(source?.references) ? source.references : [];
  const writing = refs.some(ref => asObject(ref)?.type === "writing");
  const text = writing
    ? markdown.replace(/^:::writing\{[^\r\n]*\}\r?\n([\s\S]*?)^:::[ \t]*\r?$/gm, "$1")
    : markdown;
  return {
    id: message.id, author: { role: message.role },
    content: { content_type: "text", parts: [
      text,
      ...(message.role === "user" && Array.isArray(message.maskedUploads)
        ? message.maskedUploads.map(() => ({ content_type: "file" })) : []),
    ] },
    ...(model?.renderer === "dil-v2" ? {
      metadata: { model_dil_v2: model, publicReferences: refs },
    } : {}),
  };
}

// The document can contain megabytes of unrelated UI markup. Limit the
// extracted transcript separately and never slice a conversation to fit.
export function importMobilePayload(source: string, sourceUrl: string, pageHtml?: string): ImportedConversation {
  if (new TextEncoder().encode(source).length > 24_000_000) {
    throw new SharedImportError("SHARE_TOO_LARGE", "The embedded transcript exceeds 24 MB.", 413);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(source);
  } catch {
    throw new SharedImportError("INVALID_SHARE_PAYLOAD", "ChatGPT's embedded conversation payload is malformed.");
  }

  const data = asObject(payload);
  if (!data) throw new SharedImportError("INVALID_SHARE_PAYLOAD", "ChatGPT's embedded conversation payload is not an object.");

  const protocol = data.conversationSourceProtocol;
  if (protocol !== "2" && protocol !== 2) {
    throw new SharedImportError(
      "UNSUPPORTED_SHARE_FORMAT",
      "ChatGPT returned an unsupported embedded conversation protocol version.",
    );
  }

  if (data.kind === "not_found") {
    const failure = asObject(data.failedEntity);
    const status = typeof failure?.status === "number" ? failure.status : 0;
    if (status === 503 || status >= 500) {
      throw new SharedImportError(
        "UPSTREAM_UNAVAILABLE",
        "ChatGPT returned an upstream error for this shared conversation. The website did not receive the transcript; try opening the link in ChatGPT or importing a data export.",
        502,
      );
    }
    throw new SharedImportError(
      "SHARE_NOT_FOUND",
      "ChatGPT could not find this shared conversation. It may have been deleted, unshared, or restricted.",
      status === 404 || status === 410 ? status : 404,
    );
  }

  if (data.kind !== "conversation") {
    throw new SharedImportError("UNSUPPORTED_SHARE_FORMAT", "ChatGPT returned an unknown shared-conversation response type.");
  }

  const conversation = asObject(data.conversation);
  if (!conversation || !Array.isArray(conversation.messages)) {
    throw new SharedImportError(
      "UNSUPPORTED_SHARE_FORMAT",
      "ChatGPT's embedded conversation payload does not contain a recognized messages array.",
    );
  }

  // Current public shares carry Markdown directly on each role record.
  // Only normalize protocol 2 here. Preserve the older export-like format.
  const pending = new Map<string, JsonObject>();
  const messages = conversation.messages.map(entry => {
    const message = asObject(entry);
    if (!message || typeof message.content !== "string"
      || (message.role !== "user" && message.role !== "assistant")) return entry;
    const normalized = publicMessage(message, message.content);
    const text = normalized.content.parts[0];
    if (message.role === "assistant" && typeof text === "string" && failedReply(text)) {
      if (typeof message.id !== "string" || !message.id.trim() || pending.has(message.id)) incompleteReply();
      pending.set(message.id, message);
    }
    return normalized;
  });
  const imported = importConversationData({
    ...conversation,
    linear_conversation: messages,
  });
  const transcript = imported.conversation;
  if (pending.size) {
    // Never match by position: virtualized pages may show only a few turns.
    const ids = new Set<string>();
    for (const entry of conversation.messages) {
      const id = asObject(entry)?.id;
      if (typeof id !== "string" || !pending.has(id)) continue;
      if (ids.has(id)) incompleteReply();
      ids.add(id);
    }
    let rendered: Map<string, ConversationData["messages"][number]> | undefined;
    for (const reply of transcript.messages) {
      const record = pending.get(reply.id);
      if (!record || reply.role !== "assistant") continue;
      pending.delete(reply.id);
      const html = record.renderedHtml;
      let replacement;
      if (typeof html === "string" && html.trim() && html.length < MAX_HTML_BYTES) {
        // Reuse the inert semantic parser. Never inject upstream HTML into the app.
        const result = extractChatGPTConversationFromHtml(
          '<div data-message-author-role="assistant">' + html + '</div>', { sourceUrl },
        );
        if (result.conversation?.messages.length === 1) replacement = result.conversation.messages[0];
      }
      if ((!replacement || failedReply(replacement.plainText)) && pageHtml) {
        if (!rendered) {
          const dom = extractChatGPTConversationFromHtml(pageHtml, { sourceUrl });
          if (dom.diagnostics.skippedDuplicateIds) incompleteReply();
          rendered = new Map(dom.conversation?.messages.map(m => [m.id, m]));
        }
        replacement = rendered.get(reply.id);
      }
      if (!replacement || replacement.role !== "assistant" || !replacement.plainText.trim()
        || failedReply(replacement.plainText)) incompleteReply();
      reply.blocks = replacement.blocks;
      reply.plainText = replacement.plainText;
    }
    if (pending.size) incompleteReply();
    transcript.stats = buildConversationStats(transcript.messages);
    const checked = parseConversationData(transcript);
    if (!checked.ok) incompleteReply();
    imported.conversation = checked.data;
  }
  return withSource(imported, sourceUrl);
}

/**
 * Parse a user-provided or otherwise permitted share-page HTML snapshot.
 * This function is safe to use in the browser: it never fetches URLs or runs scripts.
 */
export function extractSharedConversation(html: string, sourceUrl: string): ImportedConversation {
  if (new TextEncoder().encode(html).byteLength > MAX_HTML_BYTES) {
    throw new SharedImportError("SHARE_TOO_LARGE", "The captured share page exceeds the 8 MB local import limit.");
  }

  const doc = parseHtmlTree(html);
  const scripts = descendants(doc, node => tag(node) === "script");
  const scriptSources = scripts.map(script => children(script).map(textOf).join(""));

  const mobileIndex = scripts.findIndex(script => attr(script, "id") === "__WEB_MOBILE_DATA__");
  if (mobileIndex >= 0) {
    return importMobilePayload(scriptSources[mobileIndex], sourceUrl, html);
  }

  const candidates: unknown[] = [];
  for (let index = 0; index < scripts.length; index++) {
    const script = scripts[index];
    const source = scriptSources[index];
    if (attr(script, "id") === "__NEXT_DATA__" || attr(script, "type") === "application/json") {
      try {
        candidates.push(JSON.parse(source));
      } catch {
        // Other application/json scripts on the page are not necessarily conversation data.
      }
    }
  }

  const stream = extractTurboStreamPayload(scriptSources);
  if (stream) {
    candidates.push(decodeTurboStream(stream));
  }

  for (const candidate of candidates) {
    const conversation = findConversation(candidate);
    if (!conversation) continue;
    const imported = importConversationData(conversation);
    return withSource(imported, sourceUrl);
  }

  const fallback = extractChatGPTConversationFromHtml(html, { sourceUrl });
  if (fallback.conversation) {
    if (fallback.conversation.messages.some(m => m.role === "assistant" && failedReply(m.plainText))) incompleteReply();
    const imported = { conversation: fallback.conversation, warnings: fallback.warnings };
    return applyCaptureDiagnostics(imported, readCaptureDiagnostics(doc));
  }

  // Some public responses have only Open Graph metadata and a self-link.
  // The browser may still show the complete conversation at the same URL.
  if (!scripts.length && descendants(doc, node =>
    tag(node) === "a" && attr(node, "href") === sourceUrl
      && textOf(node).trim() === "Check out this chat").length) {
    throw new SharedImportError("SHARE_PREVIEW_ONLY", "The server received a link preview without any messages.");
  }

  throw new SharedImportError(
    "NO_CONVERSATION",
    "ChatGPT did not return readable conversation data. The share may be expired, restricted, or use an unsupported format. Open it in ChatGPT and use the browser capture or file import options below.",
  );
}
