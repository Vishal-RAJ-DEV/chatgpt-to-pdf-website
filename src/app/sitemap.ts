import type { MetadataRoute } from "next";
import { featureNames } from "@/components/cobalt/features";
export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.SITE_PUBLIC_URL;
  if (!base) return [];
  return [
    "/",
    "/terms",
    "/privacy",
    "/features/how-it-works",
    ...featureNames
      .filter((f) => f !== "cloud-storage")
      .map((f) => "/features/" + f),
  ].map((path) => ({ url: new URL(path, base).href }));
}
