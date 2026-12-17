import { chromium, type Browser } from "playwright-core";
import { validateChatGPTShareLink } from "@/lib/security/shared-link";
import { SharedImportError, extractSharedConversation } from "./shared-page-import";

let active = 0;

async function launchBrowser(): Promise<Browser> {
  const executablePath = process.env.SHARED_LINK_CHROMIUM_PATH?.trim();
  const channels = executablePath ? [undefined] : ["chrome", "msedge", undefined];
  for (const channel of channels) {
    try {
      return await chromium.launch({
        executablePath, channel, timeout: 6000,
        ...(process.env.SHARED_LINK_PROXY ? { proxy: { server: process.env.SHARED_LINK_PROXY } } : {}),
      });
    } catch {
      // Try another installed browser without reporting local paths to clients.
    }
  }
  throw new SharedImportError("BROWSER_UNAVAILABLE", "Install Chrome or Edge on the import server, or run npx playwright install chromium.", 503);
}

/** One fresh browser per preview. Only the public HTML document is needed. */
export async function importBrowserShare(input: string) {
  const checked = validateChatGPTShareLink(input);
  if (!checked.ok) throw new SharedImportError(checked.code, checked.message, 400);
  if (active >= 2) throw new SharedImportError("IMPORT_BUSY", "Two imports are already running. Try again shortly.", 503);
  active++;
  let browser: Browser | undefined;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({
      javaScriptEnabled: false, serviceWorkers: "block", acceptDownloads: false,
    });
    const url = checked.canonicalUrl;
    // Intercept before each request, including redirect hops. No external
    // subresources, scripts, sign-in pages or subsequent navigations.
    const session = await page.context().newCDPSession(page);
    let sent = false;
    session.on("Fetch.requestPaused", event => {
      const allowed = !sent && event.resourceType === "Document"
        && event.request.method === "GET" && event.request.url === url;
      const requestId = event.requestId;
      if (allowed) sent = true;
      const action = allowed ? session.send("Fetch.continueRequest", { requestId })
        : session.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      void action.catch(() => { /* Page closed while an event was in flight. */ });
    });
    await session.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    if (!response?.ok() || response.url() !== url || !response.headers()["content-type"]?.includes("text/html")) {
      throw new SharedImportError("SHARE_UNAVAILABLE", "The browser could not load a public conversation page.", 502);
    }
    if (Number(response.headers()["content-length"]) > 8_000_000) {
      throw new SharedImportError("SHARE_TOO_LARGE", "The shared page exceeds 8 MB.");
    }
    const html = await response.text();
    return { ...extractSharedConversation(html, url), canonicalUrl: url };
  } catch (error) {
    if (error instanceof SharedImportError) throw error;
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new SharedImportError("UPSTREAM_TIMEOUT", "The browser timed out loading the shared page.", 504);
    }
    throw new SharedImportError("SHARE_UNAVAILABLE", "The browser could not retrieve this public share.", 502);
  } finally {
    await browser?.close().catch(() => {});
    active--;
  }
}
