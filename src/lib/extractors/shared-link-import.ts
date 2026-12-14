import { validateChatGPTShareLink } from "@/lib/security/shared-link";
import { extractSharedConversation, SharedImportError } from "./shared-page-import";

export { extractSharedConversation, SharedImportError } from "./shared-page-import";

const MAX_BYTES = 8_000_000;

/** Fetch only a canonical public share. Never forward credentials or follow redirects.
 * This server helper is available only when the deployment explicitly enables it.
 */
export async function retrieveSharedConversation(input: unknown, fetcher: typeof fetch = fetch) {
  const checked = validateChatGPTShareLink(input);
  if (!checked.ok) throw new SharedImportError(checked.code, checked.message);
  try {
    const response = await fetcher(checked.canonicalUrl, {
      redirect: "manual",
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(15_000),
      headers: { Accept: "text/html" },
    });

    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404 || response.status === 410) {
        throw new SharedImportError(
          "SHARE_NOT_FOUND",
          "This shared conversation was not found. It may have been deleted or unshared.",
          response.status,
        );
      }
      if (response.status === 503 || response.status >= 500) {
        throw new SharedImportError(
          "UPSTREAM_UNAVAILABLE",
          "ChatGPT returned an upstream error for this share. The website did not receive the transcript; try browser capture or a ChatGPT data export.",
          502,
        );
      }
      throw new SharedImportError(
        "SHARE_UNAVAILABLE",
        "ChatGPT could not serve this share to the website. Open it in ChatGPT and use browser capture or file import below.",
        502,
      );
    }

    if (!response.headers.get("content-type")?.toLowerCase().includes("text/html")) {
      await response.body?.cancel();
      throw new SharedImportError("UNEXPECTED_RESPONSE", "ChatGPT did not return a conversation page.", 502);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new SharedImportError("EMPTY_RESPONSE", "ChatGPT returned an empty conversation page.", 502);

    let size = 0;
    let html = "";
    const decoder = new TextDecoder();
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new SharedImportError(
          "SHARE_TOO_LARGE",
          "This share exceeds the 8 MB retrieval limit. Use browser capture or import a ChatGPT JSON export instead.",
          413,
        );
      }
      html += decoder.decode(part.value, { stream: true });
    }
    html += decoder.decode();

    return {
      ...extractSharedConversation(html, checked.canonicalUrl),
      canonicalUrl: checked.canonicalUrl,
    };
  } catch (error) {
    if (error instanceof SharedImportError) throw error;
    if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new SharedImportError(
        "UPSTREAM_TIMEOUT",
        "ChatGPT did not return the shared page before the 15-second request limit. Retry once or use browser capture.",
        504,
      );
    }
    throw new SharedImportError(
      "IMPORT_FAILED",
      "The shared conversation could not be imported. Try browser capture or ChatGPT data export instead.",
      502,
    );
  }
}
