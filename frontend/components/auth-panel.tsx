"use client";

import { useState } from "react";

import { AUTH } from "@/content/copy";
import { useProfileSync } from "@/lib/profile";
import { authConfigured, callbackUrl, supabase } from "@/lib/supabase";
import { signOut, useSession } from "@/lib/use-session";
import { useTeamId } from "@/lib/use-team-id";

type Mode = "in" | "up";

/**
 * Providers we offer.
 *
 * Google only. Sign in with Apple needs the Apple Developer Program at £79 a
 * year, and nothing in this project costs money — so it is not here, rather
 * than sitting behind a flag pretending to be one setup step away.
 */
const OAUTH = [{ id: "google" as const, label: "Continue with Google" }];

/** Shared input styling, so the two fields cannot drift apart. */
const FIELD =
  "mt-2 w-full bg-ink-sunk border border-line-bright px-3.5 py-3 text-base text-chalk " +
  "placeholder:text-faint transition-colors focus:border-lime focus:outline-none " +
  "focus:ring-1 focus:ring-lime/40";

export function AuthPanel() {
  const { session, email } = useSession();
  const { state, message } = useProfileSync();
  const teamId = useTeamId();

  if (!authConfigured) {
    return (
      <div className="max-w-2xl">
        <Panel>
          <p className="text-sm leading-relaxed text-dim">{AUTH.unconfigured}</p>
        </Panel>
      </div>
    );
  }

  // Undefined means we have not finished reading the stored session. Showing
  // "Sign in" here would make an account look lost on every page load.
  if (session === undefined) {
    return (
      <div className="max-w-2xl">
        <Panel>
          <p className="font-mono text-sm text-faint">Checking…</p>
        </Panel>
      </div>
    );
  }

  if (session) {
    return (
      <div className="max-w-2xl">
        <SignedIn email={email} teamId={teamId} state={state} message={message} />
      </div>
    );
  }

  return <SignInForm />;
}

/**
 * The card everything sits in.
 *
 * The background is two very large, very faint radial washes of the accent
 * behind a fine grid. It reads as texture rather than decoration at normal
 * viewing distance, which is the only kind of ornament this design allows —
 * and it is drawn with inline gradients rather than an image so there is
 * nothing to download and nothing to go missing.
 */
function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative overflow-hidden border border-line bg-ink-raised">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage:
            "radial-gradient(70rem 30rem at 15% -10%, rgba(199,245,63,0.10), transparent 60%)," +
            "radial-gradient(50rem 25rem at 110% 110%, rgba(199,245,63,0.06), transparent 55%)",
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.5]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(43,50,56,0.35) 1px, transparent 1px)," +
            "linear-gradient(to bottom, rgba(43,50,56,0.35) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(60rem 30rem at 30% 0%, black, transparent 75%)",
          WebkitMaskImage: "radial-gradient(60rem 30rem at 30% 0%, black, transparent 75%)",
        }}
      />

      {/* A hairline of accent along the top edge, the same device the cards
          elsewhere use down their left. */}
      <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-lime/50" />

      <div className="relative p-6 sm:p-8">{children}</div>
    </div>
  );
}

function SignedIn({
  email,
  teamId,
  state,
  message,
}: {
  email: string | null;
  teamId: string | null;
  state: string;
  message: string | null;
}) {
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="kicker">Signed in as</div>
          <div className="mt-2 flex items-center gap-3">
            <span
              aria-hidden
              className="grid size-9 shrink-0 place-items-center border border-lime/40 bg-lime/10 font-display text-sm font-bold text-lime"
            >
              {(email ?? "?").slice(0, 1).toUpperCase()}
            </span>
            <span className="font-display text-lg font-semibold tracking-tight break-all">
              {email}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void signOut()}
          className="shrink-0 border border-line-bright px-4 py-2 font-display text-sm text-dim transition-colors hover:border-flare hover:text-flare"
        >
          Sign out
        </button>
      </div>

      <p className="mt-6 max-w-2xl text-sm leading-relaxed text-dim">
        {teamId ? AUTH.signedInWithTeam : AUTH.signedInNoTeam}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {teamId && (
          <span className="inline-flex items-center gap-2 border border-line-bright bg-ink px-3 py-1.5">
            <span className="kicker !text-[0.5625rem]">Team</span>
            <span className="font-mono text-sm tabular-nums text-chalk">{teamId}</span>
          </span>
        )}

        {state === "syncing" && (
          <span className="font-mono text-xs text-faint">Saving…</span>
        )}
        {state === "synced" && teamId && (
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-lime">
            <span aria-hidden className="size-1.5 bg-lime" />
            Saved to your account
          </span>
        )}
        {state === "error" && message && (
          <span className="font-mono text-xs text-flare">{message}</span>
        )}
      </div>
    </Panel>
  );
}

