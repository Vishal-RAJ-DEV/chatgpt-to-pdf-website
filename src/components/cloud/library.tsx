"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FileText,
  Download,
  Trash2,
  Folder,
  FolderTree,
  LayoutGrid,
  List,
  Search,
  RefreshCw,
} from "lucide-react";
import {
  listPdfs,
  downloadPdf,
  deletePdf,
  type StoredPdf,
} from "@/lib/cloud/browser";
import s from "./library.module.css";
import studio from "../cobalt/studio.module.css";

const views = { List, Folders: LayoutGrid, Tree: FolderTree };
type Directory = { folders: Map<string, Directory>; files: StoredPdf[] };
function directory(): Directory {
  return { folders: new Map(), files: [] };
}
function organize(files: StoredPdf[]) {
  const root = directory();
  for (const file of files) {
    let current = root;
    for (const part of file.folder.split("/").filter(Boolean)) {
      if (!current.folders.has(part)) current.folders.set(part, directory());
      current = current.folders.get(part)!;
    }
    current.files.push(file);
  }
  return root;
}
export function Library({ userId }: { userId: string }) {
  const [view, setView] = useState<keyof typeof views>("List");
  const [query, setQuery] = useState("");
  const [selected, select] = useState("");
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<StoredPdf[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const reload = () => refresh((v) => v + 1);
    window.addEventListener("cobalt-files-changed", reload);
    listPdfs(userId, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setResult(value);
        setError("");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            "Couldn’t load your files. Check your connection and storage setup.",
          );
      });
    return () => {
      controller.abort();
      window.removeEventListener("cobalt-files-changed", reload);
    };
  }, [userId, revision]);
  const matches = useMemo(
    () =>
      (result ?? []).filter((f) =>
        (f.folder + "/" + f.title)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    [result, query],
  );
  const root = useMemo(() => organize(matches), [matches]);
  const active = matches.find((f) => f.name === selected) ?? matches[0];

  async function action(file: StoredPdf, remove = false) {
    if (
      busy ||
      (remove &&
        !window.confirm(`Permanently delete “${file.title}” from My Files?`))
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (remove) {
        await deletePdf(userId, file);
        setResult(
          (files) => files?.filter((f) => f.name !== file.name) ?? null,
        );
        refresh((v) => v + 1);
      } else await downloadPdf(userId, file);
    } catch {
      setError("Couldn’t complete this operation. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }
  function row(file: StoredPdf) {
    return (
      <li key={file.name}>
        <FileText aria-hidden />
        <div>
          <strong>{file.title}</strong>
          <small>
            {file.folder || "My Files"} ·{" "}
            {file.date
              ? new Date(file.date).toLocaleString()
              : "Date unavailable"}{" "}
            · {Math.ceil(file.size / 1024).toLocaleString()} KB
          </small>
        </div>
        <button
          disabled={busy}
          aria-label={"Download " + file.title}
          title="Download"
          onClick={() => action(file)}
        >
          <Download size={19} />
        </button>
        <button
          disabled={busy}
          aria-label={"Delete " + file.title}
          title="Delete"
          onClick={() => action(file, true)}
        >
          <Trash2 size={18} />
        </button>
      </li>
    );
  }
  function branches(node: Directory): React.ReactNode {
    return (
      <>
        {Array.from(node.folders, ([name, child]) => (
          <details key={name} open={view === "Tree" || Boolean(query)}>
            <summary>
              <Folder size={18} aria-hidden />
              {name}
            </summary>
            {branches(child)}
          </details>
        ))}
        {node.files.length > 0 && (
          <ul>
            {node.files.map((file) =>
              view === "Tree" ? (
                <li key={file.name}>
                  <button
                    aria-pressed={active?.name === file.name}
                    onClick={() => select(file.name)}
                  >
                    <FileText size={16} />
                    {file.title}
                  </button>
                </li>
              ) : (
                row(file)
              ),
            )}
          </ul>
        )}
      </>
    );
  }
  return (
    <section className={s.library}>
      <div className={s.heading}>
        <div>
          <small>Private storage</small>
          <h1>My Files</h1>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            setResult(null);
            setError("");
            refresh((v) => v + 1);
          }}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!result && !error && <p role="status">Loading your files…</p>}
      {result && !result.length && (
        <div className={s.empty}>
          <FileText size={34} />
          <h2>No saved PDFs yet</h2>
          <p>Choose Save to My Files in PDF Studio to keep a copy here.</p>
          <Link href="/#shared-link">Import a conversation</Link>
        </div>
      )}
      {result && result.length > 0 && (
        <>
          <div className={studio.toolbar}>
            <label>
              <Search size={18} />
              <input
                type="search"
                placeholder="Search files and folders"
                aria-label="Search files and folders"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div role="group" aria-label="File view">
              {(Object.keys(views) as (keyof typeof views)[]).map((key) => {
                const Icon = views[key];
                return (
                  <button
                    key={key}
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                  >
                    <Icon size={18} />
                    {key}
                  </button>
                );
              })}
            </div>
          </div>
          {!matches.length ? (
            <p role="status">No matching files.</p>
          ) : view === "List" ? (
            <ul>{matches.map(row)}</ul>
          ) : view === "Folders" ? (
            <div className={s.grid}>{branches(root)}</div>
          ) : (
            <div className={s.tree}>
              <aside aria-label="File explorer">
                <details open>
                  <summary>My Files</summary>
                  {branches(root)}
                </details>
              </aside>
              <article>
                <FileText size={52} aria-hidden />
                <ul>{row(active)}</ul>
              </article>
            </div>
          )}
        </>
      )}
    </section>
  );
}
