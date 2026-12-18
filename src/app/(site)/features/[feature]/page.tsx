import { ArrowUpRight } from "lucide-react";
import { featureNames, features } from "@/components/cobalt/features";
import Link from "next/link";
import s from "@/components/cobalt/studio.module.css";

export const dynamicParams = false;
type Feature = keyof typeof features | "how-it-works";
type Props = { params: Promise<{ feature: Feature }> };
export function generateStaticParams() {
  return [...featureNames, "how-it-works"].map((feature) => ({ feature }));
}
export async function generateMetadata({ params }: Props) {
  const { feature } = await params;
  return {
    title: feature === "how-it-works" ? "How it works" : features[feature][0],
  };
}

// Interactive tools live in the persistent layout to preserve an open document.
export default async function FeaturePage({ params }: Props) {
  const { feature } = await params;
  if (feature !== "how-it-works") return null;
  return (
    <section id="how-it-works" className={s.guide}>
      <h1>How it works</h1>
      <ol>
        <li>
          <strong>Import</strong>In ChatGPT, choose Share and copy the public
          link. Paste it on the home page and select Import conversation.
        </li>
        <li>
          <strong>Customize</strong>Review the messages, choose which replies to
          keep and adjust the print options.
        </li>
        <li>
          <strong>Save</strong>Open print preview, choose Print / Save as PDF
          and select Save as PDF in your browser.
        </li>
      </ol>
      <div className={s.extension}>
        <div>
          <h3>Working inside ChatGPT?</h3>
          <p>
            Export directly with the extension, or use Save for website to bring
            your print settings here.
          </p>
        </div>
        <Link href="/features/import">Import extension file <ArrowUpRight/></Link>
      </div>
      <h2>Questions</h2>
      <details>
        <summary>Do I need an account?</summary>You can import and print without
        signing in. The website remembers your print settings on this device.
      </details>
      <details>
        <summary>What happens to my chat?</summary>Public shared-link import
        sends the link to the import service. Local files and pasted text stay
        in your browser. Opening print preview may contact image hosts.
      </details>
      <details>
        <summary>What if a link doesn’t work?</summary>Check that the link opens
        publicly. You can also import an extension file, a ChatGPT export or a
        local capture.
      </details>
      <Link href="/#shared-link">Back to the converter ↑</Link>
    </section>
  );
}
