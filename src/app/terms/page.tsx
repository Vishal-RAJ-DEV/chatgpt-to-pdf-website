import Link from "next/link";
export const metadata = { title: "Terms of use" };
export default function Terms() {
  return (
    <main id="main-content" className="mx-auto max-w-3xl space-y-6 px-6 py-16">
      <h1 className="text-3xl font-semibold">Terms of use</h1>
      <p>
        Only import and store conversations you have permission to use. Share
        links must be public. Never submit login cookies or account credentials
        to the importer.
      </p>
      <p>
        Review the preview and any missing content warnings before relying on a
        PDF. Share availability and external illustrations can change. Keep a
        downloaded copy of important files.
      </p>
      <p>
        Cloud storage is optional and subject to file size, usage and request
        limits. Do not automate bulk imports or interfere with other accounts.
        You can delete saved PDFs in My Files.
      </p>
      <p>
        <Link className="underline" href="/privacy">
          Privacy
        </Link>{" "}
        ·{" "}
        <Link className="underline" href="/">
          Home
        </Link>
      </p>
    </main>
  );
}
