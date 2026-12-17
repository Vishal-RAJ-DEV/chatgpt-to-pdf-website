import type { ContentBlock } from "@/lib/conversation/content";
import { parseConversationDocument } from "@/lib/conversation/validation";
import { normalizeExportPreferences } from "@/lib/conversation/export-settings";

// The extension renders computed color functions on layout panels. It
// ignores hex overrides, which the website otherwise paints as extra fills.
function matchExtensionPanels(block: ContentBlock): void {
  if (block.type === "layout") {
    if (block.sourceBackground?.startsWith("#")) delete block.sourceBackground;
    if (block.sourceBorder?.startsWith("#")) delete block.sourceBorder;
  }
  if (block.type === "layout" || block.type === "blockquote") {
    block.blocks.forEach(matchExtensionPanels);
  } else if (block.type === "ordered-list" || block.type === "unordered-list") {
    for (const item of block.items) item.blocks.forEach(matchExtensionPanels);
  }
}

/** Import only structured data. Never execute markup or inherit network permissions. */
export function importExtensionDocument(source: string) {
  let input: unknown;
  try {
    input = JSON.parse(source);
  } catch {
    throw new Error("This extension file is not readable JSON. Save it again from the print preview.");
  }
  const result = parseConversationDocument(input);
  if (!result.ok) throw new Error("Invalid extension document. " + result.issues[0].message);
  for (const message of result.data.conversation.messages) message.blocks.forEach(matchExtensionPanels);
  const settings = normalizeExportPreferences((input as Record<string, unknown>).preferences);
  return {
    conversation: result.data.conversation,
    preferences: settings.data.excludeUserMessages
      ? { ...settings.data, messageFilter: "assistant" as const, excludeUserMessages: false }
      : settings.data,
    warnings: [...result.warnings, ...settings.warnings],
  };
}
