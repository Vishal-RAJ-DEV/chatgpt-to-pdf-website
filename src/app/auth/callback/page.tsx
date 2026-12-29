"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { getClient, authMessage } from "@/lib/auth/client";
import s from "@/components/cobalt/studio.module.css";

type Result =
  | "Sign-in cancelled"
  | "Signed in"
  | "Choose a new password"
  | "Link unavailable";

async function finish(rememberRecovery: (id: string) => void): Promise<Result> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  // Do not retain codes in history or accept redirect destinations from the URL.
  window.history.replaceState(window.history.state, "", "/auth/callback");
  if (params.get("error") === "access_denied") return "Sign-in cancelled";
  if (!code || params.has("error")) return "Link unavailable";
  const { auth } = await getClient();
  let recovery = false;
  const { data } = auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") recovery = true;
  });
  try {
    const { data: exchanged, error } = await auth.exchangeCodeForSession(code, {
      flowId: params.get("sb_flow_id") ?? undefined,
    });
    if (error) return "Link unavailable";
    if (recovery) rememberRecovery(exchanged.user.id);
    return recovery ? "Choose a new password" : "Signed in";
  } finally {
    data.subscription.unsubscribe();
  }
}

export default function Callback() {
  const [title, setTitle] = useState<
    Result | "Checking your link…" | "Password updated"
  >("Checking your link…");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recoveryUser = useRef<string | null>(null);
  const pending = useRef<Promise<Result> | null>(null);
  useEffect(() => {
    // Strict Mode can replay effects. A PKCE code may only be redeemed once.
    pending.current ??= finish((id) => {
      recoveryUser.current = id;
    }).catch(() => "Link unavailable" as const);
    let active = true;
    pending.current.then((result) => {
      if (active) setTitle(result);
    });
    return () => {
      active = false;
    };
  }, []);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password"));
    if (password !== fields.get("confirm")) {
      setError("Passwords must match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { auth } = await getClient();
      // A different account may have signed in from another tab since the email opened.
      const { data } = await auth.getSession();
      if (
        !recoveryUser.current ||
        data.session?.user.id !== recoveryUser.current
      ) {
        setTitle("Link unavailable");
        return;
      }
      const { error } = await auth.updateUser({ password });
      if (error) setError(authMessage(error));
      else setTitle("Password updated");
    } catch {
      setError("Couldn’t update your password. Try requesting a new link.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main
      id="main-content"
      className={s.root + " " + s.callback}
      data-theme="System"
    >
      <section className={s.dialog}>
        <h2 aria-live="polite">{title}</h2>
        {title === "Sign-in cancelled" && (
          <p>
            Close this tab to return to your document. You can try again or
            continue as a guest.
          </p>
        )}
        {title === "Link unavailable" && (
          <p>
            Request a fresh link and open it in the same browser where you
            started.
          </p>
        )}
        {title === "Choose a new password" && (
          <form method="post" onSubmit={changePassword}>
            <fieldset disabled={busy}>
              <label>
                New password
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </label>
              <label>
                Confirm password
                <input
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </label>
              <button className={s.primary} type="submit">
                Update password
              </button>
            </fieldset>
            {error && <p role="alert">{error}</p>}
          </form>
        )}
        {(title === "Signed in" || title === "Password updated") && (
          <p>You can close this tab and return to your original document.</p>
        )}
        <Link href="/">Go to Chat to PDF</Link>
      </section>
    </main>
  );
}
