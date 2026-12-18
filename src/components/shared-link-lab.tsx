"use client";

import { ArrowUpRight, Clipboard, FileUp, Link2 } from "lucide-react";
import { ImportSource } from "./cobalt/shell";
import { Mark } from "./cobalt/mark";
import s from "./cobalt/studio.module.css";
import { useContext, useEffect, useRef, useState, type ChangeEvent } from "react";
import { CAPTURE_HELP, CHATGPT_CAPTURE_BOOKMARKLET } from "@/lib/extractors/shared-page-bookmarklet";
import { PdfExportControls } from "@/components/pdf-export-controls";
import type { HtmlProbeResult } from "@/lib/extractors/shared-page-probe";
import { extractSharedConversation } from "@/lib/extractors/shared-page-import";
import type { ConversationData } from "@/lib/conversation/conversation";
import { parseConversationData } from "@/lib/conversation/validation";
import {
  describeSharedImportFailure,
  getSharedImportFailureCode,
  ShareImportUiError,
} from "@/lib/extractors/shared-import-errors";

import { validateChatGPTShareLink } from "@/lib/security/shared-link";
import { importOrigin } from "@/lib/security/import-origin";

const serviceOrigin = importOrigin(process.env.NEXT_PUBLIC_SHARED_LINK_IMPORT_ORIGIN);

type ValidatedResult =
  | {
      ok: true;
      canonicalUrl: string;
      retrieval: string;
      conversionReady: boolean;
      message: string;
      code?: string;
      nextStep?: string;
      httpStatus?: number;
      conversation?: ConversationData;
      warnings?: string[];
    }
  | { ok: false; code: string; message: string; httpStatus?: number };

type LocalFailure = { code: string; message: string };

type LocalExtraction = { conversation: ConversationData; warnings: string[] };