function SignInForm() {
  const [mode, setMode] = useState<Mode>("in");
  const [emailValue, setEmailValue] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function oauth(provider: "google") {
    const client = supabase();
    if (!client) return;

    const { error: authError } = await client.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl() },
    });

    if (authError) setError(authError.message);
  }

  return (
    <div className="max-w-md">
      <Panel>
        <ModeToggle mode={mode} onChange={setMode} onReset={() => {
          setError(null);
          setNotice(null);
        }} />

        <form onSubmit={submit} className="mt-7 space-y-5">
          <div>
            <label htmlFor="auth-email" className="kicker block">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              value={emailValue}
              onChange={(e) => setEmailValue(e.target.value)}
              className={FIELD}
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
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={FIELD}
            />
            {mode === "up" && (
              <p className="mt-2 font-mono text-[0.625rem] text-faint">{AUTH.passwordHint}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full bg-lime px-5 py-3 font-display font-bold text-ink transition-colors hover:bg-lime-sunk disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "…" : mode === "in" ? "Sign in" : "Create account"}
          </button>
        </form>

        {error && (
          <p className="mt-4 border-l-2 border-flare pl-3 text-sm text-flare">{error}</p>
        )}
        {notice && <p className="mt-4 border-l-2 border-lime pl-3 text-sm text-lime">{notice}</p>}

        <div className="mt-8 flex items-center gap-4">
          <span className="h-px flex-1 bg-line-bright" />
          <span className="kicker !text-[0.5625rem]">or</span>
          <span className="h-px flex-1 bg-line-bright" />
        </div>

        <div className="mt-5 space-y-2">
          {OAUTH.map((provider) => (
            <button
              key={provider.id}
              type="button"
              onClick={() => void oauth(provider.id)}
              className="flex w-full items-center justify-center gap-3 border border-[#dadce0] bg-white px-5 py-3 font-display text-sm font-medium text-[#1f1f1f] transition-colors hover:bg-[#f7f8f8]"
            >
              <GoogleMark />
              {provider.label}
            </button>
          ))}
        </div>
      </Panel>

      <p className="mt-6 text-xs leading-relaxed text-faint">{AUTH.privacy}</p>
    </div>
  );
}

/** Pill toggle between signing in and signing up. */
function ModeToggle({
  mode,
  onChange,
  onReset,
}: {
  mode: Mode;
  onChange: (mode: Mode) => void;
  onReset: () => void;
}) {
  const options: Array<[Mode, string]> = [
    ["in", "Sign in"],
    ["up", "Create account"],
  ];

  return (
    <div
      role="tablist"
      aria-label="Sign in or create an account"
      className="grid grid-cols-2 border border-line-bright bg-ink p-1"
    >
      {options.map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={mode === value}
          onClick={() => {
            onChange(value);
            onReset();
          }}
          className={`px-4 py-2 font-display text-sm transition-colors ${
            mode === value
              ? "bg-lime font-bold text-ink"
              : "text-dim hover:text-chalk"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Google's mark, inline.
 *
 * Drawn as SVG rather than fetched: the CSP allows images only from our own
 * origin and the Premier League CDN, and widening it for one 20px logo would
 * be a poor trade.
 */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
