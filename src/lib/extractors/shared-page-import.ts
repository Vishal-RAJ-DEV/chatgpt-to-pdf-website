import type { ConversationData } from "@/lib/conversation/conversation";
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
    let match: RegExpExecArray | null;
    while ((match = calls.exec(source)) !== null) {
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
  for (const line of lines) {
    const match = /^P(\d+):(.*)$/.exec(line);
    if (!match) continue;
    const index = Number(match[1]);
    if (!Number.isSafeInteger(index) || promises.has(index)) continue;
    try {
      const deferred: unknown = JSON.parse(match[2]);
      if (Array.isArray(deferred)) promises.set(index, decodeGraph(deferred));
    } catch {
      // A malformed deferred slot remains unresolved; other graph entries can still be read.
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

function importMobilePayload(source: string, sourceUrl: string): ImportedConversation {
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

  const imported = importConversationData({
    ...conversation,
    linear_conversation: conversation.messages,
  });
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
    return importMobilePayload(scriptSources[mobileIndex], sourceUrl);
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
    return { conversation: fallback.conversation, warnings: fallback.warnings };
  }

  throw new SharedImportError(
    "NO_CONVERSATION",
    "ChatGPT did not return readable conversation data. The share may be expired, restricted, or use an unsupported format. Open it in ChatGPT and use the browser capture or file import options below.",
  );
}
