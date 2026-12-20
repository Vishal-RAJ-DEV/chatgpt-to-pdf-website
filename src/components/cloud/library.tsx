"use client";
import {
  useEffect,
  useMemo,
  useState,
  useRef,
  type DragEvent,
  type MouseEvent,
} from "react";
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
  loadLibrary,
  commitLibrary,
  removeMany,
  downloadPdf,
  deletePdf,
  type StoredPdf,
} from "@/lib/cloud/browser";
import { organizeChange, paths, type Change } from "@/lib/cloud/organization";
import s from "./library.module.css";
import studio from "../cobalt/studio.module.css";

const views = { List, Folders: LayoutGrid, Tree: FolderTree };
type Directory = { folders: Map<string, Directory>; files: StoredPdf[] };
function directory(): Directory {
  return { folders: new Map(), files: [] };
}
function organize(files: StoredPdf[], folders: string[]) {
  const root = directory();
  const entries: (StoredPdf | { folder: string })[] = [
    ...files,
    ...folders.map((folder) => ({ folder })),
  ];
  for (const file of entries) {
    let current = root;
    for (const part of file.folder.split("/").filter(Boolean)) {
      if (!current.folders.has(part)) current.folders.set(part, directory());
      current = current.folders.get(part)!;
    }
    if ("name" in file) current.files.push(file);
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
  const [folders, setFolders] = useState<string[]>([]);
  const [version, setVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const reload = () => refresh((v) => v + 1);
    window.addEventListener("cobalt-files-changed", reload);
    loadLibrary(userId, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setResult(value.files);
        setFolders(value.folders);
        setVersion(value.version);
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
  const root = useMemo(
    () =>
      organize(
        matches,
        folders.filter((f) =>
          f.toLowerCase().includes(query.trim().toLowerCase()),
        ),
      ),
    [matches, folders, query],
  );
  const active = matches.find((f) => f.name === selected) ?? matches[0];

  const [checked, check] = useState<string[]>([]);
  const [target, setTarget] = useState<StoredPdf | string | null>(null);
  const [moving, setMoving] = useState<string[]>([]);
  const [notice, announce] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const editable = version !== null && !busy;
  const chosen = matches.filter((f) => checked.includes(f.name));
  const allPaths = paths(result ?? [], folders);
  function open(item: StoredPdf | string | null, names: string[] = []) {
    dialog.current?.querySelectorAll("form").forEach((form) => form.reset());
    setTarget(item);
    setMoving(names);
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
  }
  async function change(op: Change) {
    if (!editable || !result || version === null) return;
    setError("");
    announce("");
    setBusy(true);
    try {
      const next = organizeChange(result, folders, op);
      await commitLibrary(userId, version, next);
      check([]);
      setQuery("");
      if (op.kind === "create") setView("Folders");
      setFolders(next.folders);
      setVersion(version + 1);
      setResult(result.map((f) => ({ ...f, ...next.labels[f.name] })));
      announce("Changes saved.");
      refresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh before retrying.");
    } finally {
      setBusy(false);
    }
  }
  async function pruneLabels(deleted: StoredPdf[]) {
    if (!version || !result) return;
    const removed = new Set(deleted.map((file) => file.name));
    const remaining = result.filter((f) => !removed.has(f.name));
    const labels = Object.fromEntries(
      remaining.map(({ name, title, folder }) => [name, { title, folder }]),
    );
    try {
      await commitLibrary(userId, version, { folders, labels });
      setVersion(version + 1);
    } catch {
      announce(
        "PDFs removed. Obsolete labels will be cleared on the next edit.",
      );
    }
  }
  async function bulkDelete() {
    if (
      busy ||
      !chosen.length ||
      !window.confirm("Permanently delete " + chosen.length + " selected PDFs?")
    )
      return;
    setBusy(true);
    setError("");
    announce("");
    try {
      await removeMany(userId, chosen);
      announce("Selected PDFs deleted.");
      await pruneLabels(chosen);
    } catch {
      setError("Some files may remain. Review the refreshed list.");
    } finally {
      check([]);
      refresh((n) => n + 1);
      setBusy(false);
    }
  }
  const folderMime = "application/x-cobalt-folder";
  const mime = "application/x-cobalt-pdfs";
  function drag(file: StoredPdf) {
    return {
      draggable: editable,
      onDragStart: (event: DragEvent) => {
        select(file.name);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(
          mime,
          JSON.stringify(
            checked.includes(file.name)
              ? chosen.map((f) => f.name)
              : [file.name],
          ),
        );
      },
      onContextMenu: (event: MouseEvent) => {
        if (editable) {
          event.preventDefault();
          open(file);
        }
      },
    };
  }
  function drop(to: string) {
    return {
      onDragOver: (event: DragEvent) => {
        if (
          editable &&
          (event.dataTransfer.types.includes(mime) ||
            event.dataTransfer.types.includes(folderMime))
        ) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      },
      onDrop: (event: DragEvent) => {
        if (!editable) return;
        if (event.dataTransfer.types.includes(folderMime)) {
          event.preventDefault();
          event.stopPropagation();
          const path = event.dataTransfer.getData(folderMime);
          const leaf = path.split("/").at(-1);
          if (leaf && allPaths.includes(path))
            void change({
              kind: "folder",
              path,
              to: to ? to + "/" + leaf : leaf,
            });
          return;
        }
        if (!event.dataTransfer.types.includes(mime)) return;
        event.preventDefault();
        event.stopPropagation();
        try {
          const names = JSON.parse(event.dataTransfer.getData(mime));
          if (
            Array.isArray(names) &&
            names.length &&
            names.every((n) => result?.some((f) => f.name === n))
          )
            void change({ kind: "move", names, to });
        } catch {
          setError("Choose files from My Files.");
        }
      },
    };
  }
  function checkbox(file: StoredPdf) {
    return (
      <input
        type="checkbox"
        aria-label={"Select " + file.title}
        checked={checked.includes(file.name)}
        onChange={(e) =>
          check(
            e.target.checked
              ? [...checked, file.name]
              : checked.filter((n) => n !== file.name),
          )
        }
      />
    );
  }
  function actions() {
    const folder = typeof target === "string" ? target : "";
    const file = typeof target === "object" ? target : null;
    const title = moving.length
      ? "Move selected PDFs"
      : file
        ? file.title
        : folder || "New folder";
    return (
      <dialog ref={dialog} aria-label="File actions" className={s.modal}>
        <h2>{title}</h2>
        {!moving.length && (
          <form
            key={title}
            onSubmit={(e) => {
              e.preventDefault();
              const value = String(
                new FormData(e.currentTarget).get("name") ?? "",
              ).trim();
              close();
              if (file)
                void change({ kind: "rename", name: file.name, title: value });
              else if (folder)
                void change({ kind: "folder", path: folder, to: value });
              else void change({ kind: "create", path: value });
            }}
          >
            <label>
              {file ? "Filename" : "Folder path"}
              <input
                name="name"
                required
                maxLength={file ? 100 : 160}
                defaultValue={file?.title ?? folder}
                placeholder="Courses / Unit 1"
              />
            </label>
            <button>
              {file
                ? "Rename file"
                : folder
                  ? "Rename or move folder"
                  : "Create folder"}
            </button>
          </form>
        )}
        {(file || moving.length > 0) && (
          <form
            key={file?.name ?? "multiple"}
            onSubmit={(e) => {
              e.preventDefault();
              const to = String(new FormData(e.currentTarget).get("to") ?? "");
              close();
              void change({
                kind: "move",
                names: file ? [file.name] : moving,
                to,
              });
            }}
          >
            <label>
              Destination
              <select name="to" defaultValue={file?.folder ?? ""}>
                <option value="">My Files</option>
                {allPaths.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <button>Move here</button>
          </form>
        )}
        {file && (
          <>
            <button
              onClick={() => {
                close();
                void action(file);
              }}
            >
              Download
            </button>
            <button
              onClick={() => {
                close();
                void action(file, true);
              }}
            >
              Delete file
            </button>
          </>
        )}
        {folder && (
          <button
            onClick={() => {
              if (window.confirm("Delete this empty folder?")) {
                close();
                void change({ kind: "remove", path: folder });
              }
            }}
          >
            Delete empty folder
          </button>
        )}
        <button onClick={close}>Cancel</button>
      </dialog>
    );
  }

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
        await pruneLabels([file]);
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
      <li key={file.name} {...drag(file)}>
        {view !== "Tree" && checkbox(file)} <FileText aria-hidden />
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
        {editable && (
          <button
            aria-label={"Actions for " + file.title}
            onClick={() => open(file)}
          >
            •••
          </button>
        )}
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
  function branches(node: Directory, parent = ""): React.ReactNode {
    return (
      <>
        {Array.from(node.folders, ([name, child]) => (
          <details key={name} open={view === "Tree" || Boolean(query)}>
            <summary
              {...drop(parent + name)}
              draggable={editable}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData(folderMime, parent + name);
              }}
              onContextMenu={(e) => {
                if (editable) {
                  e.preventDefault();
                  open(parent + name);
                }
              }}
            >
              <Folder size={18} aria-hidden />
              {name}
            </summary>
            {editable && (
              <button
                onClick={() => open(parent + name)}
                aria-label={"Manage " + parent + name}
              >
                Manage folder
              </button>
            )}
            {branches(child, parent + name + "/")}
          </details>
        ))}
        {node.files.length > 0 && (
          <ul>
            {node.files.map((file) =>
              view === "Tree" ? (
                <li key={file.name} {...drag(file)}>
                  {checkbox(file)}
                  <button
                    draggable={editable}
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
      {actions()}
      {notice && <p role="status">{notice}</p>}
      {result && version === null && (
        <p>
          Folder editing unavailable. Check the library migration and refresh.
        </p>
      )}
      {result && (
        <div className={s.operations}>
          {editable && <button onClick={() => open(null)}>New folder</button>}
          {matches.length > 0 && (
            <label>
              <input
                type="checkbox"
                checked={chosen.length === matches.length}
                onChange={(e) =>
                  check(e.target.checked ? matches.map((f) => f.name) : [])
                }
              />{" "}
              Select all ({matches.length})
            </label>
          )}
          {chosen.length > 0 && (
            <>
              {editable && (
                <button
                  onClick={() =>
                    open(
                      null,
                      chosen.map((f) => f.name),
                    )
                  }
                >
                  Move selected ({chosen.length})
                </button>
              )}
              <button disabled={busy} onClick={bulkDelete}>
                Delete selected ({chosen.length})
              </button>
            </>
          )}
          {editable && view !== "List" && (
            <span {...drop("")}>Drop here to move to My Files</span>
          )}
        </div>
      )}
      {result && !result.length && !folders.length && (
        <div className={s.empty}>
          <FileText size={34} />
          <h2>No saved PDFs yet</h2>
          <p>Choose Save to My Files in PDF Studio to keep a copy here.</p>
          <Link href="/#shared-link">Import a conversation</Link>
        </div>
      )}
      {result && (result.length > 0 || folders.length > 0) && (
        <>
          <div className={studio.toolbar}>
            <label>
              <Search size={18} />
              <input
                type="search"
                placeholder="Search files and folders"
                aria-label="Search files and folders"
                value={query}
                onChange={(e) => {
                  check([]);
                  setQuery(e.target.value);
                }}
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
          {!matches.length && (view === "List" || !root.folders.size) ? (
            <p role="status">No matching files.</p>
          ) : view === "List" ? (
            <ul>{matches.map(row)}</ul>
          ) : view === "Folders" ? (
            <div className={s.grid}>{branches(root)}</div>
          ) : (
            <div className={s.tree}>
              <aside aria-label="File explorer">
                <details open>
                  <summary {...drop("")}>My Files</summary>
                  {branches(root)}
                </details>
              </aside>
              {active && (
                <article>
                  <FileText size={52} aria-hidden />
                  <ul>{row(active)}</ul>
                </article>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
