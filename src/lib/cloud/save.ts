import { windowLimit } from "../rate-limit";
import { gunzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { preparePrintPayload } from "@/lib/pdf/print-job";
import {
  bucket,
  folderPath,
  maxPdfBytes,
  maxRequestBytes,
  newObjectName,
} from "./file";
import { renderPdf } from "./render";

const headers = { "Cache-Control": "private, no-store" };
function failure(status: number, message: string) {
  return Response.json({ message }, { status, headers });
}

async function readPayload(request: Request) {
  const compressed = request.headers.get("content-type") === "application/gzip";
  if (!request.body) throw Error();
  const reader = request.body.getReader();
  let total = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxRequestBytes) {
      await reader.cancel();
      throw new RangeError();
    }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks);
  const json = compressed
    ? gunzipSync(buffer, { maxOutputLength: 40_000_000 })
    : buffer;
  const data = JSON.parse(json.toString("utf8"));
  return {
    payload: preparePrintPayload(data.conversation, data.preferences),
    folder: folderPath(data.folder),
  };
}

// A fresh client per request prevents credentials crossing between users.
// Keep the same user token for verification and storage, so RLS applies too.
export function createSaveHandler(
  clientFor: (token: string) => SupabaseClient,
  render = renderPdf,
) {
  const allowSave = windowLimit(10);
  let running = 0;
  const active = new Set<string>();
  return async function save(request: Request) {
    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return failure(401, "Log in to save a PDF.");
    if (
      !["application/json", "application/gzip"].includes(
        request.headers.get("content-type") ?? "",
      )
    )
      return failure(415, "Unsupported document format.");
    if (Number(request.headers.get("content-length")) > maxRequestBytes)
      return failure(
        413,
        "This document exceeds the cloud request limit. Use local print instead.",
      );
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(100000),
    ]);
    let client: SupabaseClient, id: string;
    try {
      client = clientFor(token);
      const { data, error } = await client.auth.getUser(token);
      if (error || !data.user)
        return failure(401, "Your session expired. Please log in again.");
      id = data.user.id;
    } catch {
      return failure(
        503,
        "Account verification is unavailable. Try again later.",
      );
    }
    if (!allowSave(id))
      return failure(429, "Save limit reached. Please retry in one minute.");
    if (active.has(id) || running >= 2)
      return failure(
        429,
        "A save is already in progress. Please wait and retry.",
      );
    active.add(id);
    running++;
    try {
      let document;
      try {
        document = await readPayload(request);
      } catch (error) {
        if (
          error instanceof RangeError ||
          (error as NodeJS.ErrnoException)?.code === "ERR_BUFFER_TOO_LARGE"
        )
          return failure(
            413,
            "The document is too large. Use local print instead.",
          );
        return failure(
          400,
          "Check your import and message filters before saving.",
        );
      }
      const { payload, folder } = document;
      const { pdf, missing, diagrams } = await render(payload, signal);
      if (pdf.length > maxPdfBytes)
        return failure(
          413,
          "This PDF exceeds the 50 MB cloud limit. Save it locally instead.",
        );
      signal.throwIfAborted();
      const name = newObjectName(payload.conversation.title, folder);
      const { error } = await client.storage
        .from(bucket)
        .upload(id + "/" + name, pdf, {
          contentType: "application/pdf",
          cacheControl: "0",
          upsert: false,
        });
      if (error)
        return failure(
          502,
          "Upload failed. Check storage limits and bucket permissions before retrying.",
        );
      return Response.json(
        { name, size: pdf.length, missing, diagrams },
        { status: 201, headers },
      );
    } catch {
      return failure(
        signal.aborted ? 504 : 503,
        signal.aborted
          ? "Save timed out. Check My Files before retrying."
          : "Couldn’t create a cloud PDF. You can still print locally.",
      );
    } finally {
      running--;
      active.delete(id);
    }
  };
}
