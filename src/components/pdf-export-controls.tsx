"use client";

import Link from "next/link";
import { CloudSave } from "./cloud/save";
import { FileText, SlidersHorizontal, Printer, RotateCcw } from "lucide-react";
import { PaperPreview } from "./studio/paper-preview";
import s from "./studio/studio.module.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ConversationData } from "@/lib/conversation/conversation";
import {
  DEFAULT_EXPORT_PREFERENCES,
  type ExportPreferences,
} from "@/lib/conversation/preferences";
import { normalizeExportPreferences } from "@/lib/conversation/export-settings";
import { openPrintPreview } from "@/lib/pdf/print-job";
import { countExternalImages } from "@/lib/pdf/external-media";

const STORAGE_KEY = "chatpdf.preferences.v1";
const SAMPLE_STYLE: ExportPreferences = {
  ...DEFAULT_EXPORT_PREFERENCES,
  pdfTheme: "dark",
  codeTheme: "dark",
  bodyFontFamily: "trebuchet",
  includeExportDate: false,
  messageFilter: "assistant",
  excludeUserMessages: true,
};

function readPreferences(): ExportPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeExportPreferences(JSON.parse(raw)).data;
  } catch {
    // Disabled storage and malformed saved data must not prevent printing.
  }
  return DEFAULT_EXPORT_PREFERENCES;
}

const spacing = ["compact", "normal", "spacious"] as const;
const EXTRA_SELECTS = [
  ["messagePadding", "Message padding", spacing],
  ["messageSpacing", "Message spacing", spacing],
  ["paragraphSpacing", "Paragraph spacing", spacing],
  ["lineSpacing", "Line spacing", ["compact", "normal", "relaxed"]],
  [
    "textWeight",
    "Text thickness",
    ["light", "regular", "medium", "semibold", "bold", "extrabold", "custom"],
  ],
  ["codeTheme", "Code theme", ["light", "dark"]],
] as const;

type Choice<K extends keyof ExportPreferences> = {
  field: K;
  label: string;
  options: { value: ExportPreferences[K]; label: string }[];
};

const SELECTS: Array<
  Choice<
    | "pdfTheme"
    | "pageSize"
    | "messageFilter"
    | "marginPreset"
    | "bodyFontFamily"
  >
