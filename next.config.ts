import type { NextConfig } from "next";

/**
 * Next.js needs inline bootstrapping scripts; a strict nonce-based script CSP
 * is reserved for a future architecture review. Defense-in-depth policies
 * here avoid blocking the local print preview's same-origin window messaging.
 */
function securityHeaders(paper = false) {
  const ancestors = paper ? "'self'" : "'none'";
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: paper ? "SAMEORIGIN" : "DENY" },
    { key: "Referrer-Policy", value: "no-referrer" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=()",
    },
    {
      key: "Content-Security-Policy",
      value: `object-src 'none'; base-uri 'self'; frame-ancestors ${ancestors}; form-action 'self'${paper ? "; img-src 'self' data:" : ""}`,
    },
  ];
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["playwright-core", "@sparticuz/chromium"],
  outputFileTracingIncludes: {
    "/api/files": ["./node_modules/@sparticuz/chromium/bin/**"],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders() },
      // Only the empty studio paper may be embedded by our own site.
      { source: "/print/studio", headers: securityHeaders(true) },
      {
        source: "/print",
        headers: [
          { key: "Cache-Control", value: "no-store, private, max-age=0" },
        ],
      },
    ];
  },
};

export default nextConfig;
