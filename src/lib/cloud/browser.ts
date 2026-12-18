import { getClient } from "@/lib/auth/client";
import type { PrintPayload } from "@/lib/pdf/print-job";
import { bucket, fileLabel, folderPath, maxRequestBytes } from "./file";

async function account(id: string) {
  const client = await getClient();
  const {
    data: { session },
  } = await client.auth.getSession();
  if (!session || session.user.id !== id)
    throw Error("Your account changed. Please reopen My Files.");
  return { token: session.access_token, storage: client.storage.from(bucket) };
}

export async function savePdf(
  id: string,
  payload: PrintPayload,
  folder: string,
) {
  const json = JSON.stringify({ ...payload, folder: folderPath(folder) });
  let body = new Blob([json], { type: "application/json" });
  if (body.size > 256_000 && typeof CompressionStream !== "undefined") {
    const stream = body.stream().pipeThrough(new CompressionStream("gzip"));
    body = new Blob([await new Response(stream).arrayBuffer()], {
      type: "application/gzip",
    });
  }
  if (body.size > maxRequestBytes)
    throw Error(
      "This conversation exceeds the compressed upload limit. Please use local print.",
    );
  const { token } = await account(id);
  const response = await fetch("/api/files", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body,
    signal: AbortSignal.timeout(120000),
  });
  const result = await response.json();
  if (response.status !== 201 || !result.name)
    throw Error(
      result.message || "Unable to save. Check My Files before retrying.",
    );
  window.dispatchEvent(new Event("cobalt-files-changed"));
  return {
    name: String(result.name),
    missing: Number(result.missing),
    diagrams: Number(result.diagrams),
  };
}

export type StoredPdf = {
  name: string;
  title: string;
  folder: string;
  date: string;
  size: number;
};
export async function listPdfs(id: string, signal: AbortSignal) {
  const { storage } = await account(id);
  const entries = new Map<string, StoredPdf>();
  // Read only metadata. Grouping and search must include files beyond page one.
  for (let offset = 0; ; offset += 100) {
    signal.throwIfAborted();
    const { data, error } = await storage.list(id, {
      limit: 100,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw Error("Couldn’t load My Files.");
    signal.throwIfAborted();
    for (const file of data) {
      const label = fileLabel(file.name);
      if (label && file.id)
        entries.set(file.name, {
          name: file.name,
          ...label,
          date: file.created_at ?? file.updated_at ?? "",
          size: Number(file.metadata?.size ?? 0),
        });
    }
    if (data.length < 100) break;
  }
  return Array.from(entries.values()).sort((a, b) =>
    b.date.localeCompare(a.date),
  );
}

export async function downloadPdf(id: string, file: StoredPdf) {
  const { storage } = await account(id);
  const { data, error } = await storage.download(id + "/" + file.name);
  if (error || !data)
    throw Error("Unable to download. Refresh My Files and try again.");
  await account(id);
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.title;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function deletePdf(id: string, file: StoredPdf) {
  const { storage } = await account(id);
  const { data, error } = await storage.remove([id + "/" + file.name]);
  if (error || !data?.length)
    throw Error("Couldn’t delete this file. Refresh My Files and try again.");
  window.dispatchEvent(
    new CustomEvent("cobalt-file-deleted", { detail: file.name }),
  );
}
