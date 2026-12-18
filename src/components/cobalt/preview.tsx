"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Clipboard,
  Cloud,
  FileText,
  FileUp,
  Link2,
  Monitor,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { Files, Studio } from "./workspaces";
import s from "./studio.module.css";

type Screen = "Home" | "PDF Studio" | "My Files";
type Panel =
  "Log in" | "Sign up" | "Upload file" | "Paste text" | "Save to My Files";
const themes = { System: Monitor, Light: Sun, Dark: Moon };

function Mark() {
  return (
    <svg viewBox="0 0 156 116" aria-hidden="true" className={s.mark}>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinejoin="round"
      >
        <path d="M64 35V16q0-10 10-10h37l30 30v62q0 10-10 10H74q-10 0-10-10v-8M111 6v30h30" />
        <path d="M72 57h22q12 0 12 12v29L90 87H57q-12 0-12-12v-6" />
        <path d="M9 79V43q0-11 12-11h40q12 0 12 11v13q0 11-12 11H26Z" />
      </g>
      <path
        stroke="var(--acid)"
        strokeWidth="5"
        d="M142 1v25m-11-19 22 13m-22 0 22-13"
      />
    </svg>
  );
}

function Access({
  panel,
  open,
}: {
  panel: Panel;
  open: (panel: Panel) => void;
}) {
  const signup = panel === "Sign up";
  const account = signup || panel === "Log in" || panel === "Save to My Files";
  return (
    <>
      <h2 id="panel-title">{panel}</h2>
      {account ? (
        <>
          <p>
            {panel === "Save to My Files"
              ? "Log in to save a private copy across devices."
              : "Keep all your PDFs in one place."}
          </p>
          <fieldset disabled>
            <button>Continue with Google</button>
            <label>
              Email
              <input type="email" placeholder="you@example.com" />
            </label>
            <label>
              Password
              <input type="password" placeholder="••••••••" />
            </label>
            <button className={s.primary}>
              {signup ? "Create account" : "Log in"}
            </button>
          </fieldset>
          <button onClick={() => open(signup ? "Log in" : "Sign up")}>
            {signup ? "Already registered? Log in" : "New here? Sign up"}
          </button>
        </>
      ) : (
        <p>
          {panel === "Upload file"
            ? "Choose a ChatGPT export, a saved conversation or a text file."
            : "Paste a conversation as plain text or Markdown."}
        </p>
      )}
      <small>Design preview only. No files or credentials are collected.</small>
    </>
  );
}

function Feature({
  icon,
  title,
  children,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className={s.feature} onClick={onClick}>
      {icon}
      <strong>
        {title} <ArrowUpRight />
      </strong>
      <span>{children}</span>
    </button>
  );
}

export default function CobaltPreview() {
  const [screen, setScreen] = useState<Screen>("Home");
  const [theme, setTheme] = useState<keyof typeof themes>("System");
  const [panel, setPanel] = useState<Panel>("Log in");
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const ThemeIcon = themes[theme];

  function navigate(next: Screen) {
    setScreen(next);
    main.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function open(next: Panel) {
    setPanel(next);
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  return (
    <div className={s.root} data-theme={theme}>
      <header className={s.header}>
        <nav aria-label="Preview">
          <button className={s.brand} onClick={() => navigate("Home")}>
            <FileText fill="white" stroke="var(--hero)" aria-hidden /> Chat to
            PDF
          </button>
          <div className={s.tabs}>
            {(["Home", "PDF Studio", "My Files"] as const).map((name) => (
              <button
                key={name}
                aria-current={screen === name ? "page" : undefined}
                onClick={() => navigate(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className={s.actions}>
            <label className={s.theme} title={theme + " theme"}>
              <ThemeIcon size={20} />
              <select
                aria-label="Website theme"
                value={theme}
                onChange={(e) =>
                  setTheme(e.target.value as keyof typeof themes)
                }
              >
                {Object.keys(themes).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <button onClick={() => open("Log in")}>Log in</button>
            <button className={s.signup} onClick={() => open("Sign up")}>
              Sign up
            </button>
          </div>
        </nav>
      </header>
      <main id="main-content" ref={main} tabIndex={-1}>
        {screen === "Home" && (
          <>
            <section className={s.hero}>
              <Mark />
              <h1>
                ChatGPT to PDF<span>.</span>
              </h1>
              <p>Turn a shared conversation into a printable document.</p>
              <div className={s.bar}>
                <Link2 aria-hidden />
                <input
                  aria-label="Example shared link"
                  readOnly
                  placeholder="Paste a ChatGPT share link"
                />
                <button
                  className={s.primary}
                  onClick={() => navigate("PDF Studio")}
                >
                  Import conversation <ArrowUpRight />
                </button>
              </div>
              <div className={s.secondary}>
                <button onClick={() => open("Upload file")}>
                  <FileUp /> Upload file
                </button>
                <button onClick={() => open("Paste text")}>
                  <Clipboard /> Paste text
                </button>
              </div>
              <small>Design preview · Import opens a sample conversation</small>
            </section>
            <section className={s.features} aria-label="Features">
              <h2>Features</h2>
              <div>
                <Feature
                  title="Chat to PDF"
                  icon={<FileText />}
                  onClick={() => navigate("PDF Studio")}
                >
                  Preview your notes with equations, diagrams and code in place.
                </Feature>
                <Feature
                  title="Cloud storage"
                  icon={<Cloud />}
                  onClick={() => navigate("My Files")}
                >
                  Explore a sample library of saved PDFs and folders.
                </Feature>
              </div>
            </section>
          </>
        )}
        {screen === "PDF Studio" && (
          <Studio onSave={() => open("Save to My Files")} />
        )}
        {screen === "My Files" && <Files />}
      </main>
      <dialog ref={dialog} className={s.dialog} aria-labelledby="panel-title">
        <button
          className={s.close}
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <Access panel={panel} open={open} />
      </dialog>
    </div>
  );
}
