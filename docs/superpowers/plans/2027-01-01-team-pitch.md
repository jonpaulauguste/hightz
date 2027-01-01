# My Team live pitch: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Show the live gameweek on My Team as a pitch of point cards.

**Architecture:** Pure helpers in `lib/live-pitch.ts`; the live route also returns
each pick's scoring lines; presentational components draw pitch, card and sheet.

**Tech Stack:** Next.js 16, React 19, Tailwind 4, Vitest, Playwright, axe. No new dependencies.

**Spec:** [design](../specs/2027-01-01-team-pitch-design.md)

## Global Constraints
- DESIGN.md "Floodlight": lime only for interactive, yours or live; 11px type floor; tabular figures.
- WCAG 2.1 AA; 44px touch targets; respect reduced motion; no new motion.
- Must work at 360px and wide desktop with no sideways scroll; CLS under 0.1.

## Review Focus
- Player absent from the roster: still drawn (Task 1).
- Not yet played: dash, never 0 (Task 1).
- Bench Boost: the bench stays on the bench and shows its points (Task 1).
- A poll lands while the sheet is open: the sheet shows the new figures (Task 3).
- Long name on a narrow phone: truncated, no overflow (Task 4).

### Task 1: Pitch logic
**Files:** Create `frontend/lib/live-pitch.ts`, `frontend/tests/live-pitch.test.ts`
**Produces:** `splitSquad(rows, chip)`, `pitchLines(starters, positionOf)`,
`cardScore(row): number | null`, `armband(row): "C" | "V" | "3" | undefined`
- [ ] Failing tests for each, including the first three review-focus lines
- [ ] Implement; `npx vitest run live-pitch`; commit

### Task 2: Route sends scoring lines
**Files:** Modify `frontend/app/api/entry/[id]/live/[gw]/route.ts`; create `frontend/tests/entry-live-route.test.ts`
**Produces:** each `players[]` item gains `bps: number`, `breakdown: PointsLine[]`
- [ ] Failing test with upstream mocked; implement; pass; commit

### Task 3: Pitch, card, sheet
**Files:** Create `frontend/components/{live-pitch,live-sheet,points-breakdown}.tsx`; modify
`live-score.tsx`, `team-breakdown.tsx`, `app/team/page.tsx`, `content/copy.ts`, `e2e/mocks.ts`, `e2e/team.spec.ts`
**Consumes:** Tasks 1 and 2
**Produces:** `LivePitch`, `LivePitchSkeleton`, `LiveSheet`, `PointsBreakdown` (shared with the league view)
- [ ] Failing Playwright tests: 11 cards on the pitch and 4 on the bench; tap opens the breakdown; Escape closes; axe passes
- [ ] Implement; tests pass; commit

### Task 4: Verify
- [ ] Screenshots at 360px and desktop, with real data; keyboard pass
- [ ] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run e2e`
- [ ] Review the diff; push; open the PR
