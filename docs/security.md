# Security

What this app actually exposes, what protects it, and — as much as anything —
what is deliberately not here.

## The shape of the thing

Most security advice assumes an app with accounts, a database and a session.
For most of this site there are none of those, and that absence is the single
biggest thing keeping it safe.

Accounts are the one exception, and they are deliberately narrow: **optional,
additive, and holding one field.** Nothing is behind a login, an unconfigured
deployment has no auth at all, and the only thing stored against an account is
an FPL team ID — which is public on the official site anyway. Passwords are
handled by Supabase and never touch this codebase. See
[auth.md](auth.md) for the setup and the known limits.

Three things run:

- **A static site.** Pages are built from JSON committed by a scheduled
  pipeline. No server executes anything per visitor.
- **Six read-only proxy routes** under `/api`. They exist because the FPL API
  sends no CORS headers, so a browser cannot call it directly. They take a
  numeric id, fetch a public FPL endpoint, and return trimmed JSON. They accept
  no request body, write nothing, and store nothing.
- **One auth callback** at `/auth/callback`, which trades an OAuth code for a
  session and redirects. It refuses any redirect target outside this site — a
  callback that honours `?next=https://elsewhere` is an open redirect — is rate
  limited like every other route, and verifies the result with `getUser()`
  before trusting the cookie it has just written.
- **`proxy.ts`**, which renews the session before a page renders. Next 16
  renamed the `middleware` convention to `proxy`; this is that file.

The attack surface is therefore: what a visitor can put in a URL, what they can
put in their own browser storage, and what those routes will do on their behalf.

## What protects it

### Input validation

Every id in a route path goes through `parseId()`, which accepts a plain
positive integer of at most twelve digits and rejects everything else —
including `../`, encoded traversal, `1e3`, negatives and whitespace. Without it
the proxy would be a server-side request forgery gadget: whatever appeared in
the path would be interpolated into an upstream URL. Tested in
`frontend/tests/security.test.ts`.

Values read back out of `localStorage` are validated on the way out, not cast.
`localStorage` is writable by anyone at the keyboard and survives across
releases, so what comes back is untrusted input that happens to have been
written by us. Team and league ids are checked against a digits-only pattern;
a saved squad is fully re-derived by `normalise()`, which drops unknown player
ids, resizes arrays and clears a captain who is no longer in the eleven.

### SQL

Every value is bound with `?`. SQLite cannot parameterise a table or column
name, so those are formatted in — and `_identifier()` refuses anything that is
not letters, digits and underscores before that happens. Today every identifier
is a literal in our own code, which is a fact about the current callers rather
than a property of the function; the guard is what stops that changing quietly.

There is no user-facing SQL surface at all. The database is a local file used
by a batch pipeline, never by a request.

### Verifying a session, rather than reading one

`getSession()` decodes whatever cookie it is handed. `getUser()` asks the auth
server whether that token is real. On a server the difference is the whole
point, because a cookie is something the client sends — so both server-side
touchpoints, `proxy.ts` and the auth callback, call `getUser()`.

The one `getSession()` left is in `lib/use-session.ts`, in the browser, where
its answer decides whether to draw a sign-in form. Someone who forges it gets
a different button. Every real permission is decided by row-level security in
Postgres, which checks a token the database verified itself.

### Escaping

React escapes text nodes, and nothing in the codebase uses
`dangerouslySetInnerHTML`, `eval` or `new Function`. This matters more than it
looks: mini-league tables render **other people's** team and manager names,
which are user-generated content from strangers.

### Rate limiting and abuse

The routes are priced by what they cost *us*, not by how many requests they
are. Loading a page is two upstream calls; scoring a mini-league is one per
manager, up to fifty. A flat request limit would allow either thirty requests
or fifteen hundred upstream calls a minute depending on which URL was chosen.
Each route declares a cost and spends from one per-IP budget.

Fan-out is capped: a league table scores at most fifty entries, at most six
requests in flight, and the result is cached for thirty seconds so a whole
family refreshing at once costs one upstream call.

**Known limit:** the budget lives in memory, and serverless instances do not
share memory, so it caps abuse per instance rather than globally. That is
enough to stop a naive loop and costs nothing. A real limit needs shared state
(Vercel KV, Upstash) and is worth adding if this ever goes public.

### Headers

Set in `frontend/next.config.ts` for every path:

