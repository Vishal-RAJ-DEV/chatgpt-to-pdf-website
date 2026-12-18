import { useState } from "react";
import {
  Cloud,
  FileText,
  Folder,
  FolderTree,
  LayoutGrid,
  List,
  Search,
} from "lucide-react";
import s from "./studio.module.css";

export function Studio({ onSave }: { onSave: () => void }) {
  const [size, setSize] = useState(16);
  const [paper, setPaper] = useState("Light");
  const [prompt, setPrompt] = useState(true);
  return (
    <section className={s.workspace}>
      <aside>
        <small>Sample conversation</small>
        <h1>PDF Studio</h1>
        <label>
          Page theme
          <select value={paper} onChange={(e) => setPaper(e.target.value)}>
            <option>Light</option>
            <option>Dark</option>
          </select>
        </label>
        <label>
          Body size · {size} px
          <input
            type="range"
            min="13"
            max="22"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={prompt}
            onChange={(e) => setPrompt(e.target.checked)}
          />{" "}
          Include my prompts
        </label>
        <button className={s.primary} onClick={onSave}>
          <Cloud /> Save to My Files
        </button>
      </aside>
      <div className={s.desk}>
        <article
          className={s.paper}
          data-paper={paper}
          style={{ fontSize: size }}
        >
          <small>Machine learning / 01</small>
          <h2>Decision trees</h2>
          {prompt && <blockquote>How does a decision tree work?</blockquote>}
          <p>
            A decision tree asks one question at a time. Each answer leads to
            another question or a prediction.
          </p>
          <svg
            viewBox="0 0 400 155"
            role="img"
            aria-label="If the soil is dry, water the plant. Otherwise, wait."
          >
            <path
              d="M200 40v38H90v35m110-35h110v35"
              stroke="currentColor"
              fill="none"
              strokeWidth="2"
            />
            <rect x="102" y="4" width="196" height="44" rx="6" fill="#153ad1" />
            <rect
              x="20"
              y="110"
              width="140"
              height="40"
              rx="6"
              fill="#def851"
            />
            <rect
              x="240"
              y="110"
              width="140"
              height="40"
              rx="6"
              fill="#dde6ff"
            />
            <g
              fontFamily="Inter Variable, sans-serif"
              fontSize="15"
              textAnchor="middle"
            >
              <text x="200" y="31" fill="white">
                Is the soil dry?
              </text>
              <text x="90" y="68" fill="currentColor">
                Yes
              </text>
              <text x="310" y="68" fill="currentColor">
                No
              </text>
              <text x="90" y="135">
                Water the plant
              </text>
              <text x="310" y="135">
                Wait
              </text>
            </g>
          </svg>
          <h3>How to read the tree</h3>
          <p>
            Start at the root and follow the branch that matches your answer.
            The final node is called a leaf.
          </p>
        </article>
      </div>
    </section>
  );
}

const documents = [
  {
    name: "Decision trees.pdf",
    folder: "Machine learning",
    date: "Dec 12",
    size: "4.5 MB",
  },
  {
    name: "Neural networks.pdf",
    folder: "Machine learning",
    date: "Dec 10",
    size: "2.1 MB",
  },
  {
    name: "Operating systems.pdf",
    folder: "Computer science",
    date: "Dec 08",
    size: "1.8 MB",
  },
];
const views = { List, Folders: LayoutGrid, Tree: FolderTree };

export function Files() {
  const [view, setView] = useState<keyof typeof views>("List");
  const [selected, setSelected] = useState(documents[0]);
  const [query, setQuery] = useState("");
  const matches = documents.filter((file) =>
    [file.name, file.folder].some((field) =>
      field.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const folders = Array.from(new Set(matches.map((file) => file.folder)));

  const active = matches.includes(selected) ? selected : matches[0];

  function rows(folder?: string) {
    return matches
      .filter((file) => !folder || file.folder === folder)
      .map((file) => (
        <li key={file.name}>
          <FileText aria-hidden />
          <span>{file.name}</span>
          <span>{file.date}</span>
          <span>{file.size}</span>
        </li>
      ));
  }

  return (
    <section className={s.library}>
      <small>Sample library</small>
      <h1>My Files</h1>
      <div className={s.toolbar}>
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
        <ul>{rows()}</ul>
      ) : view === "Folders" ? (
        <div className={s.grid}>
          {folders.map((folder) => (
            <details key={folder} open={Boolean(query)}>
              <summary>
                <Folder aria-hidden />
                {folder}
              </summary>
              <ul>{rows(folder)}</ul>
            </details>
          ))}
        </div>
      ) : (
        <div className={s.tree}>
          <aside aria-label="Explorer">
            <small>Explorer</small>
            <details open>
              <summary>
                <Folder aria-hidden />
                Study notes
              </summary>
              {folders.map((folder) => (
                <details key={folder} open>
                  <summary>
                    <Folder aria-hidden />
                    {folder}
                  </summary>
                  <ul>
                    {matches
                      .filter((file) => file.folder === folder)
                      .map((file) => (
                        <li key={file.name}>
                          <button
                            aria-pressed={file === active}
                            onClick={() => setSelected(file)}
                          >
                            <FileText size={17} />
                            <span>{file.name}</span>
                          </button>
                        </li>
                      ))}
                  </ul>
                </details>
              ))}
            </details>
          </aside>
          <article aria-live="polite">
            <FileText size={56} strokeWidth={1.35} />
            <h2>{active.name}</h2>
            <p>{active.folder}</p>
            <small>
              {active.date} · {active.size}
            </small>
          </article>
        </div>
      )}
    </section>
  );
}
