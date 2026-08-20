"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { setLeagueId } from "@/lib/use-league-id";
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
export function ConnectTeam() {
  const teamId = useTeamId();
  const [input, setInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  // Derived, not stored. Setting a loading flag synchronously inside the
  // effect below would trigger the cascading render this component is
  // deliberately avoiding.
  const loading = teamId !== null && result === null;

  useEffect(() => {
    if (teamId === null) return;

    const controller = new AbortController();

    // Every state update happens in a promise callback, never synchronously
    // in the effect body.
    fetch(`/api/entry/${encodeURIComponent(teamId)}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setResult({ status: "error", message: body.error ?? "Something went wrong." });
          return;
        }
        setResult({ status: "ok", data: body as Payload });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setResult({
          status: "error",
          message: "Could not reach the server. Check your connection and try again.",
        });
      });

    return () => controller.abort();
  }, [teamId]);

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

  function retry() {
    setResult(null);
  }

  function disconnect() {
    setResult(null);
    setFormError(null);
    setTeamId(null);
  }

  if (teamId === null) {
    return (
      <ConnectForm input={input} setInput={setInput} onSubmit={connect} error={formError} />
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
        <TeamSummary entry={result.data.entry} history={result.data.history} />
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
          className="bg-lime text-ink font-display font-bold px-5 py-2.5 hover:bg-lime-sunk transition-colors"
        >
          Connect
        </button>
      </form>

      {error && <p className="mt-4 text-sm text-flare">{error}</p>}

      <div className="mt-8 space-y-3 text-sm text-dim leading-relaxed">
        <p>
          <span className="text-chalk font-semibold">Where to find it:</span> open your team
          on the official FPL site and look at the address bar. The number in{" "}
          <span className="font-mono text-faint">/entry/1234567/</span> is your ID.
        </p>
        <p>
          It stays in your browser. Hightz has no accounts and no database, so there is
          nothing of yours stored anywhere else.
        </p>
        <p className="text-faint">
          Hightz will never ask for your FPL email or password. Anything that needs those —
          your pending transfers, your free transfer count — is not something this or any
          other third-party site can read.
        </p>
      </div>
    </div>
  );
}

function TeamSummary({ entry, history }: { entry: Entry; history: Payload["history"] }) {
  const past = history?.past ?? [];
  const current = history?.current ?? [];
  const leagues = entry.leagues?.classic ?? [];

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
          picks, captain and bench only become readable once Gameweek 1 kicks off — before
          then the FPL API does not expose them to anyone but you.
        </p>
      )}

      {leagues.length > 0 && (
        <section className="mt-12">
          <h3 className="kicker">Your mini-leagues</h3>
          <ul className="mt-3">
            {leagues.map((league) => (
              <li
                key={league.id}
                className="flex items-baseline justify-between gap-4 py-2.5 border-b border-line"
              >
                {/* Straight into the live table for that league, rather than
                    leaving the reader to find it and pick it again. */}
                <Link
                  href="/leagues"
                  onClick={() => setLeagueId(String(league.id))}
                  className="font-display font-semibold text-sm tracking-tight hover:text-lime transition-colors"
                >
                  {league.name}
                </Link>
                <span className="font-mono text-xs text-faint tabular-nums">
                  {league.entry_rank ? `#${league.entry_rank.toLocaleString("en-GB")}` : "—"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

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
