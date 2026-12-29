// The inline studio inherits the print route's KaTeX fonts. Its document
// stays separate from the app shell, and has no URL or storage payload.
export default function StudioPaper() {
  return <div id="studio-paper" />;
}
