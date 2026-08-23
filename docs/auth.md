# Accounts

Signing in is **optional and additive**. Every page works signed out, exactly
as it did before accounts existed, and nothing is behind a login. What an
account buys you is one thing: your FPL team ID follows you between devices
instead of living in one browser's localStorage.

That constraint is enforced in code, not by convention — without the two
environment variables there is no Supabase client, the sign-in panel does not
render, and the build is unchanged. A fork with no `.env.local` still works.

## Setting it up

Ten minutes, entirely on free tiers. Nothing here costs money, and nothing
here ever will — see the note on Apple at the bottom.

### 1. Make the project

[supabase.com](https://supabase.com) → sign in → **New project**.

- **Name:** hightz
- **Database password:** click Generate, then save it in your password
  manager. You will not need it for this, but you cannot see it again.
- **Region:** whichever is closest to you.

It takes a couple of minutes to provision. Wait for the dashboard.

### 2. Copy the two keys

Left sidebar → the **cog** at the bottom (Project Settings) → **API keys**.

You want two values:

| On the page | Goes in |
|---|---|
| **Project URL** (`https://abcdefg.supabase.co`) | `NEXT_PUBLIC_SUPABASE_URL` |
| **anon** / **public** key (a long `eyJ…` string) | `NEXT_PUBLIC_SUPABASE_ANON_KEY` |

There is a third key on that page called **service_role**, marked secret.
**Do not copy that one anywhere.** It bypasses every access rule in the
database. The anon key is the one meant to be public.

In the project, copy `frontend/.env.example` to `frontend/.env.local` and
paste them in:

```bash
cp frontend/.env.example frontend/.env.local
```

```
NEXT_PUBLIC_SUPABASE_URL=https://abcdefg.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
```

`.env.local` is gitignored. Restart `npm run dev` — these are read at startup,
so a running server will not pick them up.

### 3. Create the table

Left sidebar → **SQL Editor** → **New query**. Open
`supabase/migrations/0001_profiles.sql` in this repo, paste the whole thing in,
and press **Run**.

You should see "Success. No rows returned". That is correct — it creates a
table rather than reading one.

Then run `supabase/migrations/0002_profiles_hardening.sql` the same way. It
tightens the grants, extends the `updated_at` trigger to inserts, and states
explicitly that nobody may delete a row.

To check it worked: **Table Editor** → you should see `profiles`, and a
**RLS enabled** badge next to it. That badge is the important part. Without it
the anon key could read every row in the table.

### 4. Tell Supabase where to send people back to

**Authentication** → **URL Configuration**.

- **Site URL:** `https://your-project.vercel.app`
- **Redirect URLs** → Add URL, twice:
  - `https://your-project.vercel.app/auth/callback`
  - `http://localhost:3000/auth/callback`

Miss the localhost one and Google sign-in will work in production and fail
silently on your own machine, which is a confusing hour to spend.

### 5. Email and password — already working

**Authentication** → **Sign In / Providers** → Email is on by default.

Leave **Confirm email** on. With it off, anyone can sign up as anyone.

Try it: `npm run dev`, go to `/account`, create an account, check your inbox.

### 6. Google

The fiddliest step, and free.

**In Supabase:** Authentication → Sign In / Providers → **Google** → enable it.
Copy the **Callback URL** it shows you — it looks like
`https://abcdefg.supabase.co/auth/v1/callback`.

**In Google:** [console.cloud.google.com](https://console.cloud.google.com) →
create a project → **APIs & Services** → **OAuth consent screen**. Pick
External, fill in an app name and your email, save.

Then **Credentials** → **Create credentials** → **OAuth client ID** → **Web
application**:

- **Authorised JavaScript origins:** `https://abcdefg.supabase.co`
- **Authorised redirect URIs:** the callback URL you copied from Supabase

Create it, and copy the **Client ID** and **Client secret** back into the
Supabase Google provider page. Save.

While the consent screen is in Testing mode, only accounts you add under
**Test users** can sign in. Publish it when you want anyone to.

### 7. Vercel

Settings → **Environment Variables**. Add the same two variables, for all
environments.

`NEXT_PUBLIC_` values are baked in at build time, so **redeploy** afterwards —
adding them to an existing deployment changes nothing until it rebuilds.

### If something does not work

| What you see | Almost always |
|---|---|
| "Accounts are not switched on" | `.env.local` missing, or the dev server was not restarted |
| Google sends you to a Supabase error page | The redirect URI in Google does not exactly match the callback URL Supabase showed you |
| Signed in but the team ID does not save | Step 3 did not run — check `profiles` exists in Table Editor |
| Works locally, not on Vercel | Variables added but not redeployed, or the Vercel URL is missing from Redirect URLs |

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
- `app/auth/callback/route.ts` — trades the one-time code for a session. It
  refuses to redirect anywhere outside this site, because a callback that
  honours `?next=https://elsewhere` is an open redirect and a convincing
  phishing hop; it is rate limited like every other route; and it verifies the
  result with `getUser()` before trusting the cookie it has just written.
- `proxy.ts` — renews the session before each page renders, so a tab left open
  overnight does not quietly lose its login. Next 16 renamed the `middleware`
  convention to `proxy`; the behaviour is identical. It calls `getUser()`, not
  `getSession()`, and returns immediately when no Supabase project is
  configured.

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

## Why there is no Apple sign-in

Sign in with Apple requires a Services ID and a signing key, and both need the
**Apple Developer Program at £79 a year**. There is no free tier for it. Since
nothing else in this project costs anything, it is left out rather than left
in as a disabled button implying it is one setting away. Anyone who would have
used it can use Google or an email address.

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
