import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  const base = process.env.SITE_PUBLIC_URL;
  if (!base) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/auth/",
        "/api/",
        "/features/cloud-storage",
        "/print",
        "/cobalt",
      ],
    },
    sitemap: new URL("/sitemap.xml", base).href,
  };
}
