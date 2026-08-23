import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { clientKey, COST, rateLimit } from "@/lib/fpl-proxy";

/**
 * Where an OAuth provider and an email confirmation link come back to.
 *
 * Supabase hands over a one-time code; this trades it for a session. The
 * exchange has to happen on the server because it sets the session cookies.
 *
 * Rate limited like everything else that costs us an upstream call. A code
 * exchange is cheap for us and not free for Supabase, and this endpoint takes
 * an attacker-supplied `code` — so a loop firing guesses at it should be cut
 * off rather than politely forwarded on.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);

  if (!rateLimit(clientKey(request), COST.cheap)) {
    return NextResponse.redirect(new URL("/account?error=rate", url.origin));
  }

  const code = url.searchParams.get("code");

  // Only ever redirect within this site. Without the check, a crafted
  // `?next=https://elsewhere` turns the callback into an open redirect and a
  // convincing phishing hop.
  const requested = url.searchParams.get("next") ?? "/account";
  const next = requested.startsWith("/") && !requested.startsWith("//") ? requested : "/account";

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!code || !supabaseUrl || !anonKey) {
    return NextResponse.redirect(new URL("/account", url.origin));
  }

  const store = await cookies();
  const client = createServerClient(supabaseUrl, anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        for (const { name, value, options } of list) store.set(name, value, options);
      },
    },
  });

  const { error } = await client.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(new URL("/account?error=1", url.origin));
  }

  // Verify against the auth server rather than trusting the cookie we just
  // wrote. exchangeCodeForSession returning cleanly is not the same as holding
  // a session that validates, and this is the one place to find that out.
  const { data, error: userError } = await client.auth.getUser();
  if (userError || !data.user) {
    return NextResponse.redirect(new URL("/account?error=1", url.origin));
  }

  return NextResponse.redirect(new URL(next, url.origin));
}
