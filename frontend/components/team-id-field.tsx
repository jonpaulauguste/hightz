"use client";

import { useState } from "react";

import { setTeamId, useTeamId } from "@/lib/use-team-id";

const VALID = /^\d{1,12}$/;

/**
 * The team ID box used beside a page's own "load my team" action.
 *
 * The ID is entered once, anywhere on the site, and saved in this browser:
 * after that every page uses it and this shows it instead of asking again,
 * with a way to change it. A new ID typed here is saved for the whole site,
 * the same as connecting on My team.
 */
export function TeamIdField({
  action,
  onLoad,
  onInvalid,
}: {
  /** The button's label, e.g. "Load my team". */
  action: string;
  onLoad: (id: string) => void;
  onInvalid: () => void;
}) {
  const teamId = useTeamId();
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const id = input.trim();
    if (!VALID.test(id)) {
      onInvalid();
      return;
    }
    setTeamId(id);
    setInput("");
    setEditing(false);
    onLoad(id);
  }

  if (teamId !== null && !editing) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onLoad(teamId)}
          className="rounded-md border border-lime bg-lime px-3 py-1.5 text-sm font-semibold text-ink hover:bg-lime-sunk"
        >
          {action}
        </button>
        <span className="font-mono text-xs text-faint">
          Team <span className="text-dim">{teamId}</span>
        </span>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="link-rule font-mono text-xs text-faint hover:text-chalk"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <input
        inputMode="numeric"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="FPL team ID"
        aria-label="FPL team ID"
        autoFocus={editing}
        className="w-36 rounded-md border border-line-bright bg-ink px-2.5 py-1.5 font-mono text-sm placeholder:text-faint focus:border-lime focus:outline-none"
      />
      <button
        type="submit"
        className="rounded-md border border-lime bg-lime px-3 py-1.5 text-sm font-semibold text-ink hover:bg-lime-sunk"
      >
        {action}
      </button>
      {editing && (
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="link-rule font-mono text-xs text-faint hover:text-chalk"
        >
          Cancel
        </button>
      )}
    </form>
  );
}
