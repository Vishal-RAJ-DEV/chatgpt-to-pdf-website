import { chromium } from "playwright-core";
import type { PrintPayload } from "@/lib/pdf/print-job";
import { fetchImage } from "./remote-image";

async function launch() {
  const executablePath = process.env.CLOUD_PDF_CHROMIUM_PATH;
  if (executablePath) return chromium.launch({ executablePath });
  if (process.env.VERCEL) {
    const { default: serverless } = await import("@sparticuz/chromium");
    return chromium.launch({
      executablePath: await serverless.executablePath(),
      args: serverless.args.filter((arg) => arg !== "--disable-web-security"),
    });
  }
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel });
    } catch {
      /* Try the next installed browser. */
    }
  }
  return chromium.launch();
}

// Reuse the production print document and its ready signal, without a second
// PDF layout engine. The server chooses the origin, never the incoming Host.
export async function renderPdf(payload: PrintPayload, signal: AbortSignal) {
  const origin = new URL(
    process.env.CLOUD_PDF_ORIGIN ||
      (process.env.VERCEL_URL
        ? "https://" + process.env.VERCEL_URL
        : "http://127.0.0.1:" + (process.env.PORT || "3000")),
  ).origin;
  signal.throwIfAborted();
  const browser = await launch();
  const stop = () => {
    void browser.close().catch(() => {});
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    let bytes = 0,
      images = 0;
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      try {
        if (request.method() !== "GET" || request.redirectedFrom())
          return await route.abort();
        if (url.origin === origin) {
          if (url.pathname === "/cloud-host" && request.isNavigationRequest())
            return await route.fulfill({
              contentType: "text/html",
              body: "<!doctype html><title>PDF</title>",
            });
          if (
            (url.pathname === "/print" && request.isNavigationRequest()) ||
            url.pathname.startsWith("/_next/static/")
          ) {
            const response = await route.fetch({
              maxRedirects: 0,
              timeout: 15000,
            });
            if (!response.ok()) return await route.abort();
            return await route.fulfill({ response });
          }
        } else if (request.resourceType() === "image" && ++images <= 150) {
          const result = await fetchImage(
            url,
            AbortSignal.any([signal, AbortSignal.timeout(12000)]),
            (n) => {
              bytes += n;
              if (bytes > 50 * 1024 * 1024)
                throw Error("Image budget exceeded");
            },
          );
          return await route.fulfill({
            ...result,
            headers: { "X-Content-Type-Options": "nosniff" },
          });
        }
        await route.abort();
      } catch {
        await route.abort().catch(() => {});
      }
    });
    const host = await context.newPage();
    await host.goto(origin + "/cloud-host");
    const popup = host.waitForEvent("popup");
    await host.evaluate((data) => {
      const child = window.open("/print", "_blank");
      window.addEventListener("message", (event) => {
        if (
          event.origin === location.origin &&
          event.source === child &&
          event.data?.type === "chatpdf:print-ready"
        )
          child?.postMessage(data, location.origin);
      });
    }, payload);
    const page = await popup;
    await page
      .locator(".print-toolbar button.primary:enabled")
      .waitFor({ timeout: 65000 });
    const missing = await page.locator(".media-placeholder").count();
    const diagrams = await page
      .locator('[data-diagram-state="failed"]')
      .count();
    const pdf = await page.pdf({
      printBackground: true,
      preferCSSPageSize: true,
    });
    return { pdf, missing, diagrams };
  } finally {
    signal.removeEventListener("abort", stop);
    await browser.close().catch(() => {});
  }
}
