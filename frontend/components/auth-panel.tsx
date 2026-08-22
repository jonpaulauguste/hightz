"use client";

import { useState } from "react";

import { AUTH } from "@/content/copy";
import { useProfileSync } from "@/lib/profile";
import { authConfigured, callbackUrl, supabase } from "@/lib/supabase";
import { signOut, useSession } from "@/lib/use-session";
import { useTeamId } from "@/lib/use-team-id";

type Mode = "in" | "up";

/** Providers we offer. Apple only appears when it has been set up — see docs. */
const OAUTH = [
  { id: "google" as const, label: "Continue with Google" },
  { id: "apple" as const, label: "Continue with Apple" },
];

const APPLE_ENABLED = process.env.NEXT_PUBLIC_APPLE_SIGN_IN === "true";

export function AuthPanel() {
  const { session, email } = useSession();
  const { state, message } = useProfileSync();
  const teamId = useTeamId();

  if (!authConfigured) {
    return (
      <p className="rule pt-6 text-sm text-dim max-w-2xl leading-relaxed">{AUTH.unconfigured}</p>
    );
  }

  // Undefined means we have not finished reading the stored session. Showing
  // "Sign in" here would make an account look lost on every page load.
  if (session === undefined) {
    return <p className="rule pt-6 font-mono text-sm text-faint">Checking…</p>;
  }

  if (session) {
    return (
      <div className="rule pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <div className="kicker">Signed in as</div>
            <div className="mt-1 font-display text-lg font-semibold tracking-tight">{email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="link-rule font-mono text-xs text-faint hover:text-flare"
          >
            Sign out
          </button>
        </div>

        <p className="mt-6 text-sm text-dim max-w-2xl leading-relaxed">
          {teamId ? AUTH.signedInWithTeam : AUTH.signedInNoTeam}
        </p>

        {state === "syncing" && (
          <p className="mt-3 font-mono text-xs text-faint">Saving your settings…</p>
        )}
        {state === "error" && message && <p className="mt-3 text-sm text-flare">{message}</p>}
        {state === "synced" && teamId && (
          <p className="mt-3 font-mono text-xs text-faint">
            Team {teamId} saved to your account.
          </p>
        )}
      </div>
    );
  }

  return <SignInForm />;
}

function SignInForm() {
  const [mode, setMode] = useState<Mode>("in");
  const [emailValue, setEmailValue] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const providers = OAUTH.filter((p) => p.id !== "apple" || APPLE_ENABLED);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const client = supabase();
    if (!client) return;

    setBusy(true);
    setError(null);
    setNotice(null);

    const credentials = { email: emailValue.trim(), password };
    const { error: authError } =
      mode === "in"
        ? await client.auth.signInWithPassword(credentials)
        : await client.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: callbackUrl() },
          });

    setBusy(false);

    if (authError) {
      setError(authError.message);
      return;
    }

    if (mode === "up") setNotice(AUTH.confirmEmail);
  }

  async function oauth(provider: "google" | "apple") {
    const client = supabase();
    if (!client) return;

    const { error: authError } = await client.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl() },
    });

    if (authError) setError(authError.message);
  }

  return (
    <div className="rule pt-6 max-w-md">
      <div className="flex">
        {(["in", "up"] as Mode[]).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => {
              setMode(option);
              setError(null);
              setNotice(null);
            }}
            aria-pressed={mode === option}
            className={`font-mono text-xs px-3 py-1.5 border -ml-px first:ml-0 transition-colors ${
              mode === option
                ? "bg-lime text-ink border-lime"
                : "border-line-bright text-dim hover:text-chalk"
            }`}
          >
            {option === "in" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="auth-email" className="kicker block">
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            required
            value={emailValue}
            onChange={(e) => setEmailValue(e.target.value)}
            className="mt-2 w-full bg-ink-raised border border-line-bright px-3 py-2.5 text-base placeholder:text-faint focus:border-lime focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="auth-password" className="kicker block">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            // Tells a password manager to offer a new one rather than an old
            // one, and lets the browser warn about a reused password.
            autoComplete={mode === "in" ? "current-password" : "new-password"}
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-2 w-full bg-ink-raised border border-line-bright px-3 py-2.5 text-base placeholder:text-faint focus:border-lime focus:outline-none"
          />
          {mode === "up" && (
            <p className="mt-2 font-mono text-[0.625rem] text-faint">{AUTH.passwordHint}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full bg-lime text-ink font-display font-bold px-5 py-2.5 hover:bg-lime-sunk disabled:opacity-50 transition-colors"
        >
          {busy ? "…" : mode === "in" ? "Sign in" : "Create account"}
        </button>
      </form>

      {error && <p className="mt-4 text-sm text-flare">{error}</p>}
      {notice && <p className="mt-4 text-sm text-lime">{notice}</p>}

      {providers.length > 0 && (
        <>
          <div className="mt-8 flex items-center gap-3">
            <span className="h-px flex-1 bg-line" />
            <span className="kicker">or</span>
            <span className="h-px flex-1 bg-line" />
          </div>

          <div className="mt-4 space-y-2">
            {providers.map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => void oauth(provider.id)}
                className="w-full border border-line-bright px-5 py-2.5 font-display text-sm text-chalk hover:border-lime transition-colors"
              >
                {provider.label}
              </button>
            ))}
          </div>
        </>
      )}

      <p className="mt-8 text-xs text-faint leading-relaxed">{AUTH.privacy}</p>
    </div>
  );
}
