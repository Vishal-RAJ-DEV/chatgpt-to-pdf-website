import { chromium, type Browser } from "playwright-core";
import { validateChatGPTShareLink } from "@/lib/security/shared-link";
import { SharedImportError, extractSharedConversation, importMobilePayload } from "./shared-page-import";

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

/** Retry transient server errors once. Never repeat denied or missing shares. */
export async function readPublicPage<T>(request: () => Promise<{ status: number; read: () => Promise<T> }>,
  pause = () => new Promise<void>(resolve => setTimeout(resolve, 1200))): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { status, read } = await request();
    if (status === 404 || status === 410) {
      throw new SharedImportError("SHARE_NOT_FOUND", "This share is no longer available.", status);
    }
    try {
      if (status >= 500) {
        throw new SharedImportError("UPSTREAM_UNAVAILABLE", `ChatGPT returned HTTP ${status} without a transcript.`, 502);
      }
      if (status !== 200) throw new SharedImportError("SHARE_UNAVAILABLE", "ChatGPT did not serve this public page.", 502);
      return await read();
    } catch (error) {
      if (attempt || !(error instanceof SharedImportError) || !["UPSTREAM_UNAVAILABLE", "INCOMPLETE_SHARE"].includes(error.code)) throw error;
      await pause();
    }
  }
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
    const url = checked.canonicalUrl;
    const launched = browser;
    const deadline = Date.now() + 32_000;
    return await readPublicPage(async () => {
      // Isolate the retry from cookies and cached failures of the first attempt.
      const context = await launched.newContext({
        javaScriptEnabled: false, serviceWorkers: "block", acceptDownloads: false,
      });
      const page = await context.newPage();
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
      const response = await page.goto(url, {
        waitUntil: "domcontentloaded", timeout: Math.max(1, deadline - Date.now()),
      });
      if (!response || response.url() !== url) {
        throw new SharedImportError("SHARE_UNAVAILABLE", "The browser could not load this public page.", 502);
      }
      return {
        status: response.status(),
        async read() {
          const headers = response.headers();
          if (!headers["content-type"]?.includes("text/html")) {
            throw new SharedImportError("UNEXPECTED_RESPONSE", "ChatGPT did not return HTML.", 502);
          }
          // Read only the data script when available, avoiding a second full
          // DOM parse and the 8 MB HTML snapshot limit for long public pages.
          const payload = await page.evaluate(() => {
            const script = document.querySelector("script#__WEB_MOBILE_DATA__");
            const text = script?.textContent;
            return text && text.length > 24_000_000 ? null : text;
          });
          if (payload === null || (payload === undefined && Number(headers["content-length"]) > 8_000_000)) {
            throw new SharedImportError("SHARE_TOO_LARGE", "The shared page exceeds the import limit.", 413);
          }
          try {
            const imported = payload !== undefined
              ? importMobilePayload(payload, url)
              : extractSharedConversation(await response.text(), url);
            return { ...imported, canonicalUrl: url };
          } catch (error) {
            if (!(error instanceof SharedImportError) || error.code !== "INCOMPLETE_SHARE"
              || !payload || Number(headers["content-length"]) > 8_000_000) throw error;
            const html = await response.text();
            if (new TextEncoder().encode(html).length > 8_000_000) throw error;
            return { ...importMobilePayload(payload, url, html), canonicalUrl: url };
          }
        },
      };
    });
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
