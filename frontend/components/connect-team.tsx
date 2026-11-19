"use client";

import { useEffect, useState } from "react";

import { loadEntry } from "@/lib/entry-cache";
import { setTeamId, useTeamId } from "@/lib/use-team-id";

interface EntryLeague {
  id: number;
  name: string;
  entry_rank: number | null;
  entry_last_rank: number | null;
}

interface Entry {
  id: number;
  name: string;
  player_first_name: string;
  player_last_name: string;
  summary_overall_points: number | null;
  summary_overall_rank: number | null;
  summary_event_points: number | null;
  current_event: number | null;
  last_deadline_value: number | null;
  last_deadline_bank: number | null;
  leagues?: { classic?: EntryLeague[] };
}

interface HistorySeason {
  season_name: string;
  total_points: number;
  rank: number;
}

interface HistoryEvent {
  event: number;
  points: number;
  overall_rank: number;
  event_transfers: number;
  points_on_bench: number;
}

interface Payload {
  entry: Entry | null;
  history: { current?: HistoryEvent[]; past?: HistorySeason[] } | null;
}

type Result = { status: "ok"; data: Payload } | { status: "error"; message: string };

/**
 * Connect an FPL team by ID.
 *
 * The ID is kept in localStorage and nowhere else. It is not a secret, but it
 * is personal, and storing it client-side means there is no database to secure
 * and nothing of a reader's to leak.
 */
export function ConnectTeam({ children }: { children?: React.ReactNode }) {
  const teamId = useTeamId();
  const [input, setInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Derived, not stored. Setting a loading flag synchronously inside the
  // effect below would trigger the cascading render this component is
  // deliberately avoiding.
  const loading = teamId !== null && result === null;

  useEffect(() => {
    if (teamId === null) return;

    let current = true;

    // Every state update happens in a promise callback, never synchronously
    // in the effect body.
    loadEntry(teamId).then((loaded) => {
      if (!current) return;
      setResult(
        loaded.ok
          ? { status: "ok", data: loaded.body as Payload }
          : { status: "error", message: loaded.message },
      );
    });

    return () => {
      current = false;
    };
  }, [teamId, attempt]);

  function connect(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!/^\d{1,12}$/.test(trimmed)) {
      setFormError("Your team ID is the number in your FPL team URL. Digits only.");
      return;
    }
    setFormError(null);
    setResult(null);
    setInput("");
    setTeamId(trimmed);
  }

  // Clearing the result alone used to leave "Loading…" up for good: nothing
  // asked again. Bumping the attempt re-runs the effect.
  function retry() {
    setResult(null);
    setAttempt((n) => n + 1);
  }

  function disconnect() {
    setResult(null);
    setFormError(null);
    setTeamId(null);
  }

  if (teamId === null) {
    return (
      <div>
        <ConnectForm input={input} setInput={setInput} onSubmit={connect} error={formError} />
        {children}
      </div>
    );
  }

  return (
    <div>
      <div className="rule pt-4 flex flex-wrap items-baseline justify-between gap-4">
        <div className="font-mono text-xs text-faint">
          Team ID <span className="text-dim">{teamId}</span>
        </div>
        <button
          type="button"
          onClick={disconnect}
          className="link-rule font-mono text-xs text-faint hover:text-flare"
        >
          Disconnect
        </button>
      </div>

      {loading && <p className="mt-10 font-mono text-sm text-faint">Loading…</p>}

      {result?.status === "error" && (
        <div className="mt-10 border-l-2 border-flare pl-4">
          <p className="text-sm text-chalk">{result.message}</p>
          <button type="button" onClick={retry} className="link-rule mt-3 text-sm text-dim">
            Try again
          </button>
        </div>
      )}

      {result?.status === "ok" && result.data.entry && (
        <TeamSummary entry={result.data.entry} history={result.data.history}>
          {children}
        </TeamSummary>
      )}
    </div>
  );
}

function ConnectForm({
  input,
  setInput,
  onSubmit,
  error,
}: {
  input: string;
  setInput: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  error: string | null;
}) {
  return (
    <div className="max-w-2xl">
      <form onSubmit={onSubmit} className="rule pt-6 flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[14rem]">
          <label htmlFor="team-id" className="kicker block">
            Your FPL team ID
          </label>
          <input
            id="team-id"
            inputMode="numeric"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="1234567"
            className="mt-2 w-full bg-ink-raised border border-line-bright px-3 py-2.5 font-mono text-lg tabular-nums placeholder:text-faint focus:border-lime focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="hz-press bg-lime text-ink font-display font-bold px-5 py-2.5 hover:bg-lime-sunk"
        >
          Connect
        </button>
      </form>

      {error && <p className="mt-4 text-sm text-flare">{error}</p>}

      <p className="mt-4 text-sm text-faint leading-relaxed">
        It&apos;s the number in your FPL team&apos;s address:{" "}
        <span className="font-mono">/entry/1234567/</span>. Kept in this browser only; Hightz
        never asks for your FPL password.
      </p>
    </div>
  );
}

/** Summary first, then whatever the page puts in (live score, leagues), then history. */
function TeamSummary({
  entry,
  history,
  children,
}: {
  entry: Entry;
  history: Payload["history"];
  children?: React.ReactNode;
}) {
  const past = history?.past ?? [];
  const current = history?.current ?? [];

  const started = current.length > 0;

  return (
    <div className="mt-10">
      <h2 className="font-display text-[clamp(1.75rem,4vw,3rem)] font-black tracking-[-0.03em] leading-none">
        {entry.name}
      </h2>
      <p className="mt-2 text-dim">
        {entry.player_first_name} {entry.player_last_name}
      </p>

      <div className="mt-8 rule pt-4 flex flex-wrap gap-x-12 gap-y-4">
        <Figure
          label="Overall points"
          value={entry.summary_overall_points ?? null}
        />
        <Figure label="Overall rank" value={entry.summary_overall_rank ?? null} />
        <Figure
          label="Squad value"
          value={entry.last_deadline_value ?? null}
          format={(v) => `£${(v / 10).toFixed(1)}m`}
        />
        <Figure
          label="In the bank"
          value={entry.last_deadline_bank ?? null}
          format={(v) => `£${(v / 10).toFixed(1)}m`}
        />
      </div>

      {!started && (
        <p className="mt-8 border-l-2 border-lime pl-4 text-sm text-dim max-w-2xl leading-relaxed">
          <span className="text-chalk font-semibold">The season has not started.</span> Your
          picks show up here once Gameweek 1 kicks off.
        </p>
      )}

      {children}

      {past.length > 0 && (
        <section className="mt-12">
          <h3 className="kicker">Previous seasons</h3>
          <table className="mt-3 w-full max-w-md border-collapse">
            <tbody>
              {past.map((season) => (
                <tr key={season.season_name}>
                  <th
                    scope="row"
                    className="text-left py-2 border-b border-line font-mono text-sm text-dim"
                  >
                    {season.season_name}
                  </th>
                  <td className="text-right py-2 border-b border-line font-mono text-sm tabular-nums">
                    {season.total_points} pts
                  </td>
                  <td className="text-right py-2 border-b border-line font-mono text-sm tabular-nums text-faint">
                    #{season.rank.toLocaleString("en-GB")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  format,
}: {
  label: string;
  value: number | null;
  format?: (v: number) => string;
}) {
  return (
    <div>
      <div className="kicker">{label}</div>
      <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
        {value === null ? (
          <span className="text-faint">—</span>
        ) : format ? (
          format(value)
        ) : (
          value.toLocaleString("en-GB")
        )}
      </div>
    </div>
  );
}
