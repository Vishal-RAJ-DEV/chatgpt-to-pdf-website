import type { ImageBlock } from "@/lib/conversation/content";
import { safeSourceUrl, supportedImageSource } from "@/lib/conversation/urls";
import { descendants, parseHtmlTree, tag } from "@/lib/extractors/html-tree";
import { serializeSafeSvg } from "@/lib/extractors/chatgpt-media";
import { el } from "./dom";

function safeImageUrl(source: string | undefined, theme: "light" | "dark"): string | null {
  if (!source || !supportedImageSource(source)) return null;
  if (!/^data:image\/svg\+xml;charset=utf-8,/i.test(source)) return source;
  try {
    // Re-sanitize SVG even when model validation succeeds: an imported model
    // can bypass the HTML extractor that originally rebuilt safe media.
    const decoded = decodeURIComponent(source.slice(source.indexOf(",") + 1));
    const tree = parseHtmlTree(decoded);
    const svg = descendants(tree, (node) => tag(node) === "svg")[0];
    const sanitized = svg && serializeSafeSvg(svg);
    if (!sanitized) return null;
    // Standalone SVG images cannot inherit the surrounding document's color.
    const ink = theme === "dark" ? "#f4f4f5" : "#171717";
    const painted = sanitized.replace(/(<svg\b[^>]*?)>/, (root, attrs) =>
      /\scolor=/.test(attrs) ? root : `${attrs} color="${ink}">`);
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(painted);
  } catch {
    return null;
  }
}

const loading = new WeakMap<HTMLImageElement, Promise<void>>();

export function renderImage(document: Document, block: ImageBlock, theme: "light" | "dark" = "light"): HTMLElement {
  const figure = el(document, "figure", "media-block");
  const placeholder = () => {
    const message = el(document, "div", "media-placeholder");
    message.textContent = block.alt ? `[Image unavailable: ${block.alt}]` : "[Image could not be included]";
    return message;
  };
  const safe = safeImageUrl(block.src, theme);
  if (!safe) {
    figure.appendChild(placeholder());
  } else {
    const image = el(document, "img");
    image.alt = block.alt ?? "Conversation image";
    image.loading = "eager";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    if (block.captionHref && block.sourceType === "remote" && (block.width ?? 0) >= 500) figure.classList.add("search-illustration");
    else if (block.width && Number.isFinite(block.width)) image.style.width = `${block.width}px`;
    // Percentage-sized diagrams connect nodes positioned across the full card.
    if (safe.startsWith("data:image/svg+xml") && /^<svg\b[^>]*\swidth="100%"/.test(decodeURIComponent(safe.slice(safe.indexOf(",") + 1)))) {
      image.style.width = "100%";
    }
    const candidates = [safe, ...(block.alternateSources ?? []).map(safeSourceUrl).filter((s): s is string => !!s)];
    // Track the full sequence. An error on the first URL must not signal
    // print readiness while an alternate is still downloading.
    loading.set(image, new Promise<void>(resolve => {
      let index = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (success: boolean) => {
        globalThis.clearTimeout(timer);
        image.onload = image.onerror = null;
        if (!success) image.replaceWith(placeholder());
        resolve();
      };
      const request = () => {
        globalThis.clearTimeout(timer);
        if (index >= candidates.length) return finish(false);
        if (typeof image.decode === "function") timer = setTimeout(request, 30_000);
        image.src = candidates[index++];
      };
      image.onerror = request;
      image.onload = () => finish(true);
      request();
    }));
    figure.appendChild(image);
  }
  if (block.caption) {
    const caption = el(document, "figcaption");
    const href=block.captionHref&&safeSourceUrl(block.captionHref);
    if(href){
      const link=el(document,"a");link.href=href;link.rel="noreferrer noopener";link.textContent=block.caption;
      caption.appendChild(link);
    }else caption.textContent = block.caption;
    figure.appendChild(caption);
  }
  return figure;
}

/** Wait for image bytes and decode before handing the document to print. */
export async function waitForImages(document: Document): Promise<number> {
  const images = document.querySelectorAll<HTMLImageElement>(".media-block img");
  await Promise.all(Array.from(images, async image => {
    await loading.get(image);
    if (image.isConnected) await image.decode().catch(() => {});
  }));
  return document.querySelectorAll(".media-placeholder").length;
}
