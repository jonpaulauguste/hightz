import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

/**
 * Where an OAuth provider and an email confirmation link come back to.
 *
 * Supabase hands over a one-time code; this trades it for a session. The
 * exchange has to happen on the server because it sets the session cookies,
 * which is also the only part of the whole auth flow that is not static.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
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

  return NextResponse.redirect(new URL(next, url.origin));
}
