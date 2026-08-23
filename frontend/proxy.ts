import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Refreshing the Supabase session before every page render.
 *
 * **Why this file is called `proxy` and not `middleware`.** Next.js 16
 * deprecated the `middleware` convention and renamed it to `proxy`; the
 * behaviour is identical and `middleware.ts` still works, but it warns. Named
 * for the version actually installed rather than the one in every tutorial.
 *
 * **What it does.** Access tokens are short-lived. Without something renewing
 * them, a tab left open — or a visitor coming back the next morning — finds
 * their session quietly gone, because nothing on a static page is going to
 * refresh a cookie. Calling `getUser()` here does that renewal, and writes the
 * new cookies onto the response.
 *
 * `getUser()`, never `getSession()`. `getSession()` decodes whatever cookie it
 * is handed and believes it; `getUser()` asks the auth server whether the
 * token is real. On the server the difference is the whole point — a cookie is
 * something the client sends, and anything trusting it without verification is
 * trusting the client.
 *
 * **It stays optional.** With no Supabase project configured this returns
 * immediately, so a deployment without accounts pays nothing and behaves
 * exactly as it did before any of this existed.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) return NextResponse.next();

  // This response is the one that must be returned. Building a fresh
  // NextResponse later would drop the refreshed cookies set below, and the
  // session would expire anyway — the classic way this gets written wrong.
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // The call itself is the point: it validates the token and, if it is close
  // to expiry, issues a new one through setAll above. The user is not needed
  // here — nothing in this app is gated, so there is nobody to redirect.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  /*
   * Everything except the things that must never wait on an auth round trip:
   * static chunks, optimised images, the favicon and the JSON the pages are
   * built from. Without the exclusions this would run on every CSS and image
   * request, which is slow and buys nothing.
   */
  matcher: ["/((?!_next/static|_next/image|favicon.ico|data/|.*\\.(?:png|jpg|svg|ico|json)$).*)"],
};