> = [
  {
    field: "pdfTheme",
    label: "Page theme",
    options: [
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
  },
  {
    field: "pageSize",
    label: "Paper size",
    options: [
      { value: "A4", label: "A4" },
      { value: "Letter", label: "US Letter" },
    ],
  },
  {
    field: "messageFilter",
    label: "Messages",
    options: [
      { value: "all", label: "All messages" },
      { value: "assistant", label: "Assistant only" },
      { value: "user", label: "User only" },
    ],
  },
  {
    field: "marginPreset",
    label: "Margins",
    options: [
      { value: "compact", label: "Compact" },
      { value: "normal", label: "Normal" },
      { value: "wide", label: "Wide" },
      { value: "custom", label: "Custom" },
    ],
  },
  {
    field: "bodyFontFamily",
    label: "Font family",
    options: [
      { value: "system", label: "System" },
      { value: "arial", label: "Arial" },
      { value: "georgia", label: "Georgia" },
      { value: "times", label: "Times" },
      { value: "verdana", label: "Verdana" },
      { value: "tahoma", label: "Tahoma" },
      { value: "trebuchet", label: "Trebuchet" },
    ],
  },
];

export function PdfExportControls({
  conversation,
  initialPreferences,
  autoFocus = true,
}: {
  autoFocus?: boolean;
  conversation: ConversationData;
  initialPreferences?: ExportPreferences;
}) {
  const [preferences, setPreferences] = useState<ExportPreferences>(() =>
    initialPreferences
      ? normalizeExportPreferences(initialPreferences).data
      : readPreferences(),
  );
  const [previewed, setPreviewed] = useState<ConversationData | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [error, setError] = useState("");
  const onlineImages = useMemo(
    () => countExternalImages(conversation),
    [conversation],
  );

  const studio = useRef<HTMLElement>(null);
  useEffect(() => {
    if (autoFocus) {
      studio.current?.focus({ preventScroll: true });
      studio.current?.scrollIntoView({ block: "start" });
    }
  }, [conversation, autoFocus]);

  function save(next: ExportPreferences) {
    const safe = normalizeExportPreferences(next).data;
    setError("");
    setPreferences(safe);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }

  function update<K extends keyof ExportPreferences>(
    key: K,
    value: ExportPreferences[K],
  ) {
    const next = { ...preferences, [key]: value };
    if (key === "messageFilter")
      next.excludeUserMessages = value === "assistant";
    if (key === "excludeUserMessages") {
      if (value) next.messageFilter = "assistant";
      else if (next.messageFilter === "assistant") next.messageFilter = "all";
    }
    save(next);
  }

  function open() {
    setError("");
    try {
      openPrintPreview(conversation, preferences);
      setPreviewed(conversation);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not open the print preview.",
      );
    }
  }

  return (
    <section
      className={s.studio}
      ref={studio}
      tabIndex={-1}
      aria-label="PDF Studio"
    >
      <header className={s.header}>
        <div>
          <FileText aria-hidden />
          <h2>PDF Studio</h2>
        </div>
        <h3 title={conversation.title}>{conversation.title}</h3>
        <Link href="/#shared-link">New import</Link>
      </header>
      <div className={s.split}>
        <aside className={s.sidebar} aria-label="Customize PDF">
          <div className={s.tools}>
            <span>
              <SlidersHorizontal size={17} aria-hidden /> Print options
            </span>
            <button
              type="button"
              onClick={() => save(DEFAULT_EXPORT_PREFERENCES)}
            >
              <RotateCcw size={15} aria-hidden /> Reset to defaults
            </button>
          </div>
          <div
            className={s.fields}
            tabIndex={0}
            aria-label="Scrollable print settings"
          >
            <button
              type="button"
              className={s.preset}
              onClick={() => save(SAMPLE_STYLE)}
            >
              Dark Trebuchet · replies only
            </button>
            <fieldset className={s.group}>
              <legend>Page and text</legend>
              {SELECTS.map((setting) => (
                <label
                  key={setting.field}
                  className="text-xs font-semibold text-[color:var(--ink)]"
                >
                  {setting.label}
                  <select
                    value={preferences[setting.field] as string}
                    onChange={(event) =>
                      update(
                        setting.field,
                        event.target
                          .value as ExportPreferences[typeof setting.field],
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[color:var(--rule)] bg-[color:var(--surface)] px-3 py-2.5 text-xs"
                  >
                    {setting.options.map((option) => (
                      <option
                        key={option.value as string}
                        value={option.value as string}
                      >
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {preferences.marginPreset === "custom" && (
                <fieldset className="grid grid-cols-2 gap-3 col-span-2 text-xs text-[color:var(--ink)]">
                  <legend className="mb-2 font-semibold">Custom margins</legend>
                  {(["top", "right", "bottom", "left"] as const).map((side) => (
                    <label key={side} className="capitalize">
                      {side} margin · {preferences.customMargins[side]} mm
                      <input
                        type="range"
                        min={5}
                        max={40}
                        value={preferences.customMargins[side]}
                        className="mt-2 w-full accent-[color:var(--link)]"
                        onChange={(e) =>
                          update("customMargins", {
                            ...preferences.customMargins,
                            [side]: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  ))}
                </fieldset>
              )}
            </fieldset>
            <fieldset className={s.group}>
              <legend>Spacing and style</legend>
              {EXTRA_SELECTS.map(([key, label, options]) => (
                <label
                  key={key}
                  className="text-xs font-semibold text-[color:var(--ink)]"
                >
                  {label}
                  <select
                    value={preferences[key]}
                    onChange={(e) =>
                      update(
                        key,
                        e.target.value as ExportPreferences[typeof key],
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[color:var(--rule)] bg-[color:var(--surface)] px-3 py-2.5 text-xs"
                  >
                    {options.map((option) => (
                      <option key={option} value={option}>
                        {option[0].toUpperCase() + option.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {preferences.textWeight === "custom" && (
                <label className="text-xs font-semibold text-[color:var(--ink)]">
                  Custom thickness · {preferences.customTextWeight}
                  <input
                    type="range"
                    min={100}
                    max={800}
                    step={50}
                    value={preferences.customTextWeight}
                    className="mt-2 w-full accent-[color:var(--link)]"
                    onChange={(e) =>
                      update("customTextWeight", Number(e.target.value))
                    }
                  />
                </label>
              )}
              <label className="text-xs font-semibold text-[color:var(--ink)]">
                Body font size: {preferences.bodyFontSize} pt
                <input
                  className="mt-3 w-full accent-[color:var(--link)]"
                  type="range"
                  min={8}
                  max={18}
                  step={1}
                  value={preferences.bodyFontSize}
                  onChange={(e) =>
                    update("bodyFontSize", Number(e.target.value))
                  }
                />
              </label>
              <label className="text-xs font-semibold text-[color:var(--ink)]">
                Code font size: {preferences.codeFontSize} pt
                <input
                  className="mt-3 w-full accent-[color:var(--link)]"
                  type="range"
                  min={8}
                  max={16}
                  step={1}
                  value={preferences.codeFontSize}
                  onChange={(e) =>
                    update("codeFontSize", Number(e.target.value))
                  }
                />
              </label>
            </fieldset>
            <fieldset className={s.group}>
              <legend>Content</legend>
              {(
                [
                  ["excludeUserMessages", "Exclude my prompts"],
                  ["wrapCode", "Wrap long code lines"],
                  ["showCodeLanguage", "Show code language"],
                  ["includeTitle", "Include conversation title"],
                  ["includeExportDate", "Include export date"],
                  ["includeSourceUrl", "Include source link"],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex items-center gap-2 text-xs text-[color:var(--ink)]"
                >
                  <input
                    className="accent-[color:var(--link)]"
                    type="checkbox"
                    checked={preferences[field]}
                    onChange={(e) => update(field, e.target.checked)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <p className={s.hint}>Settings are saved on this device.</p>
            {storageError && (
              <p role="status" className={s.warning}>
                Storage unavailable. These settings apply only to this view.
              </p>
            )}
          </div>
          <div className={s.export}>
            {conversation.possiblyPartial && (
              <p className={s.warning}>
                This import may be incomplete. Review the messages before
                saving.
              </p>
            )}
            {onlineImages > 0 && (
              <p>
                Preview includes images and diagrams.{" "}
                Your browser contacts image hosts for print preview. Cloud saves
                load images on the server.
              </p>
            )}
            <button type="button" onClick={open}>
              <Printer size={18} aria-hidden />
              Open print preview / Save as PDF
            </button>
            <CloudSave
              conversation={conversation}
              preferences={preferences}
              previewed={previewed === conversation}
            />
            {error && (
              <p role="alert" className={s.warning}>
                {error}
              </p>
            )}
          </div>
        </aside>
        <PaperPreview conversation={conversation} preferences={preferences} />
      </div>
    </section>
  );
}
