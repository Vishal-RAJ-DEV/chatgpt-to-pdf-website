import type { ConversationData } from "@/lib/conversation/conversation";
import type { ExportPreferences } from "@/lib/conversation/preferences";
import { preparePrintPayload } from "@/lib/pdf/print-job";
import { renderConversation } from "@/lib/pdf/conversation-renderer";
import { buildPrintStyles } from "@/lib/pdf/print-styles";
import { renderMermaidDiagrams } from "@/lib/pdf/mermaid-renderer";

// Strip online images before the renderer assigns img.src. This also covers
// nested lists, inline table images and alternate sources on embedded media.
function deferOnlineImages(node: unknown): void {
  if (!node || typeof node !== "object") return;
  const item = node as Record<string, unknown>;
  if (item.type === "image") {
    delete item.alternateSources;
    if (typeof item.src === "string" && !item.src.startsWith("data:")) {
      delete item.src;
      item.alt = "Online image · loads in print preview";
    }
    return;
  }
  Object.values(item).forEach(deferOnlineImages);
}

export function paintPaper(
  paper: HTMLElement,
  conversation: ConversationData,
  preferences: ExportPreferences,
) {
  const doc = paper.ownerDocument;
  // Validate at the same boundary as the final print job. Keep the original
  // conversation intact for print, even when the user changes message filters.
  const payload = preparePrintPayload(conversation, preferences);
  const copy = structuredClone(payload.conversation);
  deferOnlineImages(copy.messages);
  const style = doc.createElement("style");
  style.textContent =
    buildPrintStyles(payload.preferences) +
    `
    html, body { background: transparent; }
    .skip-link, nextjs-portal { display: none; }
    .export-document {
      width: 100%; min-height: var(--pdf-page-height); margin: 0;
      padding: var(--pdf-margin-top) var(--pdf-margin-right) var(--pdf-margin-bottom) var(--pdf-margin-left);
      box-shadow: none;
    }
    .table-shell, .code-block { overflow-x: auto; }
    .message:last-child { margin-bottom: 0; }
  `;
  const article = renderConversation(doc, copy, payload.preferences);
  // Keep links inert in the embedded document. Printed links stay interactive.
  article.querySelectorAll("a").forEach((link) => link.removeAttribute("href"));
  paper.replaceChildren(style, article);
  return renderMermaidDiagrams(article, payload.preferences.pdfTheme);
}
