import Link from "next/link";
import { siteConfig } from "@/lib/site-config";
import s from "./cobalt/studio.module.css";

export function SiteFooter() {
  return (
    <footer className={s.footer}>
      <span>
        Chat to PDF · Independent project, not affiliated with OpenAI.
      </span>
      <div>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <a href={siteConfig.websiteRepository}>GitHub</a>
        <Link prefetch={false} href="/api/health">API status</Link>
      </div>
    </footer>
  );
}
