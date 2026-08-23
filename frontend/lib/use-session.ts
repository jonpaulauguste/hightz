"use client";

import type { Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

import { authConfigured, supabase } from "./supabase";

export interface SessionState {
  /** null when signed out; undefined while we are still finding out. */
  session: Session | null | undefined;
  email: string | null;
}

/**
 * The current sign-in state.
 *
 * Three states, not two: signed in, signed out, and *not yet known*. The
 * difference matters — rendering "Sign in" for the half-second before the
 * stored session is read makes an account look lost every time a page loads.
 * Components wait on `undefined` rather than assuming it means signed out.
 */
export function useSession(): SessionState {
  // Whether accounts exist at all is known before the first render, so an
  // unconfigured deployment starts at "signed out" rather than setting it from
  // inside an effect and cascading a second render on every page.
  const [session, setSession] = useState<Session | null | undefined>(
    authConfigured ? undefined : null,
  );

  useEffect(() => {
    const client = supabase();
    if (!client) return;

    // getSession() rather than getUser() is correct *here* and wrong on a
    // server. It reads the stored token without asking the auth server whether
    // it is genuine, which is fine when the answer only decides whether to
    // render a sign-in form — a visitor who forges one gains a different
    // button, nothing more. Every actual permission is decided by row-level
    // security in the database, and the two server-side touchpoints (the
    // callback route and proxy.ts) both call getUser().
    //
    // Every update lands in a callback rather than synchronously in the effect
    // body, which is what keeps this from cascading a second render on mount.
    client.auth.getSession().then(({ data }) => setSession(data.session));

    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  return { session, email: session?.user.email ?? null };
}

/** Sign out and forget the session in this browser. */
export async function signOut(): Promise<void> {
  await supabase()?.auth.signOut();
}
