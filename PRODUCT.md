# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Hightz serves several audiences at once, and the owner wants it useful to all of them:

- Active FPL managers deciding transfers, captain and chips before a deadline. Mostly on a phone.
- Casual FPL players who need a clear answer more than raw data.
- Data-curious readers who want to inspect the model and its numbers.
- Recruiters and others judging the project as an engineering and ML portfolio piece.

Design for the manager under deadline pressure first; the analyst and the portfolio reader are served by depth that is one step away, not by crowding the first view. (Ordering is an inference from the repo; the owner asked for all four to be served.)

## Product Purpose

A Fantasy Premier League research and prediction tool. It forecasts player points (the Scout), suggests transfers, plans squads across upcoming gameweeks, tracks price changes, fixtures, ownership and luck, and lets a manager connect their own team. Built as a learning project and resume centerpiece, live at https://hightz-rgde-xi.vercel.app and in active development through the 2026-27 season. Success: a manager makes a better decision in less time, and a reviewer sees a well-built, well-validated system.

## Positioning

It shows its reasoning and its misses. Predictions come with the why, and the model log (docs/model-log.md) records what held up out of sample and what did not. A competing FPL site that only publishes a number cannot truthfully copy that.

## Operating Context

- Data comes from the official FPL API plus a community archive for historical per-gameweek data. It refreshes on a schedule; the product is static-first, with Next.js route handlers as a server-side proxy only for live or personal data (connect your team, mini leagues).
- Use clusters around gameweek deadlines and price-change windows.
- Built on Next.js and TypeScript, deployed on Vercel Hobby. Everything must stay on free tiers.

## Capabilities and Constraints

- Existing surfaces: home (deadline brief), my team (live gameweek and mini-leagues), the Scout, captain, planner, rotations, players (table and leaders), luck, compare (radar and scatter), ownership (by rank and top 10k template), fixtures and ticker, lineups, teams, price, news.
- The app already works for the most part. Future work is refinement, not rebuilding.
- The owner wants a clean UI with clean animations.
- Mini leagues are partly built.
- Free tier only. No paid services.

## Brand Commitments

- Name: Hightz.
- The existing "Floodlight" visual system in frontend/app/globals.css is binding: near-black surfaces, lime reserved for interactive elements, structure from hairlines rather than boxed cards, colour only where it encodes meaning, no gradients.
- Copy voice (from the saved copy-voice rule, not re-confirmed in this interview): witty and reader-facing. Never explain what the FPL API publishes or lacks. Keep a data caveat only where it changes how a number should be read, in one line of small type. Site copy lives in frontend/content/copy.ts and docs/copy.md.

## Evidence on Hand

- docs/model-log.md: validated experiments for the minutes model, the Scout's expected points and the luck analysis.
- Live data exports under frontend/data.
- No user testimonials, usage figures or press exist. Do not invent any.

## Product Principles

- Show the reasoning, not just the number. Every prediction should be explainable.
- Be honest about misses. Where the model is weak or unvalidated, say so plainly.
- Deadline first: the most decision-relevant information is reachable in seconds on a phone.
- Depth on demand: analysts and reviewers get the detail without slowing the casual manager.
- Free and fast: static-first, no account needed for the research tools.

## Accessibility & Inclusion

No product-specific standard was set in this interview. Mobile-first is stated in the project CLAUDE.md. Whether to commit to WCAG AA is open.