export function SharedLinkLab() {
  const { active, activate } = useContext(ImportSource);
  const result = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const bookmarkletRef = useRef<HTMLAnchorElement>(null);
  const advancedRef = useRef<HTMLDetailsElement>(null);
  const [captureNotice, setCaptureNotice] = useState("");
  const [captureFailure, setCaptureFailure] = useState<LocalFailure | null>(null);
  const [probeErrorCode, setProbeErrorCode] = useState<string | null>(null);

  const [linkResult, setLinkResult] = useState<ValidatedResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [html, setHtml] = useState("");
  const [probe, setProbe] = useState<HtmlProbeResult | null>(null);
  const [extraction, setExtraction] = useState<LocalExtraction | null>(null);
  const [probeError, setProbeError] = useState("");

  useEffect(() => {
    // React intentionally blocks javascript: hrefs. A user-installed bookmarklet
    // is the exception: we assign this constant-only URL to a draggable link.
    if (bookmarkletRef.current) bookmarkletRef.current.href = CHATGPT_CAPTURE_BOOKMARKLET;
  }, [linkResult, active]);


  useEffect(() => {
    if (linkResult && active === "shared" && !advancedRef.current?.open) result.current?.scrollIntoView({block:"start"});
  }, [linkResult, active]);

  async function inspectLink() {
    if (busy) return;
    activate("shared");
    if (advancedRef.current) advancedRef.current.open = false;
    setBusy(true);
    setLinkResult(null);
    setExtraction(null);
    setProbe(null);
    setProbeError("");
    setProbeErrorCode(null);
    setCaptureFailure(null);
    setCaptureNotice("");
    try {
      const checkedLink = validateChatGPTShareLink(url);
      if (!checkedLink.ok) {
        setLinkResult(checkedLink);
        return;
      }
      const response = await fetch(serviceOrigin + "/api/shared-link/inspect", {
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(75_000),
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ url: checkedLink.canonicalUrl, retrieve: true }),
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new ShareImportUiError("INVALID_API_RESPONSE", "The import service returned a response that was not valid JSON.");
      }

      if (!payload || typeof payload !== "object" || Array.isArray(payload) || !("ok" in payload)
        || typeof (payload as { ok?: unknown }).ok !== "boolean") {
        throw new ShareImportUiError("INVALID_API_RESPONSE", "The import service returned an unexpected response shape.");
      }

      const record = payload as Record<string, unknown>;
      if (record.ok === true) {
        if (record.canonicalUrl !== checkedLink.canonicalUrl || typeof record.conversionReady !== "boolean"
          || typeof record.retrieval !== "string" || typeof record.message !== "string") {
          throw new ShareImportUiError("INVALID_API_RESPONSE", "The import service response is missing required status fields.");
        }
        if (record.conversionReady !== ("conversation" in record)
          || (record.conversionReady && (!response.ok || record.retrieval !== "complete"))
          || (record.warnings !== undefined && (!Array.isArray(record.warnings)
            || record.warnings.some(item => typeof item !== "string")))) {
          throw new ShareImportUiError("INVALID_API_RESPONSE", "Inconsistent conversation status.");
        }
        if ("conversation" in record) {
          const checked = parseConversationData(record.conversation);
          if (!checked.ok || (serviceOrigin && checked.data.capturedUrl !== checkedLink.canonicalUrl)) {
            throw new ShareImportUiError("INVALID_CONVERSATION_RESPONSE", "The returned conversation did not pass runtime validation.");
          }
          record.conversation = checked.data;
        }
      } else if (typeof record.code !== "string" || typeof record.message !== "string") {
        throw new ShareImportUiError("INVALID_API_RESPONSE", "The import service error response is missing its code or message.");
      }

      setLinkResult({ ...record, httpStatus: response.status } as ValidatedResult);
    } catch (error) {
      const code = getSharedImportFailureCode(error, "NETWORK_ERROR");
      setLinkResult({
        ok: false,
        code,
        message: error instanceof Error ? error.message : "The import request could not be completed.",
      });
    } finally {
      setBusy(false);
    }
  }

  function inspectHtml(sample = html): boolean {
    activate("shared");
    setProbe(null);
    setExtraction(null);
    setProbeError("");
    setProbeErrorCode(null);
    if (!sample.trim()) {
      setProbeError("Paste the HTML source of a share page first.");
      return false;
    }
    try {
      if (sample.length > 8_000_000) throw new ShareImportUiError("SHARE_TOO_LARGE", "HTML samples must be 8 MB or smaller.");
      const capturedSource = /<meta\s+name=['"]chatpdf-capture-source['"]\s+content=['"]([^'"]+)['"]/i.exec(sample)?.[1];
      const sourceUrl = linkResult?.ok ? linkResult.canonicalUrl : capturedSource || "https://chatgpt.com/";
      const imported = extractSharedConversation(sample, sourceUrl);
      setExtraction(imported);
      setProbe({
        kind: "payload-imported",
        title: imported.conversation.title,
        messages: imported.conversation.messages.map(message => ({ role: message.role, text: message.plainText })),
        signals: {
          reactFlight: sample.includes("streamController.enqueue"),
          nextData: sample.includes("__NEXT_DATA__"),
          roleMarkers: imported.conversation.messageCount,
        },
        warnings: imported.warnings,
      });
      return true;
    } catch (error) {
      setProbeError(error instanceof Error ? error.message : "Could not inspect that HTML.");
      setProbeErrorCode(getSharedImportFailureCode(error, "INVALID_CAPTURE_FORMAT"));
      return false;
    }
  }

  async function copyCaptureBookmarklet() {
    try {
      await navigator.clipboard.writeText(CHATGPT_CAPTURE_BOOKMARKLET);
      setCaptureNotice("Bookmarklet copied. Create a browser bookmark and paste this as its URL, or drag the capture link to your bookmarks bar.");
    } catch {
      setCaptureNotice("Clipboard access was blocked. Drag the capture link to your bookmarks bar instead.");
    }
  }

  function validateCaptureSource(captured: string) {
    if (captured.length > 8_000_000) {
      throw new ShareImportUiError("SHARE_TOO_LARGE", "Captured HTML exceeds the 8 MB local import limit.");
    }
    const source = /<meta\s+name=['"]chatpdf-capture-source['"]\s+content=['"]([^'"]+)['"]/i.exec(captured)?.[1];
    const normalizedSource = source ? source.replace(/\/$/, "").toLowerCase() : "";
    if (!linkResult?.ok) {
      throw new ShareImportUiError("SHARE_LINK_REQUIRED", "Validate the matching public share link before importing this capture.");
    }
    if (normalizedSource !== linkResult.canonicalUrl.toLowerCase()) {
      throw new ShareImportUiError("CAPTURE_SOURCE_MISMATCH", "This capture is not from the shared link you validated. Open that link and capture it again.");
    }
  }

  function importCapturedHtml(captured: string) {
    if (!captured.trim().startsWith("<!doctype html") && !captured.trim().startsWith("<html")) {
      throw new ShareImportUiError("INVALID_CAPTURE_FORMAT", "The selected content is not a captured HTML document.");
    }
    validateCaptureSource(captured);
    setCaptureFailure(null);
    setCaptureNotice("");
    setHtml(captured);
    if (advancedRef.current) advancedRef.current.open = true;
    if (!inspectHtml(captured)) return;
    setCaptureNotice("Captured HTML imported locally. Review the completeness status and extraction warnings before saving your PDF.");
  }

  async function importCapturedConversation() {
    setCaptureNotice("");
    setCaptureFailure(null);
    try {
      if (!navigator.clipboard?.readText) {
        throw new ShareImportUiError("CLIPBOARD_UNAVAILABLE", "This browser does not support clipboard reading for this page.");
      }
      importCapturedHtml(await navigator.clipboard.readText());
    } catch (error) {
      setCaptureFailure({
        code: getSharedImportFailureCode(error, "CLIPBOARD_UNAVAILABLE"),
        message: error instanceof Error ? error.message : "Could not read the captured HTML from the clipboard.",
      });
      setCaptureNotice(CAPTURE_HELP);
    }
  }

  async function importCapturedFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setCaptureNotice("");
    setCaptureFailure(null);
    try {
      if (file.size > 8_000_000) {
        throw new ShareImportUiError("SHARE_TOO_LARGE", "Captured HTML exceeds the 8 MB local import limit.");
      }
      importCapturedHtml(await file.text());
    } catch (error) {
      setCaptureFailure({
        code: getSharedImportFailureCode(error, "INVALID_CAPTURE_FORMAT"),
        message: error instanceof Error ? error.message : "Could not import the captured HTML file.",
      });
    }
  }

  const linkFailure = linkResult && !(linkResult.ok && linkResult.conversionReady)
    ? describeSharedImportFailure(linkResult.code ?? "SERVER_RETRIEVAL_DISABLED")
    : null;
  const captureFailureGuidance = captureFailure ? describeSharedImportFailure(captureFailure.code) : null;
  const probeFailureGuidance = probeErrorCode ? describeSharedImportFailure(probeErrorCode) : null;

  return (
    <section id="inspector" aria-label="Public shared-link import">
      <div className={s.hero}>
        <Mark />
        <h1>ChatGPT to PDF<span>.</span></h1>
        <p>Turn a shared conversation into a printable document.</p>
        <form className={s.bar} onSubmit={event => { event.preventDefault(); void inspectLink(); }}>
          <Link2 aria-hidden />
          <input id="shared-link" aria-label="ChatGPT shared link" aria-describedby="link-help"
            type="url" required placeholder="Paste a ChatGPT share link" value={url}
            disabled={busy} autoComplete="off" spellCheck={false}
            onChange={event => {
              setUrl(event.target.value);
              setLinkResult(null);
              setExtraction(null);
              setProbe(null);
              setProbeError("");
              setCaptureNotice("");
              setCaptureFailure(null);
            }}/>
          <button type="submit" disabled={busy || !url.trim()} className={s.primary}>
            {busy ? "Importing conversation…" : "Import conversation"} <ArrowUpRight aria-hidden/>
          </button>
        </form>
        <div className={s.secondary}>
          <button type="button" onClick={() => document.getElementById("conversation-file")?.click()}>
            <FileUp aria-hidden/> Upload file
          </button>
          <a href="#paste-content"><Clipboard aria-hidden/> Paste text</a>
        </div>
        <small id="link-help">Only public chatgpt.com/share/ links. Import sends the link to {serviceOrigin || "this site"}.</small>
      </div>
      <div className={s.results} ref={result}>
        {active === "shared" && <>
          {linkResult && (
            <div
              role={linkFailure ? "alert" : "status"}
              aria-live="polite"
              className={`mt-4 rounded-xl border p-4 text-[13px] leading-6 ${linkFailure ? "border-[color:var(--rule)] bg-[color:var(--base)] text-[color:var(--warning)]" : "border-[color:var(--rule)] bg-[color:var(--base)] text-[color:var(--ink)]"}`}
            >
              <p className="font-bold">{linkFailure?.title ?? "Conversation ready"}</p>
              <p className="mt-1">{linkResult.message}</p>
              {linkFailure && (
                <>
                  <p className="mt-2">{linkFailure.explanation}</p>
                  <p className="mt-2"><strong>Next step:</strong> {linkFailure.nextStep}</p>
                  <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide">
                    Error: {linkResult.code ?? "SERVER_RETRIEVAL_DISABLED"}
                    {linkResult.httpStatus ? ` · HTTP ${linkResult.httpStatus}` : ""}
                  </p>
                  <a className="mt-3 block font-semibold underline" href="#import-studio">
                    Import an extension file with its print settings
                  </a>
                  {linkFailure.canRetry && (
                    <button type="button" onClick={() => void inspectLink()} disabled={busy}
                      className="mt-3 rounded-lg border border-[color:var(--rule)] bg-[color:var(--surface)] px-3 py-2 text-xs font-bold text-[color:var(--warning)] disabled:opacity-50">
                      {busy ? "Retrying…" : "Retry import"}
                    </button>
                  )}
                </>
              )}
              {linkResult.ok && (
                <a href={linkResult.canonicalUrl} rel="noopener noreferrer" target="_blank"
                  className="mt-2 inline-block break-all font-semibold underline underline-offset-2">
                  Open shared conversation on ChatGPT
                </a>
              )}
            </div>
          )}

          {linkResult?.ok && linkResult.conversation && !extraction && (
            <div className="mt-5 rounded-xl border border-[color:var(--rule)] bg-[color:var(--surface)] p-4 text-sm text-[color:var(--ink)]">
              <h3 className="font-bold">{linkResult.conversation.title}</h3>
              <p className="mt-2 text-xs">{linkResult.conversation.messageCount} messages imported · review before saving</p>
              <p className="mt-1 text-xs font-semibold">Completeness: {linkResult.conversation.completeness.state.replaceAll("-", " ")}</p>
              <div className="mt-3 max-h-80 space-y-3 overflow-auto">
                {linkResult.conversation.messages.map(message => (
                  <article key={message.id} className="rounded-lg border border-[color:var(--rule)] p-3">
                    <p className="text-xs font-bold uppercase">{message.role}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5">{message.plainText}</p>
                  </article>
                ))}
              </div>
              {linkResult.warnings?.filter(warning => !warning.endsWith("embedded SVG must be sanitized before browser rendering.")).map((warning, i) => <p key={i} className="mt-2 text-xs text-[color:var(--warning)]">{warning}</p>)}
              <PdfExportControls key={linkResult.canonicalUrl} conversation={linkResult.conversation}/>
            </div>
          )}

          {linkResult?.ok && !linkResult.conversionReady && (
            <div className="mt-5 rounded-xl border border-[color:var(--rule)] bg-[color:var(--surface)] p-4 text-[13px] leading-6 text-[color:var(--ink)]">
              <p className="font-bold text-[color:var(--ink)]">Capture the open conversation (without a server)</p>
              <p className="mt-1">Set up the capture bookmark once, then use it while viewing the shared conversation. When an embedded transcript is unavailable, the bookmarklet scans older and newer virtualized turns with overlapping scroll windows, waits for lazy content, verifies continuity and restores your original scroll position. A status panel shows progress and lets you cancel.</p>
              <ol className="mt-3 list-decimal space-y-1 pl-5">
                <li>Drag <strong>Capture ChatGPT</strong> below onto your browser bookmarks bar, or copy its code into a new bookmark URL.</li>
                <li>Open the shared link above. After it loads, click the Capture ChatGPT bookmark and let the scan finish. You can cancel it, but a cancelled capture is marked partial.</li>
                <li>On the ChatGPT page, click <strong>Copy captured HTML</strong> in the capture panel. Then return here and select <strong>Import captured conversation</strong>.</li>
              </ol>
              <div className="mt-4 flex flex-wrap gap-2">
                <a ref={bookmarkletRef} href="#" onClick={(event) => event.preventDefault()}
                  title="Drag this to your browser bookmarks bar; clicking here does not capture"
                  className="inline-block cursor-grab rounded-lg border border-[color:var(--rule)] bg-[color:var(--base)] px-3 py-2 text-xs font-bold text-[color:var(--ink)]">
                  Capture ChatGPT (drag to bookmarks)
                </a>
                <button type="button" onClick={() => void copyCaptureBookmarklet()}
                  className="rounded-lg border border-[color:var(--rule)] px-3 py-2 text-xs font-semibold text-[color:var(--ink)]">
                  Copy bookmarklet code
                </button>
                <button type="button" onClick={() => void importCapturedConversation()}
                  className="rounded-lg bg-[color:var(--blue)] px-3 py-2 text-xs font-semibold text-white">
                  Import captured conversation
                </button>
              </div>
              {captureFailure && captureFailureGuidance && (
                <div role="alert" className="mt-3 rounded-lg border border-[color:var(--rule)] bg-[color:var(--base)] p-3 text-xs leading-5 text-[color:var(--warning)]">
                  <p className="font-bold">{captureFailureGuidance.title}</p>
                  <p className="mt-1">{captureFailure.message}</p>
                  <p className="mt-1">{captureFailureGuidance.nextStep}</p>
                  <p className="mt-2">{CAPTURE_HELP}</p>
                  <p className="mt-2 font-semibold">Error: {captureFailure.code}</p>
                </div>
              )}
              {captureNotice && !captureFailure && <p role="status" className="mt-3 text-xs text-[color:var(--ink)]">{captureNotice}</p>}
              <label htmlFor="captured-html-file" className="mt-4 block text-xs font-semibold text-[color:var(--ink)]">Clipboard unavailable? Import the downloaded HTML capture</label>
              <input id="captured-html-file" type="file" accept=".html,text/html" onChange={event => void importCapturedFile(event)}
                className="mt-2 block w-full text-xs text-[color:var(--ink)] file:mr-3 file:rounded-lg file:border-0 file:bg-[color:var(--base)] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[color:var(--ink)]" />
              <p className="mt-3 text-xs text-[color:var(--ink)]">The collector reports verified completion only when it reaches a stable beginning and end, retains stable message identities, and passes continuity checks. Uncertain captures remain visibly partial. {linkResult.retrieval === "disabled" ? "Nothing is fetched from ChatGPT by this website's server." : "The capture bookmarklet works locally."}</p>
            </div>
          )}

        </>}
          <details ref={advancedRef} className={s.advanced}>
            <summary className="cursor-pointer text-[13px] font-semibold text-[color:var(--ink)]">Import saved HTML</summary>
            <p className="mt-3 text-xs leading-5 text-[color:var(--ink)]">Paste the source of a saved ChatGPT page. Your browser looks for messages locally.</p>
            <label htmlFor="html-probe" className="mt-4 block text-xs font-bold text-[color:var(--ink)]">HTML source</label>
            <textarea id="html-probe" rows={5} spellCheck={false} value={html} onChange={event => { setHtml(event.target.value); setProbe(null); setExtraction(null); setProbeError(""); setProbeErrorCode(null); }}
              placeholder={'<article data-message-author-role="user">Hello</article>'}
              className="mt-2 w-full resize-y rounded-lg border border-[color:var(--rule)] bg-[color:var(--surface)] p-3 font-mono text-[12px] leading-5 text-[color:var(--ink)] outline-none focus:border-[color:var(--rule)]" />
            <button type="button" onClick={() => inspectHtml()} className="mt-3 rounded-lg border border-[color:var(--rule)] bg-[color:var(--base)] px-4 py-2.5 text-xs font-bold text-[color:var(--ink)] transition hover:bg-[color:var(--base)]">Extract HTML locally</button>
            {active === "shared" && probeError && (
              <div role="alert" className="mt-2 rounded-lg border border-[color:var(--rule)] bg-[color:var(--base)] p-3 text-xs leading-5 text-[color:var(--warning)]">
                <p className="font-bold">{probeFailureGuidance?.title ?? "Could not inspect this HTML"}</p>
                <p className="mt-1">{probeError}</p>
                {probeFailureGuidance && <p className="mt-1">{probeFailureGuidance.nextStep}</p>}
                {probeErrorCode && <p className="mt-1 font-semibold">Error: {probeErrorCode}</p>}
              </div>
            )}
            {active === "shared" && probe && (
              <div className="mt-4 space-y-3 rounded-lg bg-[color:var(--base)] p-4 text-xs leading-5 text-[color:var(--ink)]" role="status">
                <p><strong>Result:</strong> {probe.kind.replaceAll("-", " ")} · {probe.messages.length} messages found</p>
                {probe.title && <p><strong>Title:</strong> {probe.title}</p>}
                <p><strong>Page signals:</strong> React stream {probe.signals.reactFlight ? "found" : "not found"}, JSON data {probe.signals.nextData ? "found" : "not found"}</p>
                {probe.messages.slice(0, 10).map((msg, i) => (
                  <div key={i} className="rounded-md border border-[color:var(--rule)] bg-[color:var(--surface)] p-2.5"><strong>{msg.role}</strong><p className="mt-1 whitespace-pre-wrap break-words">{msg.text.slice(0, 1200)}</p></div>
                ))}
                {probe.messages.length > 10 && <p>Showing the first 10 messages here.</p>}
                {extraction?.conversation && (
                  <div className="space-y-3 rounded-lg border border-[color:var(--rule)] bg-[color:var(--surface)] p-3">
                    <p className="font-bold text-[color:var(--ink)]">Structured conversation extracted (partial snapshot)</p>
                    <p>{extraction.conversation.stats.totalMessages} messages · {extraction.conversation.stats.userMessages} user · {extraction.conversation.stats.assistantMessages} assistant · {extraction.conversation.stats.codeBlocks} code block(s)</p>
                    <p className="font-semibold">Capture completeness: {extraction.conversation.completeness.state.replaceAll("-", " ")}</p>
                    <p>Rich blocks: {extraction.conversation.messages.reduce((sum, message) => sum + message.blocks.length, 0)} top-level blocks</p>
                    {extraction.conversation.messages.slice(0, 8).map((message) => (
                      <div key={message.id} className="rounded-md border border-[color:var(--rule)] bg-[color:var(--base)] p-3">
                        <p className="text-[11px] font-bold uppercase tracking-wide">{message.role} · {message.blocks.map((block) => block.type).join(", ")}</p>
                        <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-5">{message.plainText.slice(0, 1500)}</pre>
                      </div>
                    ))}
                    {extraction.conversation.messages.length > 8 && <p>Showing the first eight messages of the local extraction.</p>}
                    <PdfExportControls conversation={extraction.conversation}/>
                  </div>
                )}
                {extraction?.warnings.slice(0, 10).map((warning, i) => (
                  <p key={i} className="text-[color:var(--warning)]">Extraction note: {warning}</p>
                ))}
                {probe.warnings.map((warning, i) => <p key={i} className="text-[color:var(--warning)]">Note: {warning}</p>)}
              </div>
            )}
          </details>
      </div>
    </section>
  );
}
