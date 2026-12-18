import { PdfExportControls } from "../pdf-export-controls";
import { importPastedContent } from "@/lib/import/pasted-content";
import { CloudSession } from "../cloud/session";
import { useContext, useState } from "react";
import {
  FileText,
  Folder,
  FolderTree,
  LayoutGrid,
  List,
  Search,
} from "lucide-react";
import s from "./studio.module.css";

export function Studio() {
  const [sample] = useState(() => {
    const { conversation } = importPastedContent(
      `User:
How does a decision tree work?

Assistant:
## Decision trees

A decision tree asks one question at a time. Each answer leads to another question or a prediction.

### Example: watering a plant

| Soil | Next step |
| --- | --- |
| Dry | Water the plant |
| Moist | Wait and check tomorrow |

User:
What does that look like in code?

Assistant:
` +
        "\n```python\ndef next_step(soil):\n    return 'Water' if soil == 'dry' else 'Wait'\n```",
      "markdown",
    );
    return {
      ...conversation,
      title: "Sample conversation · Decision trees",
      possiblyPartial: false,
    };
  });
  return (
    <div className={s.sample}>
      <PdfExportControls conversation={sample} autoFocus={false} />
    </div>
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
  const { login } = useContext(CloudSession);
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
      <small>Sample library · Log in to see your private PDFs</small>
      <h1>My Files</h1>
      <button type="button" onClick={login}>
        Log in to My Files
      </button>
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
