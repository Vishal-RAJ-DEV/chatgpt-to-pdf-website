export const features = {
  "chatgpt-to-pdf": [
    "ChatGPT to PDF",
    "Turn a public conversation link into a searchable PDF.",
  ],
  "pdf-studio": [
    "PDF Studio",
    "Adjust fonts, margins and themes in a live preview.",
  ],
  "cloud-storage": [
    "Cloud storage",
    "Save private PDFs to My Files and download them on any device.",
  ],
  import: [
    "Import a file",
    "Open a ChatGPT export, extension file, Markdown or text file.",
  ],
  "text-to-pdf": [
    "Text to PDF",
    "Paste text or Markdown and format it as a conversation.",
  ],
  html: [
    "Import saved HTML",
    "Extract messages from the source of a saved ChatGPT page.",
  ],
} as const;

export const featureNames = Object.keys(features) as (keyof typeof features)[];
