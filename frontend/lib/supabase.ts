"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The Supabase client, or null when the project is not configured.
 *
 * **Auth here is optional, and this is what makes that true.** Without the two
 * environment variables there is no client, the sign-in UI does not render,
 * and every page behaves exactly as it did before any of this existed. A
 * fork, a CI run and a local checkout with no `.env.local` all still build and
 * work — signing in is a feature, not a gate.
 *
 * Both variables are `NEXT_PUBLIC_` because both are meant to be public. The
 * anon key identifies the project and nothing else; what a holder of it can
 * actually read or write is decided by row-level security in the database, not
 * by keeping the key secret. The service role key bypasses those policies and
 * must never appear in this directory.
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const authConfigured = Boolean(url && anonKey);

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient | null {
  if (!authConfigured) return null;

  // One instance per tab. A second client would keep its own copy of the
  // session and the two would drift apart after a token refresh.
  client ??= createBrowserClient(url as string, anonKey as string);
  return client;
}

/** Where OAuth sends people back to. */
export function callbackUrl(next = "/account"): string {
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
}
