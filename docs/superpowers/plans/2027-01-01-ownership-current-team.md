# Ownership for the current team: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkboxes.

**Goal:** /ownership shows ownership and EO for all fifteen players of the team playing now.

**Architecture:** Pure helpers in `lib/eo.ts` decide the locked gameweek and build the squad rows. `components/ownership.tsx` holds the switch; `components/squad-exposure.tsx` renders the table.

**Tech Stack:** Next.js 16, TypeScript, vitest, Playwright, GitHub Actions.

**Spec:** `docs/superpowers/specs/2027-01-01-ownership-current-team-design.md`

## Global Constraints

- No new dependencies. Free tiers only.
- Reader-facing text lives in `content/copy.ts`; regenerate `docs/copy.md` with `npm run copy:doc`.
- Works on phone and desktop, WCAG 2.1 AA.

## Review Focus

- Deadline passed but site not rebuilt: L comes from the clock.
- Sample older than L: numbers are labelled with the sample's gameweek.
- No team ID, or no picks for L: an explanation, never an empty table.
- A player nobody in the band owns: "<1%", not 0% or a crash.
- A queued hourly run must not resample (checkout the branch tip).

### Task 1: Helpers

**Files:** modify `frontend/lib/eo.ts`; test `frontend/tests/eo.test.ts`

**Produces:**
- `lockedGameweek<T extends { id: number; deadline_time: string }>(gameweeks: T[], now: number): T | null`
- `squadRows(picks, band, positions: Map<number, Position>, { projected }?): { starters: SquadRow[]; bench: SquadRow[] }`, where `SquadRow = Exposure & { ownedShare: number | null }`

- [ ] Write tests: locked week at/around deadlines and before the first; XI ordered GKP, DEF, MID, FWD; bench keeps pick order; captain net; unsampled player `ownedShare === null`, `eo === 0`; projected EO used when asked.
- [ ] Run `npx vitest run tests/eo.test.ts`: fails (not exported).
- [ ] Implement on top of `exposure()`. Run again: passes. Commit.

### Task 2: The page

**Files:** modify `frontend/components/ownership.tsx`, `frontend/app/ownership/page.tsx`, `frontend/content/copy.ts`, `docs/copy.md`; create `frontend/components/squad-exposure.tsx`; test `frontend/e2e/ownership.spec.ts`

**Consumes:** Task 1.

- [ ] Write e2e with `page.clock` pinned after a deadline: opens on "playing now", fetches `/api/picks/{id}/{L}`, lists 15 players, switches to planned; older sample shows the waiting note; current sample does not; no team ID shows the prompt; axe passes.
- [ ] Run `npm run build && npx playwright test ownership`: fails.
- [ ] Implement. Run again: passes. Commit.

### Task 3: Hourly job

**Files:** modify `.github/workflows/refresh-eo.yml`

- [ ] Cron `20 * * * *`, checkout `ref: ${{ github.ref_name }}`, update the comment. Commit.

### Task 4: Verify

- [ ] `npm run lint && npm run typecheck && npm test && npm run build && npm run e2e`, `pytest`.
- [ ] Screenshot desktop and phone. Review the diff. Open the PR.
