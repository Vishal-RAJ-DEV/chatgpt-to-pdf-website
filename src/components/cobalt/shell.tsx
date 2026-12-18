"use client";
import { CloudSession } from "../cloud/session";
import { useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, FileText, Monitor, Moon, Sun } from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { SiteFooter } from "../site-footer";
import { Account } from "./account";
import { siteConfig } from "@/lib/site-config";
import { SharedLinkLab } from "../shared-link-lab";
import s from "./studio.module.css";

const Library = dynamic(() =>
  import("../cloud/library").then((m) => m.Library),
);
const Files = dynamic(() => import("./workspaces").then((m) => m.Files));
const Studio = dynamic(() => import("./workspaces").then((m) => m.Studio), {
  ssr: false,
});
const ImportStudio = dynamic(() =>
  import("../import-studio").then((m) => m.ImportStudio),
);
const themes = { System: Monitor, Light: Sun, Dark: Moon };
const links = [
  ["/#features", "Features"],
  ["/features/pdf-studio", "PDF Studio"],
  ["/features/cloud-storage", "My Files"],
  ["/features/how-it-works", "How it works"],
];

type Tool = "shared" | "html" | "file" | "text";
function currentTool(path: string): Tool | null {
  switch (path) {
    case "/":
    case "/features/chatgpt-to-pdf":
      return "shared";
    case "/features/import":
      return "file";
    case "/features/text-to-pdf":
      return "text";
    case "/features/html":
      return "html";
    default:
      return null;
  }
}

export function CobaltShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [userId, setUserId] = useState<string | null>(null);
  const login = useRef<HTMLButtonElement>(null);
  const [theme, setTheme] = useState<keyof typeof themes>("System");
  const ThemeIcon = themes[theme];
  const current = currentTool(path);
  // Only keep one import in memory. Visiting the guide or library never resets it.
  const [previous, setPrevious] = useState(current);
  const [ready, setReady] = useState(false);
  if (current && current !== previous) {
    setPrevious(current);
    setReady(false);
  }
  const tool = current ?? previous;
  const studio = path === "/features/pdf-studio";
  const resume = studio && ready;
  return (
    <div className={s.root} data-theme={theme}>
      <header className={s.header}>
        <nav aria-label="Main navigation">
          <Link className={s.brand} href="/" aria-label="Chat to PDF">
            <FileText fill="white" stroke="var(--hero)" aria-hidden />
            Chat to PDF
          </Link>
          <div className={s.tabs}>
            {links.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                aria-current={path === href ? "page" : undefined}
              >
                {label}
              </Link>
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

            <Account onUser={setUserId} trigger={login} />
            <a
              href={siteConfig.extensionRepository}
              target="_blank"
              rel="noopener noreferrer"
              className={s.signup}
            >
              Extension <ArrowUpRight size={16} />
            </a>
          </div>
        </nav>
      </header>
      <CloudSession.Provider
        value={{ userId, login: () => login.current?.click() }}
      >
        <main id="main-content">
          <div
            hidden={!current && !resume}
            key={tool}
            className={resume ? s.resume : undefined}
          >
            {tool === "shared" || tool === "html" ? (
              <SharedLinkLab htmlOnly={tool === "html"} onReady={setReady} />
            ) : tool ? (
              <ImportStudio textOnly={tool === "text"} onReady={setReady} />
            ) : null}
          </div>
          {studio && !ready && <Studio />}
          {path === "/features/cloud-storage" &&
            (userId ? <Library key={userId} userId={userId} /> : <Files />)}
          {children}
        </main>
      </CloudSession.Provider>
      <SiteFooter />
    </div>
  );
}
