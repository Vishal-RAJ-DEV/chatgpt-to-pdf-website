import { lookup } from "node:dns/promises";
import { get } from "node:https";
import ipaddr from "ipaddr.js";

// Never let an imported URL navigate Chromium or resolve to internal services.
// Use the checked public IPv4 address for the actual connection, including
// after each redirect. The TLS hostname remains the original hostname.
export function publicAddress(address: string) {
  return (
    ipaddr.IPv4.isValid(address) &&
    ipaddr.IPv4.parse(address).range() === "unicast" &&
    !address.startsWith("168.63.129.")
  );
}

export async function fetchImage(
  url: URL,
  signal: AbortSignal,
  charge: (size: number) => void,
  redirects = 0,
): Promise<{ body: Buffer; contentType: string }> {
  if (
    redirects > 3 ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.href.length > 4096
  )
    throw Error("Unsupported image URL");
  if (
    url.hostname === "images.openai.com" &&
    process.env.NODE_USE_ENV_PROXY === "1" &&
    process.env.HTTPS_PROXY
  ) {
    return fetchCdn(url, signal, charge);
  }
  const resolve = () => lookup(url.hostname, { family: 4 });
  const { address } = await resolve().catch(
    async (error: NodeJS.ErrnoException) => {
      if (error.code !== "EAI_AGAIN") throw error;
      await new Promise((done) => setTimeout(done, 250));
      signal.throwIfAborted();
      return resolve();
    },
  );
  if (!publicAddress(address)) throw Error("Invalid image host");
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const request = get(
      url,
      {
        signal,
        agent: false,
        family: 4,
        lookup: (_host, _opts, cb) => cb(null, address, 4),
        headers: { Accept: "image/*" },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const contentType =
          response.headers["content-type"]
            ?.split(";")[0]
            .trim()
            .toLowerCase() ?? "";
        const location = response.headers.location;
        if (status >= 300 && status < 400 && location) {
          response.destroy();
          try {
            resolve(
              fetchImage(new URL(location, url), signal, charge, redirects + 1),
            );
          } catch (error) {
            reject(error);
          }
          return;
        }
        if (
          status !== 200 ||
          !/^image\/(png|jpeg|gif|webp|avif|svg\+xml|bmp)$/.test(contentType)
        ) {
          response.destroy();
          reject(Error("Image unavailable"));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("error", reject);
        response.on("data", (chunk: Buffer) => {
          try {
            charge(chunk.length);
            size += chunk.length;
            if (size > 10 * 1024 * 1024) throw Error("Image too large");
            chunks.push(chunk);
          } catch (error) {
            response.destroy();
            reject(error);
          }
        });
        response.on("end", () =>
          resolve({ contentType, body: Buffer.concat(chunks) }),
        );
      },
    );
    request.on("error", reject);
  });
}

// Only the fixed ChatGPT image CDN may use the host's managed HTTPS egress.
// Never follow redirects or forward user headers through that transport.
async function fetchCdn(
  url: URL,
  signal: AbortSignal,
  charge: (bytes: number) => void,
) {
  const response = await fetch(url, {
    signal,
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
  });
  const contentType =
    response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ??
    "";
  if (
    response.status !== 200 ||
    !response.body ||
    !/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(contentType)
  ) {
    await response.body?.cancel();
    throw Error("Image unavailable");
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      charge(value.length);
      size += value.length;
      if (size > 10 * 1024 * 1024) throw Error("Image too large");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return { body: Buffer.concat(chunks), contentType };
}
