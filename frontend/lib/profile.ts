"use client";

import { useEffect, useState } from "react";

import { supabase } from "./supabase";
import { useSession } from "./use-session";
import { setTeamId, useTeamId } from "./use-team-id";

/**
 * Keeping your team ID with your account instead of just this browser.
 *
 * This is the entire point of signing in. Without it an account is a login
 * button that does nothing: the site would still work, you would still be
 * connected, and the sign-in would have bought you precisely nothing.
 *
 * The reconciliation rule when the two disagree: **the browser wins.** Someone
 * who has just typed an ID in has expressed a preference; someone who signed
 * in on a new phone has not. So a local ID is pushed up, and a stored one is
 * only adopted when there is nothing local to overwrite.
 */

export type SyncState = "idle" | "syncing" | "synced" | "error";

export function useProfileSync(): { state: SyncState; message: string | null } {
  const { session } = useSession();
  const localTeamId = useTeamId();
  const [state, setState] = useState<SyncState>("idle");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const client = supabase();
    if (!client || !session) return;

    let cancelled = false;

    async function reconcile() {
      setState("syncing");

      const { data, error } = await client!
        .from("profiles")
        .select("fpl_team_id")
        .eq("id", session!.user.id)
        .maybeSingle();

      if (cancelled) return;

      if (error) {
        setState("error");
        setMessage("Could not reach your saved settings.");
        return;
      }

      const stored: string | null = data?.fpl_team_id ?? null;

      if (localTeamId && localTeamId !== stored) {
        const { error: writeError } = await client!
          .from("profiles")
          .upsert({ id: session!.user.id, fpl_team_id: localTeamId });

        if (cancelled) return;
        setState(writeError ? "error" : "synced");
        setMessage(writeError ? "Could not save your team ID." : null);
        return;
      }

      if (!localTeamId && stored) {
        setTeamId(stored);
      }

      setState("synced");
      setMessage(null);
    }

    void reconcile();
    return () => {
      cancelled = true;
    };
  }, [session, localTeamId]);

  // Derived rather than reset inside the effect: signing out should show
  // nothing in progress, and leaving a stale "synced" behind would claim a
  // save that belongs to somebody else's session.
  return session ? { state, message } : { state: "idle", message: null };
}
