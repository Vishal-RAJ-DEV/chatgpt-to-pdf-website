import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/inter";
import "@fontsource-variable/geist-mono";
import type { ReactNode } from "react";
import { CobaltShell } from "@/components/cobalt/shell";

export default function SiteLayout({ children }: { children: ReactNode }) {
  return <CobaltShell>{children}</CobaltShell>;
}
