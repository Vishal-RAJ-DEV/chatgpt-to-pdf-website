import { getClient } from "@/lib/auth/client";
import type { PrintPayload } from "@/lib/pdf/print-job";
import type { Organization } from "./organization";
import {
  pdfName,
  bucket,
  fileLabel,
  folderPath,
  maxRequestBytes,
} from "./file";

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

export async function loadLibrary(id: string, signal: AbortSignal) {
  const client = await getClient();
  const [files, layout] = await Promise.all([
    listPdfs(id, signal),
    client
      .from("pdf_library")
      .select("version,folders,labels")
      .eq("owner", id)
      .abortSignal(signal)
      .maybeSingle(),
  ]);
  // Existing accounts can still download PDFs before the additive migration.
  if (layout.error) return { files, folders: [] as string[], version: null };
  const row = layout.data;
  if (!row) return { files, folders: [] as string[], version: 0 };
  const folders: string[] = row.folders.map((p: string) => folderPath(p));
  for (const file of files) {
    const label = row.labels[file.name];
    if (label) {
      file.title = pdfName(label.title);
      file.folder = folderPath(label.folder);
    }
  }
  return { files, folders, version: Number(row.version) };
}

export async function commitLibrary(
  id: string,
  version: number,
  data: Organization,
) {
  await account(id);
  const db = (await getClient()).from("pdf_library");
  const record = { ...data, version: version + 1 };
  const query =
    version === 0
      ? db.insert({ ...record, owner: id })
      : db.update(record).eq("owner", id).eq("version", version);
  const result = await query.select("version").single();
  if (result.error || !result.data)
    throw Error("Couldn’t save these changes. Refresh My Files and retry.");
}

export async function removeMany(id: string, files: StoredPdf[]) {
  const { storage } = await account(id);
  const { data, error } = await storage.remove(
    files.map((f) => id + "/" + f.name),
  );
  if (error || !data)
    throw Error("Couldn’t delete the selected files. Refresh and retry.");
  for (const f of files)
    if (
      data.some(
        (item) => item.name === f.name || item.name === id + "/" + f.name,
      )
    )
      window.dispatchEvent(
        new CustomEvent("cobalt-file-deleted", { detail: f.name }),
      );
  if (data.length !== files.length)
    throw Error("Some files were not removed. Refresh before retrying.");
}
