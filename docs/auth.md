# Accounts

Signing in is **optional and additive**. Every page works signed out, exactly
as it did before accounts existed, and nothing is behind a login. What an
account buys you is one thing: your FPL team ID follows you between devices
instead of living in one browser's localStorage.

That constraint is enforced in code, not by convention — without the two
environment variables there is no Supabase client, the sign-in panel does not
render, and the build is unchanged. A fork with no `.env.local` still works.

## Setting it up

About ten minutes, all on free tiers.

**1. Create the project.** [supabase.com](https://supabase.com) → New project.
The free tier is enough; note the database password somewhere safe.

**2. Copy the keys.** Project Settings → API. Copy them into `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=https://yourproject.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
```

Both are public by design and ship to the browser. The anon key identifies the
project; what a holder of it can read is decided by row-level security, not by
keeping it secret. **The service role key bypasses those policies — it must
never go in this file, the frontend, or Vercel's client-side env.**

**3. Create the table.** Paste `supabase/migrations/0001_profiles.sql` into the
SQL editor and run it, or `supabase db push` if you have the CLI. This creates
`profiles` and — the important half — turns on row-level security with policies
that let each person touch only their own row.

**4. Set the redirect URLs.** Authentication → URL Configuration:

- Site URL: `https://your-domain.vercel.app`
- Redirect URLs: `https://your-domain.vercel.app/auth/callback` and
  `http://localhost:3000/auth/callback`

Without the localhost entry, OAuth works in production and silently fails in
development.

**5. Email and password** works immediately. Leave "Confirm email" on in
Authentication → Providers unless you enjoy signup spam.

**6. Google.** Create OAuth credentials in the Google Cloud console, set the
authorised redirect URI to the one Supabase shows you on its Google provider
page, and paste the client ID and secret back. Free.

**7. Apple — this one costs money.** Sign in with Apple needs a Services ID and
a signing key, and both require the **Apple Developer Program at £79/$99 a
year**. There is no free path; Apple does not offer one. The button is
therefore hidden unless you opt in:

```
NEXT_PUBLIC_APPLE_SIGN_IN=true
```

Everything else on this list is free, so this is the only part of the project
that would ever cost anything. It is entirely reasonable to skip it — most
people signing in with Apple can sign in with Google or an email address.

**8. Vercel.** Add the same variables under Settings → Environment Variables.
`NEXT_PUBLIC_` values are baked in at build time, so redeploy after adding them.

## How it works

- `lib/supabase.ts` — one client per tab, or null when unconfigured.
- `lib/use-session.ts` — the session, with three states rather than two:
  signed in, signed out, and *not yet known*. The third stops an account
  looking lost for the half-second before stored credentials are read.
- `lib/profile.ts` — reconciles the team ID in this browser with the one on the
  account. **The browser wins.** Someone who has just typed an ID in has
  expressed a preference; someone who signed in on a new phone has not. So a
  local ID is pushed up, and a stored one is adopted only when there is nothing
  local to overwrite.
- `app/auth/callback/route.ts` — the only non-static part of the flow. It
  trades the one-time code for a session, and refuses to redirect anywhere
  outside this site, because a callback that honours `?next=https://elsewhere`
  is an open redirect and a convincing phishing hop.

## What is stored, and what is not

One row per person: their user id, their FPL team ID, and when it changed.
That is the whole schema.

Passwords are never stored by this project — Supabase's auth schema holds them,
hashed with bcrypt, in tables the anon key cannot read. There is no password
handling code here to get wrong, which is the main argument for using a
provider at this scale rather than rolling it.

An FPL team ID is not a secret; it is in the address bar of your own team on
the official site. It is stored because it is *tedious to retype*, not because
it is sensitive.

## Known limits

**Sessions live in browser storage, not an httpOnly cookie.** A cookie set by
the server would be out of reach of JavaScript and therefore safer against
XSS — but it needs middleware on every request, which makes every page render
dynamically and gives up the static-first architecture the whole site is built
on. The mitigations that make this an acceptable trade are real: a strict CSP,
no `dangerouslySetInnerHTML` anywhere, and no user-generated HTML for an
attacker to inject into. If the site ever renders untrusted markup, revisit
this first.

**Rate limiting on sign-in is Supabase's, not ours.** It caps sign-up and
password attempts per IP by default. Our own limiter covers the FPL proxy
routes only.
