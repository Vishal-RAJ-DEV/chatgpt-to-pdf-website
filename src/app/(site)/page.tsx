import Link from "next/link";
import {
  ArrowUpRight,
  Cloud,
  FileCode2,
  FileUp,
  MessageSquareText,
  SlidersHorizontal,
  Text,
} from "lucide-react";
import { features, featureNames } from "@/components/cobalt/features";
import s from "@/components/cobalt/studio.module.css";

export const metadata = {
  title: "ChatGPT to PDF",
  description:
    "Import a public shared link or local ChatGPT files, customize the layout and save a searchable PDF.",
};
const icons = {
  "chatgpt-to-pdf": MessageSquareText,
  "pdf-studio": SlidersHorizontal,
  "cloud-storage": Cloud,
  import: FileUp,
  "text-to-pdf": Text,
  html: FileCode2,
};

export default function HomePage() {
  return (
    <section
      id="features"
      className={s.features}
      aria-labelledby="feature-title"
    >
      <h2 id="feature-title">Features</h2>
      <div>
        {featureNames.map((slug) => {
          const Icon = icons[slug];
          const [title, description] = features[slug];
          return (
            <Link
              key={slug}
              className={s.feature}
              href={"/features/" + slug}
              aria-label={title}
            >
              <Icon aria-hidden />
              <strong>{title}</strong>
              <ArrowUpRight aria-hidden />
              <span>{description}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
