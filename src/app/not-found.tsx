import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import s from "@/components/cobalt/studio.module.css";

export default function NotFound() {
  return (
    <div className={s.root} data-theme="System">
      <main id="main-content" className="mx-auto flex min-h-[75vh] max-w-3xl flex-col items-center justify-center px-6 py-24 text-center">
        <small>Chat to PDF · 404</small>
        <h1 className="mt-4">Page not found</h1>
        <p className="mt-4">Check the address or return to the converter.</p>
        <Link href="/" className={`mt-8 ${s.primary}`}>Return home</Link>
      </main>
      <SiteFooter />
    </div>
  );
}
