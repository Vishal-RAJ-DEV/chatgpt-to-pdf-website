"use client";
import { useContext, useEffect, useState } from "react";
import Link from "next/link";
import { Cloud } from "lucide-react";
import { CloudSession } from "./session";
import { savePdf } from "@/lib/cloud/browser";
import { preparePrintPayload } from "@/lib/pdf/print-job";
import type { ConversationData } from "@/lib/conversation/conversation";
import type { ExportPreferences } from "@/lib/conversation/preferences";
import s from "../studio/studio.module.css";

type Props = { conversation: ConversationData; preferences: ExportPreferences };
export function CloudSave(props: Props & { previewed: boolean }) {
  const { userId, login } = useContext(CloudSession);
  if (!userId)
    return props.previewed ? (
      <button type="button" className={s.cloudSave} onClick={login}>
        <Cloud size={16} />
        Log in to save to My Files
      </button>
    ) : null;
  return <SaveAction key={userId} {...props} userId={userId} />;
}
function SaveAction({
  conversation,
  preferences,
  userId,
}: Props & { userId: string }) {
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<
    | (Props & {
        name: string;
        folder: string;
        missing: number;
        diagrams: number;
      })
    | null
  >(null);
  useEffect(() => {
    const deleted = (event: Event) =>
      setSaved((prev) =>
        prev?.name === (event as CustomEvent<string>).detail ? null : prev,
      );
    window.addEventListener("cobalt-file-deleted", deleted);
    return () => window.removeEventListener("cobalt-file-deleted", deleted);
  }, []);
  const current =
    saved?.conversation === conversation &&
    saved.preferences === preferences &&
    saved.folder === folder;
  async function save() {
    if (busy || current) return;
    setBusy(true);
    setError("");
    try {
      const result = await savePdf(
        userId,
        preparePrintPayload(conversation, preferences),
        folder,
      );
      setSaved({ conversation, preferences, folder, ...result });
    } catch (reason) {
      setError(
        reason instanceof Error && reason.name === "Error"
          ? reason.message
          : "Connection interrupted. Check My Files before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <label className={s.cloudFolder}>
        Folder (optional)
        <input
          value={folder}
          disabled={busy}
          maxLength={160}
          placeholder="Courses / Semester 2"
          onChange={(e) => setFolder(e.target.value)}
        />
      </label>
      <button
        type="button"
        className={s.cloudSave}
        onClick={save}
        disabled={busy || current}
      >
        <Cloud size={16} aria-hidden />
        {busy
          ? "Saving PDF…"
          : current
            ? "Saved to My Files"
            : "Save to My Files"}
      </button>
      {error && (
        <p role="alert" className={s.warning}>
          {error}
        </p>
      )}
      {saved && (
        <p role="status">
          {current ? "Private copy saved." : "Saved with earlier settings."}{" "}
          {saved.missing > 0 && `${saved.missing} image(s) unavailable. `}
          {saved.diagrams > 0 &&
            `${saved.diagrams} diagram(s) kept as source. `}
          <Link href="/features/cloud-storage">View My Files</Link>
        </p>
      )}
      {!current && !busy && (
        <p>
          Cloud save sends the selected messages to the server to create your
          private PDF.
        </p>
      )}
    </>
  );
}
