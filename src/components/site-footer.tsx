import Link from "next/link";
import { siteConfig } from "@/lib/site-config";
import s from "./cobalt/studio.module.css";

export function SiteFooter() {
  return (
    <footer className={s.footer}>
      <span>
        Chat to PDF · Independent project, not affiliated with OpenAI.
      </span>
      <nav aria-label="More information">
        <Link href="/privacy">Privacy</Link>
        <a href={siteConfig.websiteRepository}>GitHub</a>
        <Link href="/api/health">API status</Link>
      </nav>
    </footer>
  );
}
