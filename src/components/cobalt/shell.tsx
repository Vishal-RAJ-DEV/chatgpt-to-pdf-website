"use client";

import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowUpRight, FileText, Monitor, Moon, Sun, X } from "lucide-react";
import dynamic from "next/dynamic";
import { siteConfig } from "@/lib/site-config";
import s from "./studio.module.css";

const Files = dynamic(() => import("./workspaces").then((m) => m.Files));
const Studio = dynamic(() => import("./workspaces").then((m) => m.Studio));

type Screen = "Home" | "PDF Studio" | "My Files";
type Panel = "Log in" | "Sign up" | "Save to My Files";
const themes = { System: Monitor, Light: Sun, Dark: Moon };

function Access({
  panel,
  open,
}: {
  panel: Panel;
  open: (panel: Panel) => void;
}) {
  const signup = panel === "Sign up";
  return (
    <>
      <h2 id="panel-title">{panel}</h2>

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

      <small>Design preview only. No files or credentials are collected.</small>
    </>
  );
}

const Navigation = createContext<(screen: Screen) => void>(() => {});
export function SampleButton({
  screen,
  children,
}: {
  screen: Exclude<Screen, "Home">;
  children: ReactNode;
}) {
  const navigate = useContext(Navigation);
  return (
    <button onClick={() => navigate(screen)}>
      {children}
      <ArrowUpRight size={18} />
    </button>
  );
}

type Source = "shared" | "local";
export const ImportSource = createContext<{
  active: Source;
  activate: (source: Source) => void;
}>({ active: "shared", activate: () => {} });

export function CobaltShell({ children }: { children: ReactNode }) {
  const [active, activate] = useState<Source>("shared");
  const [screen, setScreen] = useState<Screen>("Home");
  const [theme, setTheme] = useState<keyof typeof themes>("System");
  const [panel, setPanel] = useState<Panel>("Log in");
  const dialog = useRef<HTMLDialogElement>(null);
  const ThemeIcon = themes[theme];

  function navigate(next: Screen) {
    setScreen(next);
    document.getElementById("page-start")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function open(next: Panel) {
    setPanel(next);
    if (!dialog.current?.open) dialog.current?.showModal();
  }

  return (
    <div className={s.root} data-theme={theme}>
      <header className={s.header}>
        <nav aria-label="Main navigation">
          <button className={s.brand} onClick={() => navigate("Home")}>
            <FileText fill="white" stroke="var(--hero)" aria-hidden /> Chat to
            PDF
          </button>
          <div className={s.tabs}>
            {screen === "Home" ? (
              <>
                <a href="#features">Features</a>
                <a href="#how-it-works">How it works</a>
              </>
            ) : (
              (["Home", "PDF Studio", "My Files"] as const).map((name) => (
                <button
                  key={name}
                  aria-current={screen === name ? "page" : undefined}
                  onClick={() => navigate(name)}
                >
                  {name}
                </button>
              ))
            )}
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

            {screen === "Home" ? (
              <a
                href={siteConfig.extensionRepository}
                target="_blank"
                rel="noopener noreferrer"
                className={s.signup}
              >
                Extension <ArrowUpRight size={16} />
              </a>
            ) : (
              <button className={s.signup} onClick={() => navigate("Home")}>
                Exit demo
              </button>
            )}
          </div>
        </nav>
      </header>
      <div id="page-start" tabIndex={-1}>
        <Navigation.Provider value={navigate}>
          <ImportSource.Provider value={{ active, activate }}>
            <div hidden={screen !== "Home"}>{children}</div>
          </ImportSource.Provider>
        </Navigation.Provider>
        {screen !== "Home" && (
          <main id="sample-content">
            {screen === "PDF Studio" ? (
              <Studio onSave={() => open("Save to My Files")} />
            ) : (
              <Files />
            )}
          </main>
        )}
      </div>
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
