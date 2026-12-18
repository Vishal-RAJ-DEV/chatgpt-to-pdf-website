"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { X } from "lucide-react";
import {
  authConfigured,
  authMessage,
  getClient,
  googleAvailable,
} from "@/lib/auth/client";
import s from "./studio.module.css";

type Mode = "Log in" | "Sign up" | "Reset password";
const waitingForGoogle = "Finish signing in with Google in the other tab.";
const unavailable =
  "Accounts aren’t configured on this site yet. You can still import and print as a guest.";

function GoogleButton({ onClick }: { onClick: () => void }) {
  const [state, setState] = useState<
    "checking" | "ready" | "disabled" | "offline"
  >("checking");
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    let active = true;
    googleAvailable(controller.signal)
      .then((enabled) => {
        if (active) setState(enabled ? "ready" : "disabled");
      })
      .catch(() => {
        if (active) setState("offline");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);
  if (state === "disabled")
    return <small>Google sign-in is not enabled. Use email below.</small>;
  if (state === "offline")
    return (
      <small>Google sign-in is unavailable. Reopen this dialog to retry.</small>
    );
  return (
    <button type="button" disabled={state !== "ready"} onClick={onClick}>
      Continue with Google
    </button>
  );
}

export function Account({
  onUser,
  trigger,
}: {
  onUser: (id: string | null) => void;
  trigger: React.RefObject<HTMLButtonElement | null>;
}) {
  const googleTab = useRef<Window | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<Mode>("Log in");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [visible, setVisible] = useState(false);
  const signup = mode === "Sign up";
  const reset = mode === "Reset password";

  useEffect(() => {
    if (!authConfigured) return;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    getClient()
      .then(({ auth }) => {
        if (disposed) return;
        const { data } = auth.onAuthStateChange((event, session) => {
          if (disposed) return;
          setUser(session?.user ?? null);
          onUser(session?.user.id ?? null);
          if (
            event === "SIGNED_OUT" ||
            event === "PASSWORD_RECOVERY" ||
            (event === "SIGNED_IN" && session)
          ) {
            dialog.current?.close();
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();
      })
      .catch(() => setError("Account access is temporarily unavailable."));
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [onUser]);

  useEffect(() => {
    // Browsers may also detach a cross-origin window. Never infer an auth
    // failure from this handle. Only Supabase events confirm a session.
    if (!visible || notice !== waitingForGoogle) return;
    const tab = googleTab.current;
    if (!tab) return;
    const timer = window.setInterval(() => {
      if (tab.closed) {
        setNotice("If sign-in didn’t finish, try Google again or use email.");
      }
    }, 500);
    return () => {
      window.clearInterval(timer);
      if (googleTab.current === tab) googleTab.current = null;
    };
  }, [visible, notice]);

  function change(next: Mode) {
    setMode(next);
    setError("");
    setNotice("");
  }
  function open(next: Mode) {
    change(next);
    setVisible(true);
    dialog.current?.showModal();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !authConfigured) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    const redirectTo = window.location.origin + "/auth/callback";
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const { auth } = await getClient();
      if (user) {
        const { error } = await auth.signOut({ scope: "local" });
        if (error) setError(authMessage(error));
      } else if (reset) {
        const { error } = await auth.resetPasswordForEmail(email, {
          redirectTo,
        });
        if (error) setError(authMessage(error));
        else
          setNotice(
            "If this account exists, open the reset email in this browser to choose a new password.",
          );
      } else if (signup) {
        const { error, data } = await auth.signUp({
          email,
          password,
          options: { emailRedirectTo: redirectTo },
        });
        if (error) setError(authMessage(error));
        else if (!data.session)
          setNotice(
            "Check your inbox for a verification link. Open it in this browser. If you already have an account, log in instead.",
          );
      } else {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) setError(authMessage(error));
      }
    } catch {
      setError(
        "Couldn’t reach the account service. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    if (googleTab.current && !googleTab.current.closed) {
      googleTab.current.focus();
      return;
    }
    // Open synchronously so the browser keeps the current Studio and imported data.
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setError("Allow pop-ups to continue with Google.");
      return;
    }
    popup.opener = null;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { auth } = await getClient();
      const { data, error } = await auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin + "/auth/callback",
          skipBrowserRedirect: true,
        },
      });
      if (error) throw error;
      popup.location.replace(data.url);
      googleTab.current = popup;
      setNotice(waitingForGoogle);
    } catch {
      popup.close();
      setError("Couldn’t start Google sign-in. Try again or use email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        ref={trigger}
        className={s.account}
        aria-haspopup="dialog"
        onClick={() => open("Log in")}
      >
        {user ? "Account" : "Log in"}
      </button>
      <dialog
        ref={dialog}
        className={s.dialog}
        aria-labelledby="account-heading"
        onClose={() => setVisible(false)}
      >
        <button
          className={s.close}
          aria-label="Close account dialog"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        {visible && (
          <>
            <h2 id="account-heading">{user ? "Your account" : mode}</h2>
            {!authConfigured ? (
              <p role="status">{unavailable}</p>
            ) : (
              <>
                <form onSubmit={submit} method="post">
                  <fieldset disabled={busy}>
                    {user ? (
                      <>
                        <p className={s.identity}>{user.email}</p>
                        <p>
                          Choose Save to My Files in PDF Studio for a private
                          copy. Local printing stays on this device.
                        </p>
                      </>
                    ) : (
                      <>
                        {!reset && <GoogleButton onClick={google} />}
                        <label>
                          Email
                          <input
                            type="email"
                            name="email"
                            required
                            autoComplete="email"
                            placeholder="you@example.com"
                          />
                        </label>
                        {!reset && (
                          <label>
                            Password
                            <input
                              key={mode}
                              name="password"
                              type="password"
                              required
                              minLength={signup ? 8 : undefined}
                              autoComplete={
                                signup ? "new-password" : "current-password"
                              }
                            />
                            {signup && (
                              <small>Use at least 8 characters.</small>
                            )}
                          </label>
                        )}
                      </>
                    )}
                    <button className={s.primary} type="submit">
                      {busy
                        ? "Please wait…"
                        : user
                          ? "Log out"
                          : signup
                            ? "Create account"
                            : reset
                              ? "Send reset link"
                              : "Log in"}
                    </button>
                  </fieldset>
                </form>
                {error && <p role="alert">{error}</p>}
                {notice && <p role="status">{notice}</p>}
                {!user && (
                  <div className={s.switches}>
                    {mode === "Log in" && (
                      <button
                        disabled={busy}
                        onClick={() => change("Reset password")}
                      >
                        Forgot password?
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        change(mode === "Log in" ? "Sign up" : "Log in")
                      }
                    >
                      {mode === "Log in" ? "Create account" : "Back to log in"}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
