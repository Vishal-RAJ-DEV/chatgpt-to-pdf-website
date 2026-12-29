import {windowLimit} from "../../../../lib/rate-limit";
import { validateChatGPTShareLink } from "@/lib/security/shared-link";
import { recoverPublicShare, retrieveSharedConversation, SharedImportError } from "@/lib/extractors/shared-link-import";
import { getSharedLinkServerRetrievalMode } from "@/lib/extractors/shared-link-policy";

import { importOrigin } from "@/lib/security/import-origin";

const MAX_BODY_BYTES = 4096;

async function readSmallBody(request: Request): Promise<string | null> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let byteCount = 0;
  let result = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return result + decoder.decode();
    byteCount += value.byteLength;
    if (byteCount > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    result += decoder.decode(value, { stream: true });
  }
}

function respond(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

// A second deployment can serve the public importer directly. The
// frontend never forwards traffic through a Vercel function.
function allowedOrigin(request: Request) {
  const origin = request.headers.get("Origin");
  const allowed = importOrigin(process.env.SHARED_LINK_FRONTEND_ORIGIN);
  return allowed && allowed === origin ? allowed : null;
}

export function OPTIONS(request: Request): Response {
  const origin = allowedOrigin(request);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  } });
}

/** Validation remains available; retrieval is explicitly requested by the UI. */
export async function POST(request: Request): Promise<Response> {
  const allowed = allowedOrigin(request);
  const origin = request.headers.get("Origin");
  // Next may reconstruct request.url using localhost when the browser
  // accessed the same server through 127.0.0.1 or a reverse proxy.
  const sameSite = request.headers.get("sec-fetch-site") === "same-origin";
  if (origin && !sameSite && origin !== new URL(request.url).origin && !allowed) {
    return respond({ ok: false, code: "ORIGIN_DENIED", message: "Unknown frontend origin." }, 403);
  }
  const response = await inspect(request);
  if (allowed) response.headers.set("Access-Control-Allow-Origin", allowed);
  response.headers.set("Vary", "Origin");
  return response;
}

const allowImport=windowLimit(30);
async function inspect(request: Request): Promise<Response> {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.startsWith("application/json")) {
    return respond({ ok: false, code: "INVALID_CONTENT_TYPE", message: "Expected application/json." }, 415);
  }

  const declaredSize = Number(request.headers.get("content-length") || 0);
  if (declaredSize > MAX_BODY_BYTES) {
    return respond({ ok: false, code: "BODY_TOO_LARGE", message: "Request body is too large." }, 413);
  }

  let body: unknown;
  try {
    const raw = await readSmallBody(request);
    if (raw === null) {
      return respond({ ok: false, code: "BODY_TOO_LARGE", message: "Request body is too large." }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return respond({ ok: false, code: "INVALID_JSON", message: "Please send a valid JSON object." }, 400);
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return respond({ ok: false, code: "INVALID_JSON", message: "Expected an object containing a url string." }, 400);
  }
  const result = validateChatGPTShareLink((body as Record<string, unknown>).url);
  if (!result.ok) return respond(result, 400);
  if ((body as Record<string, unknown>).retrieve === true) {
    const retrievalMode = getSharedLinkServerRetrievalMode(process.env, request.headers);
    if (retrievalMode !== "enabled-by-configuration") {
      const blockedByVercel = retrievalMode === "blocked-by-vercel-policy";
      return respond({
        ...result,
        retrieval: "disabled",
        retrievalReason: retrievalMode,
        conversionReady: false,
        code: "SERVER_RETRIEVAL_DISABLED",
        message: blockedByVercel
          ? "Server-side ChatGPT share retrieval is blocked on Vercel deployments. Use browser-local capture or a ChatGPT data export."
          : "The shared-link URL is valid, but server-side retrieval is disabled for this deployment.",
        nextStep: "browser-capture",
      });
    }
    if(!allowImport("imports"))return respond({...result, retrieval:"failed",conversionReady:false,code:"RATE_LIMITED",message:"Import capacity reached. Retry in a minute."},429);
    try {
      const fetchShare = () => retrieveSharedConversation(result.canonicalUrl);
      const imported = await fetchShare().catch(async error => {
        if (!(error instanceof SharedImportError) || error.code !== "UPSTREAM_UNAVAILABLE") throw error;
        await new Promise(resolve => setTimeout(resolve, 1200));
        return fetchShare();
      }).catch(async error => {
        if (!(error instanceof SharedImportError) || !["SHARE_PREVIEW_ONLY", "UPSTREAM_TIMEOUT", "SHARE_TOO_LARGE", "INCOMPLETE_SHARE"].includes(error.code)) throw error;
        const { importBrowserShare } = await import("@/lib/extractors/share-browser");
        return importBrowserShare(result.canonicalUrl);
      }).catch(error => recoverPublicShare(result.canonicalUrl, error));
      return respond({ ...result, ...imported, retrieval: "complete", conversionReady: true,
        message: "Conversation imported. Review the messages and save your PDF below." });
    } catch (error) {
      const importError = error instanceof SharedImportError ? error : null;
      return respond({ ...result, retrieval: "failed", conversionReady: false,
        code: importError?.code ?? "IMPORT_FAILED",
        message: error instanceof Error ? error.message : "Could not import this share." }, importError?.statusCode ?? 502);
    }
  }
  return respond({
    ...result,
    retrieval: "disabled",
    conversionReady: false,
    message: "Valid share-link format. Its content and accessibility have not been verified.",
    nextStep: "Open the share page and use a supported local import method when available.",
  });
}

export function GET(request?: Request): Response {
  const retrievalMode = getSharedLinkServerRetrievalMode(process.env, request?.headers);
  return respond({
    service: "shared-link-inspection",
    stage: "shared-link-import",
    retrieval: retrievalMode,
    supports: ["https://chatgpt.com/share/<uuid>"],
    limitations: [
      "Link validation does not mean the conversation can be fetched.",
      "Private /c/ URLs and workspace-restricted shares cannot be imported without appropriate access.",
      "Server-side share retrieval is disabled by default; SHARED_LINK_SERVER_FETCH_ENABLED=true is an opt-in on non-Vercel hosts only, and retrieval is blocked on Vercel deployments.",
      "The browser capture bookmarklet and ChatGPT data-export import do not use server-side share retrieval.",
    ],
  });
}
