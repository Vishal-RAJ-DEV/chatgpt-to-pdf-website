import { folderPath, pdfName } from "./file";
import type { StoredPdf } from "./browser";

type Label = Pick<StoredPdf, "folder" | "title">;
export type Organization = { folders: string[]; labels: Record<string, Label> };
export type Change =
  | { kind: "create"; path: string }
  | { kind: "folder"; path: string; to: string }
  | { kind: "remove"; path: string }
  | { kind: "rename"; name: string; title: string }
  | { kind: "move"; names: string[]; to: string };

export function paths(files: Label[], folders: string[]) {
  const result = new Set<string>();
  for (const path of [...folders, ...files.map((f) => f.folder)]) {
    let current = "";
    for (const part of path.split("/").filter(Boolean)) {
      current = current ? current + "/" + part : part;
      result.add(current);
    }
  }
  return Array.from(result).sort((a, b) => a.localeCompare(b));
}

export function organizeChange(
  files: StoredPdf[],
  folders: string[],
  op: Change,
): Organization {
  const known = new Set(paths(files, folders));
  const labels: Record<string, Label> = {};
  for (const { name, folder, title } of files) labels[name] = { folder, title };
  const explicit = new Set(folders);
  if (op.kind === "rename") {
    const file = labels[op.name];
    if (!file || !op.title.trim() || /[\\/]/.test(op.title))
      throw Error("Enter a valid filename.");
    file.title = pdfName(op.title);
  } else if (op.kind === "move") {
    const destination = folderPath(op.to);
    if (destination && !known.has(destination))
      throw Error("Choose an existing destination.");
    for (const name of op.names) {
      if (!labels[name]) throw Error("Refresh to see the current files.");
      labels[name].folder = destination;
    }
  } else if (op.kind === "create") {
    const path = folderPath(op.path);
    if (!path || known.has(path)) throw Error("Choose a new folder name.");
    explicit.add(path);
  } else {
    const from = folderPath(op.path);
    if (!from || !known.has(from)) throw Error("Choose an existing folder.");
    const inside = (p: string) => p === from || p.startsWith(from + "/");
    if (op.kind === "remove") {
      if (
        files.some((f) => inside(f.folder)) ||
        folders.some((f) => f !== from && inside(f))
      )
        throw Error("Empty this folder first.");
      explicit.delete(from);
    } else {
      const to = folderPath(op.to);
      if (!to || inside(to) || known.has(to))
        throw Error("Choose a different, unused path outside this folder.");
      const rewrite = (p: string) => folderPath(to + p.slice(from.length));
      for (const f of folders)
        if (inside(f)) {
          explicit.delete(f);
          explicit.add(rewrite(f));
        }
      for (const label of Object.values(labels))
        if (inside(label.folder)) label.folder = rewrite(label.folder);
      explicit.add(to);
    }
  }
  return { folders: [...explicit], labels };
}
