"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus, Scan } from "lucide-react";
import type { ConversationData } from "@/lib/conversation/conversation";
import type { ExportPreferences } from "@/lib/conversation/preferences";
import s from "./studio.module.css";

type Props = { conversation: ConversationData; preferences: ExportPreferences };
const pxPerMM = 96 / 25.4;

export function PaperPreview({ conversation, preferences }: Props) {
  const [paper, setPaper] = useState<HTMLElement | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [available, setAvailable] = useState(0);
  const [height, setHeight] = useState(0);
  const [position, setPosition] = useState(1);
  const [note, setNote] = useState("Preparing preview…");
  const viewport = useRef<HTMLDivElement>(null);
  const letter = preferences.pageSize === "Letter";
  const width = (letter ? 215.9 : 210) * pxPerMM;
  const sheet = (letter ? 279.4 : 297) * pxPerMM;
  const scale = zoom ?? Math.max(0.2, Math.min(1, (available - 32) / width));
  const pages = Math.max(1, Math.ceil((height - 1) / sheet));

  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    const observer = new ResizeObserver(() => setAvailable(area.clientWidth));
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!paper) return;
    const measure = () =>
      setHeight(Math.ceil(paper.getBoundingClientRect().height));
    const observer = new ResizeObserver(measure);
    observer.observe(paper);
    return () => observer.disconnect();
  }, [paper]);

  useEffect(() => {
    if (!paper) return;
    let cancelled = false;
    // Coalesce slider changes and keep the heavy renderer off the landing-page path.
    const timer = window.setTimeout(async () => {
      try {
        const { paintPaper } = await import("./render-preview");
        if (cancelled) return;
        const result = await paintPaper(paper, conversation, preferences);
        if (!cancelled)
          setNote(result.failed ? "Some diagrams are shown as source." : "");
      } catch (reason) {
        if (cancelled) return;
        paper.replaceChildren();
        setNote(
          reason instanceof Error ? reason.message : "Preview unavailable.",
        );
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [paper, conversation, preferences]);

  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    const read = () => {
      const atEnd =
        area.scrollTop > 0 &&
        area.scrollTop + area.clientHeight >= area.scrollHeight - 1;
      setPosition(
        atEnd
          ? pages
          : Math.min(pages, Math.floor(area.scrollTop / (sheet * scale)) + 1),
      );
    };
    read();
    area.addEventListener("scroll", read);
    return () => area.removeEventListener("scroll", read);
  }, [pages, sheet, scale, height]);

  function move(delta: number) {
    viewport.current?.scrollTo({
      top: Math.ceil((position - 1 + delta) * sheet * scale),
    });
  }

  return (
    <div className={s.preview}>
      <div className={s.toolbar}>
        <div aria-label="Approximate page navigation" role="group">
          <button
            type="button"
            aria-label="Previous page"
            disabled={position <= 1}
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </button>
          <span>
            {position} / {pages}
          </span>
          <button
            type="button"
            aria-label="Next page"
            disabled={position >= pages}
            onClick={() => move(1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div role="group" aria-label="Preview zoom">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={scale <= 0.25}
            onClick={() => setZoom(Math.max(0.25, scale - 0.1))}
          >
            <Minus />
          </button>
          <span>{Math.round(scale * 100)}%</span>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={scale >= 2}
            onClick={() => setZoom(Math.min(2, scale + 0.1))}
          >
            <Plus />
          </button>
          <button
            type="button"
            aria-label="Fit width"
            title="Fit width"
            onClick={() => setZoom(null)}
          >
            <Scan />
          </button>
        </div>
      </div>
      <div
        ref={viewport}
        className={s.viewport}
        tabIndex={0}
        aria-label="Scrollable document preview"
      >
        {note && <p role="status">{note}</p>}
        <div
          className={s.sheet}
          style={{
            width: width * scale,
            height: Math.max(sheet, height) * scale,
          }}
        >
          <iframe
            title="Live document preview"
            src="/print/studio"
            onLoad={(event) =>
              setPaper(
                event.currentTarget.contentDocument?.getElementById(
                  "studio-paper",
                ) ?? null,
              )
            }
            style={{
              width,
              height: Math.max(sheet, height),
              transform: "scale(" + scale + ")",
            }}
          />
        </div>
      </div>
      <p className={s.caption}>
        {preferences.pageSize} · Continuous preview · Page count is approximate
      </p>
    </div>
  );
}
