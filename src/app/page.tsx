import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/inter";
import "@fontsource-variable/geist-mono";
import { ArrowUpRight, Cloud, FileText } from "lucide-react";
import { ImportStudio } from "@/components/import-studio";
import { SharedLinkLab } from "@/components/shared-link-lab";
import { SiteFooter } from "@/components/site-footer";
import { CobaltShell, SampleButton } from "@/components/cobalt/shell";
import { siteConfig } from "@/lib/site-config";
import s from "@/components/cobalt/studio.module.css";

export const metadata = {
  title: "ChatGPT to PDF",
  description:
    "Import a public shared link or local ChatGPT files, customize the layout and save a searchable PDF.",
};

export default function HomePage() {
  return (
    <CobaltShell>
      <main id="main-content">
        <SharedLinkLab />
        <section
          id="features"
          className={s.features}
          aria-labelledby="feature-title"
        >
          <h2 id="feature-title">Features</h2>
          <div>
            <div className={s.feature}>
              <FileText aria-hidden />
              <strong>Chat to PDF</strong>
              <span>
                Keep code, equations and diagrams together. Adjust fonts,
                margins and page size before printing.
              </span>
              <SampleButton screen="PDF Studio">
                Try a sample document
              </SampleButton>
            </div>
            <div className={s.feature} id="roadmap">
              <Cloud aria-hidden />
              <strong>Cloud storage</strong>
              <span>
                Coming soon. Explore how your saved PDFs will look in lists,
                folders and a tree. For now, save files to your device.
              </span>
              <SampleButton screen="My Files">
                Explore sample files
              </SampleButton>
            </div>
          </div>
        </section>
        <ImportStudio />
        <section id="how-it-works" className={s.guide}>
          <h2>How it works</h2>
          <ol>
            <li>
              <strong>Import</strong>In ChatGPT, choose Share and copy the
              public link. Paste it above and select Import conversation.
            </li>
            <li>
              <strong>Customize</strong>Review the messages, choose which
              replies to keep and adjust the print options.
            </li>
            <li>
              <strong>Save</strong>Open print preview, choose Print / Save as
              PDF and select Save as PDF in your browser.
            </li>
          </ol>
          <div className={s.extension}>
            <div>
              <h3>Working inside ChatGPT?</h3>
              <p>
                Export directly with the extension, or use Save for website to
                bring your print settings here.
              </p>
            </div>
            <a
              href={siteConfig.extensionRepository}
              target="_blank"
              rel="noopener noreferrer"
            >
              View extension <ArrowUpRight />
            </a>
          </div>
          <h2>Questions</h2>
          <details>
            <summary>Do I need an account?</summary>You can import and print
            without signing in. The website remembers your print settings on
            this device.
          </details>
          <details>
            <summary>What happens to my chat?</summary>Public shared-link import
            sends the link to the import service. Local files and pasted text
            stay in your browser. Opening print preview may contact image hosts.
          </details>
          <details>
            <summary>What if a link doesn’t work?</summary>Check that the link
            opens publicly. You can also import an extension file, a ChatGPT
            export or a local capture.
          </details>
          <a href="#shared-link">Back to the converter ↑</a>
        </section>
      </main>
      <SiteFooter />
    </CobaltShell>
  );
}
