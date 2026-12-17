import type { ContentBlock, InlineNode } from "@/lib/conversation/content";
import type { ConversationData } from "@/lib/conversation/conversation";

export function countExternalImages(conversation: ConversationData): number {
  function count(node: ContentBlock | InlineNode): number {
    switch (node.type) {
      case "image": return /^https?:/i.test(node.src ?? "") ? 1 : 0;
      case "layout":
      case "blockquote": return total(node.blocks);
      case "ordered-list":
      case "unordered-list": return node.items.reduce((sum, item) => sum + total(item.blocks), 0);
      case "heading":
      case "paragraph":
      case "link": return total(node.children);
      case "table": return node.rows.reduce((sum, row) =>
        sum + row.cells.reduce((n, cell) => n + total(cell.children), 0), 0);
      default: return 0;
    }
  }
  function total(nodes: (ContentBlock | InlineNode)[]) {
    return nodes.reduce((sum, item) => sum + count(item), 0);
  }
  return conversation.messages.reduce((sum, message) => sum + total(message.blocks), 0);
}
