# Real Formations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:test-driven-development for Task 1. Steps use checkbox syntax.

**Goal:** Publish and draw the formation each club really plays.

**Architecture:** An ingestion step stores real lineups per season in git. The
lineup model picks a formation from them and fills its slots. The frontend
draws `lines` exactly as given.

**Tech Stack:** Python 3.12, pandas, scipy (already installed), Next.js, Tailwind 4, Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-31-real-formations-design.md

## Global Constraints

- No new dependencies. Free tier only. Feed: at most 1 request a second, User-Agent `fpl-predictor/0.1 (learning project)`.
- No test touches the network. No future match may inform a prediction.
- Copy is witty and reader-facing, and never explains what an API publishes.

## Export contract (both tasks build to this)

Each `LineupSide` in `lineups.json`:
- `formation: string`, e.g. `"4-2-3-1"`; replaces `shape`.
- `formationKnown: boolean`; false when it is the 4-2-3-1 default.
- `lines: number[][]`; FPL player ids (`xi[].id`), keeper's line first, each
  line ordered from the team's own right to its left. Lengths after the keeper
  spell `formation`. Every `xi` player appears exactly once.
- `xi[].role`: `GK RB CB LB RWB LWB DM CM AM RM LM RW LW ST`.

## Review Focus

- A starter who has left the club or the league: never in the eleven.
- A promoted club or new signing with no stored matches: still a full eleven.
- A malformed or empty feed response: skipped, logged, never stored.
- A match the feed returns empty on first try: retried on the next run.
- Long names and five-man lines on a 360px phone: no clipping or overlap.

### Task 1: Formation data and model

**Files:** create `src/ingestion/match_lineups.py`, `src/models/formation.py`, `tests/test_match_lineups.py`, `tests/test_formation.py`, `data/formations/2026-27.json`; modify `src/models/lineups.py`, `scripts/lineups.py`, `tests/test_lineups.py`, both refresh workflows, `docs/model-log.md`, `docs/data-dictionary.md`.

**Interfaces:**
- `parse_lineups(payload: dict) -> dict[int, dict] | None`: team code to `{"formation", "lines"}` in player codes; None unless both sides are complete elevens that match their formation.
- `update_store(path, finished, fetch) -> int`: fetches only codes not stored; one failed match never stops the rest.
- `slot_roles(formation: str) -> list[list[str]]`: a role per slot, right to left, keeper first.
- `predict_formation(history: list[str]) -> str | None`: oldest first.
- `assign(...)`: eleven players to slots by start probability and role fit, with `scipy.optimize.linear_sum_assignment`.

- [ ] Write each failing test, see it fail, implement, see it pass, commit.
- [ ] Back-test old against new on identical team-matches; tune on 2025-26, report 2026-27 untouched.

### Task 2: The pitch

**Files:** modify `frontend/components/match/match-pitch.tsx`, `match-view.tsx` (legend only), `frontend/lib/types.ts`, `frontend/app/globals.css` (`.match-pitch`), `frontend/content/copy.ts`, `docs/copy.md`; create `frontend/lib/formation.ts`, `frontend/tests/formation.test.ts`, `frontend/e2e/lineups.spec.ts`.

**Interfaces:** `placeSide(lines: number[][], side: "home" | "away")` returns a depth and a cross-pitch position per player. Home attacks right (down on a phone), so its right-back is at the bottom (screen left on a phone); away is the mirror.

- [ ] Placement tests first, then the component and markings, then look at it at 360, 768 and 1440.
- [ ] E2E: eleven markers a side, none overlapping or outside the pitch, at phone and desktop widths.

### Task 3: Join up

- [ ] Refresh the local database, export, run every suite, check in a browser, review the diff.