| Header | Why |
|---|---|
| `Content-Security-Policy` | `default-src 'self'`; the only external origins allowed are the Premier League image CDN and, when accounts are switched on, the Supabase project |
| `Strict-Transport-Security` | Two years, subdomains, preload — the browser refuses to try HTTP at all |
| `X-Frame-Options: DENY` + `frame-ancestors 'none'` | No framing this under a fake "connect your team" overlay |
| `X-Content-Type-Options: nosniff` | No MIME guessing |
| `Referrer-Policy` | Origin only — a shared referrer never carries which league or player was being viewed |
| `Permissions-Policy` | No camera, microphone or location; nothing here needs them |
| `Cross-Origin-Resource-Policy` | No third-party site can read a proxy response |

The CSP allows `'unsafe-inline'` for scripts. Next injects inline bootstrap
scripts into every page, and the strict alternative — per-request nonces —
requires middleware, which forces every page to render dynamically and trades
the whole static-first architecture away. The measure mainly contains *injected*
scripts, and there is nowhere here to inject one: no user-generated HTML, no
`dangerouslySetInnerHTML`, no database to poison.

### Row-level security

`profiles` holds one row per person and has RLS enabled, with policies for
select, insert and update all keyed on `auth.uid() = id`. Insert matters as
much as the others: without it a first sign-in cannot create its own row, and
the sync would fail silently for every new account. Upsert needs both insert
and update, and has both.

There is deliberately no delete policy — removing a profile happens by deleting
the auth user, which cascades. `0002` revokes the privilege outright rather
than leaving it to the absence of a policy, revokes everything from `anon`, and
extends the `updated_at` trigger to inserts so the column cannot be backdated
by a client.

### Dependencies

`npm audit --audit-level=high` and `pip-audit --strict` run on every CI build,
so a published advisory fails the build rather than waiting for someone to
check. Both are currently clean.

## Your team ID

**Sharing a link does not share your team.** No page reads the team ID from
the URL and no query parameter carries it, so someone opening a link you sent
sees the connect prompt, not your squad.

Signed out, the ID lives in `localStorage` and nowhere else. Signed in, it is
also stored against your account — one row, readable only by you, enforced by
row-level security in the database rather than by the client asking nicely.

**But the ID itself is not a secret.** It is in the address bar of your own
team on the official FPL site, and anyone who knows it can see your picks
there — or through these routes. That is how the game works: FPL squads are
public once a deadline passes. What is protected is that Hightz never puts your
ID somewhere it can be picked up.

Hightz never asks for an FPL email or password, and `/my-team/` — the one
endpoint that needs a login, and the only one carrying pending transfers — is
deliberately not proxied.

## What does not apply, and why

Checklists written for apps with accounts include a lot that has no equivalent
here. Recorded so the absence is a decision rather than an oversight:

| Item | Status |
|---|---|
| Hide API keys | The FPL API needs none. The Supabase anon key is public by design — it identifies the project, and row-level security decides what it can read. The service role key is never used in this repository. No secrets have ever been committed; verified against the full git history. |
| Public database key / row-level security | **Now applies.** `profiles` has RLS enabled with policies limiting every operation to `auth.uid() = id`, so the anon key cannot read anyone else's row. Enforced in the database, not the client. |
| Encrypt sensitive data | The only personal datum is a team ID, which is public on the FPL site. Encrypting it client-side would ship the key in the bundle — theatre, not security. |
| Secure session cookies | Sessions are held in cookies by `@supabase/ssr`'s browser client, and refreshed server-side by `proxy.ts` before every page render. They are not httpOnly — the client library has to be able to read them — so a strict CSP and the absence of any user-generated HTML remain the defence against XSS. |
| Hash passwords | Supabase hashes them with bcrypt in tables the anon key cannot read. No password handling code exists here — which is the main reason to use a provider rather than roll it. |
| Rate limit login | Supabase rate limits sign-up and password attempts per IP. Our own limiter covers the FPL proxy routes. |
| Restrict file uploads | No uploads. No route accepts a request body. |
| Purge git secrets | History scanned for keys, tokens, credentials and `.env` files: clean. Nothing to purge. |

## If this goes public

In rough order of value:

1. Shared-state rate limiting, so the budget holds across serverless instances.
2. A CSP nonce, if the static-first tradeoff ever stops being worth it.
3. Alerting on upstream 429s, which is what abuse would look like from here.
