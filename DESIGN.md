---
name: Hightz
description: Fantasy Premier League research, arranged so you can read it. A dark scoreboard where data is the decoration and lime is the only light.
colors:
  ink: "#08090a"
  ink-raised: "#0e1013"
  ink-sunk: "#050607"
  line: "#1a1e22"
  line-bright: "#2b3238"
  chalk: "#f2f3f4"
  dim: "#8b9299"
  faint: "#777e85"
  lime: "#c7f53f"
  lime-sunk: "#92b82a"
  flare: "#ff5a36"
  rise: "#2fd97a"
  caution: "#ff8a3d"
  fdr-1: "#1ed760"
  fdr-2: "#5d9e72"
  fdr-3: "#3d4449"
  fdr-4: "#d42218"
  fdr-5: "#8e0b16"
  luck-scored: "#e0603a"
  luck-expected: "#6b8fd6"
  luck-next: "#7d9f1f"
  luck-next-line: "#c3c8cd"
  data: "#c3c8cd"
  pitch: "#10391f"
typography:
  display:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 6vw, 4.5rem)"
    fontWeight: 900
    lineHeight: 0.95
    letterSpacing: "-0.04em"
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "JetBrains Mono, ui-monospace, SF Mono, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    letterSpacing: "0.18em"
  figure:
    fontFamily: "JetBrains Mono, ui-monospace, SF Mono, monospace"
    fontWeight: 700
    lineHeight: 0.85
    letterSpacing: "-0.04em"
rounded:
  none: "0px"
  sm: "2px"
  md: "6px"
  lg: "8px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.lime}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "10px 20px"
  button-primary-hover:
    backgroundColor: "{colors.lime-sunk}"
  chip-off:
    textColor: "{colors.dim}"
    rounded: "{rounded.md}"
  chip-on:
    backgroundColor: "{colors.lime}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
  input:
    backgroundColor: "{colors.ink-raised}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
  nav-item:
    textColor: "{colors.dim}"
    padding: "6px 8px"
  nav-item-active:
    backgroundColor: "{colors.ink-raised}"
    textColor: "{colors.lime}"
---

# Design System: Hightz

## Overview

**Creative North Star: "The Floodlit Scoreboard"**

A Saturday results page read under stadium lights. The page is near-black with a cold cast, so the one lime accent reads as light rather than paint. Numbers, fixture grids and tables carry the visual interest; nothing is illustrated or ornamented. It is dense where the reader is comparing and quiet everywhere else, and it is built to be scanned on a phone minutes before a deadline.

Structure comes from hairlines and alignment, never from rounded boxes with shadows. Nothing floats. Colour encodes meaning or it does not appear.

**Key Characteristics:**
- Near-black surfaces, one interactive colour, flat fills only.
- Hairline rules and alignment do the structural work.
- Mono type for labels and figures, heavy grotesque for headlines.
- Lightly softened corners: 6px on controls, 8px on cards.
- Figures never shift width: every number sits in a comparable column.

## Colors

A restrained dark palette with a single light source. Chromatic colour is spent on meaning: interaction, fixture difficulty, price movement, and chart series.

### Primary
- **Floodlight Lime** (#c7f53f): the only interactive colour. Links on hover, active nav, selected chips, primary buttons, focus rings, text selection, the note rule. It also marks what is yours or live: your row in a league, the captain's armband, a match being played. Pressed or hovered fills step to **Turf Lime** (#92b82a).

### Secondary
- **Rise Green** (#2fd97a): price rises, returns, good news.
- **Caution Orange** (#ff8a3d): flags, doubtful players, rotation risk.
- **Flare** (#ff5a36): alerts and price falls.

### Neutral
- **Ink** (#08090a): page background.
- **Raised Ink** (#0e1013): inputs, hovered rows, active nav.
- **Sunk Ink** (#050607): scrollbar tracks, recessed areas.
- **Hairline** (#1a1e22): default border and rule.
- **Bright Hairline** (#2b3238): borders on controls and tooltips.
- **Chalk** (#f2f3f4): primary text.
- **Dim** (#8b9299): secondary text, body copy under headlines.
- **Faint** (#777e85): kickers and tertiary labels. Lifted from #565d64 so small text passes WCAG AA: 4.85:1 on Ink, 4.63:1 on Raised Ink.

### Data palettes
- **Data Grey:** #c3c8cd (`--color-data`), for a bar or line that is the only series on its chart.
- **Fixture difficulty ramp:** #1ed760, #5d9e72, #3d4449, #d42218, #8e0b16 for 1 (easiest) to 5 (hardest). Green to grey to red to blood red, so hard reads as heavier, not just louder. Kept clear of pinks and of the brand lime. Text on a cell is Ink on the two greens and Chalk on the rest, all WCAG AA at the cells' small sizes; step 4 was darkened from #e8261c so Chalk passes on it (4.68:1).
- **Luck series:** scored #e0603a, expected #6b8fd6, next #7d9f1f, next-six line #c3c8cd. Validated as a set; change one, recheck all.
- **Expected goals:** for #6b8fd6, against #e0603a. Blue and orange survive every colour-blindness check; green and orange do not.
- **Pitch:** #10391f, dark and desaturated so it sits inside the page without becoming the loudest thing on it.

### Named Rules
**The One Light Rule.** Lime means "you can act on this", "this is yours" or "this is live". It never decorates, and it never encodes data: expected points are Chalk, a gain is Rise Green, and a single-series bar is Data Grey.

**The Meaning-Only Rule.** If a colour does not encode meaning, it does not appear.

## Typography

**Display Font:** Archivo (weights 400-900, with system sans fallback)
**Label/Mono Font:** JetBrains Mono (weights 400-700, with system mono fallback)

**Character:** A heavy, tightly tracked grotesque for headlines against a monospaced voice for labels and numbers, the way a newspaper pairs its masthead with its results tables.

### Hierarchy
- **Display** (900, clamp(2.5rem, 6vw, 4.5rem), 0.95, -0.04em): page headlines, one per page, broken by hand across lines.
- **Body** (400, 1.125rem standfirst, 1.625 line height): the standfirst under the headline, in Dim. Prose blocks stay near 40-48rem wide.
- **Label** (mono 500, 0.6875rem, 0.18em tracking, uppercase, Faint): the kicker above every block, used in place of a heading.
- **Figure** (mono 700, -0.04em tracking, line height 0.85): the countdown and big stats. Tight and heavy.

- **Small** (mono 400, 0.6875rem, `text-2xs`): club, position and price under a name, fixture chips, chart axes.

### Named Rules
**The 11px Floor.** Nothing is set smaller than `text-2xs`. Where a phone has no room, drop a column or wrap a line instead.

**The Tabular Rule.** Every table, input, select and figure uses tabular numerals. A number that changes width breaks a column comparison.

**The Kicker Rule.** A mono, uppercase kicker sits above each block like a newspaper standfirst, instead of a second heading.

## Layout

A left sidebar beside a scrolling content column. On desktop it is open (13rem) with its labels by default; under 1024px, or once the reader collapses it with the button at its top left, it is a 57px icon rail that opens over the page on hover and on keyboard focus, like the Claude app's. The page underneath never reflows, and no icon moves as it opens. The reader's choice is remembered and applied before first paint. Below md there is a 3.5rem sticky top bar with the wordmark and countdown, and a 4rem bar fixed to the bottom with Home, My team, Scout, Planner and Menu; Menu slides the full list in from the right. Page content opens with the standard header block, then the data.

Wide tables and the fixture ticker scroll inside their own container with a frozen first column. The page itself never scrolls sideways. Scrollbars are styled and visible, so more to the right is obvious.

Spacing is a plain 4px-based scale, with generous top margins around headline blocks (mt-4 under kickers, mt-6 under headlines, mt-8 before notes) and tight rhythm inside tables and lists.

## Elevation & Depth

Flat. There are no gradients, and the only shadow is the sidebar's while it is open over the page. Depth comes from three ink tones (sunk, base, raised) and bright hairlines. Tooltips and popovers are Ink with a Bright Hairline border, not a shadowed card. The only gradient-like constructs are the pitch markings and mown bands, and they are built from hard stops.

### Named Rules
**The Nothing Floats Rule.** No drop shadows, no glass, no gradient fills. A thing is above another thing because it is on a lighter ink, or because it has a rule around it.

## Shapes

Lightly softened: 6px on controls and inputs, 8px on cards, square inner joins in a segmented group. Tables and data cells stay square. Borders are 1px hairlines, with a 2px lime rule down the left of the page note as the one heavier stroke. Selection and focus use a 2px lime outline with a 2px offset.

## Components

Components are plain and typographic.

### Buttons
- **Shape:** 6px radius.
- **Primary:** Floodlight Lime fill, Ink text, bold Archivo, 10px 20px padding.
- **Hover:** fill steps to Turf Lime over a short colour transition.

### Chips and toggles
- **Off:** 1px Bright Hairline border, Dim text, text lifts to Chalk on hover.
- **On:** Lime fill, Ink text, Lime border.

### Inputs
- **Style:** Raised Ink fill, 1px Bright Hairline border, mono tabular text, Faint placeholder.
- **Focus:** the border turns lime and the default outline is replaced.

### Navigation
- 17px line icons at 1.75 stroke beside medium-weight labels; every row is the same height whether the label shows or not. Items are Dim and lift to Chalk on a Raised Ink fill on hover. The active item is Lime on Raised Ink and carries `aria-current="page"`. Groups are headed by kickers (kept invisible in the rail so rows do not shift). In the rail, labels stay available to screen readers.

### Touch targets
- On a touch screen every control is at least 44px tall, set once in `globals.css` under `pointer: coarse`; with a mouse they stay compact. Underlined links grow an invisible area instead, and controls inside a table body are exempt so rows stay dense. Fields use 16px text on touch, or iOS zooms the page.

### Page header and note
- Kicker, display headline, Dim standfirst. The caveat note sits under it with a 2px lime left rule, a bold Chalk lead-in, and Dim body text.

### Fixture ticker and difficulty cells
- Team rows by gameweek columns, each cell filled with its difficulty colour. Blank and double gameweeks have explicit cell states.

### Ranked shelf
- The Scout's pattern for a ranked list: the top pick is a card with its full case made, and the rest are hairline rows with one reason each. A 44px chevron opens a row's full reasoning. Use it before reaching for a grid of equal cards.

### Pitch card
- A player on the planner's pitch. The photo is the card. Tapping it opens his sheet; a 24px arrow mark in its top left corner, with a 44px target, starts a swap. The armband and other markers sit top right.
- **Swapping:** the chosen card has a lime ring and a cross, legal partners a white ring, and everyone else fades to 35%. Dragging a card (after a short hold on a touch screen) does the same: a copy follows the pointer, and the partner beneath it gets a thick lime ring. The arrows are the keyboard's way to do it.

### Lineups pitch
- Both elevens on one pitch, in each club's real formation. The pitch card at marker size: a 6px photo tile with the chance of starting on its lower edge, a ring for nailed, likely or in doubt, and the name beneath, on two lines if it needs them and never cut short.
- It stands upright until its own column is 38rem wide, then turns on its side. Wide players stay wide, a double pivot stays narrow, and lines step into each other's gaps (`lib/formation.ts`); never an evenly spaced grid.
- Markings are 1px white hairlines at 16%, in a real pitch's proportions. The formation is set as a Figure beside the club's badge.

### Sheet
- What opens when you tap a player on the planner's pitch: a native modal dialog, up from the bottom on a phone, and on anything wider a panel of up to 64rem with the actions on the left and his fixtures and details on the right. Raised Ink with a 1px Bright Hairline edge, over a dimmed page. Actions come first, each with a line saying what it would do; one is filled lime and the rest are outlined. An action that cannot apply stays in place with its reason.

### Text link
- Editorial link with a 1px Bright Hairline underline that turns lime on hover.

## Do's and Don'ts

### Do:
- **Do** use hairlines and alignment for structure.
- **Do** keep lime for things the reader can act on.
- **Do** let numbers carry the visual weight, in mono with tabular numerals.
- **Do** keep motion short and functional. Motion confirms state or reveals data. It never decorates. One movement at a time. Every animation is one of three jobs, defined under "Motion" in `frontend/app/globals.css`:
  - **Arrival:** after an in-app navigation the old page is replaced at once and the new one (with its footer) fades up from 30% opacity and 4px below, over 180ms (`components/page-transition.tsx`). The first page load, search-param changes and moves between siblings (player to player) do not animate. Expanded rows unfold with a clip-path, and a sheet rises 8px over 180ms.
  - **Tick:** each countdown digit drops in from a blur when its value changes. This is the one authored moment.
  - **Reorder:** a player card on the planner pitch travels to its new slot (`lib/use-flip.ts`).
- **Do** use `--ease-out` (cubic-bezier(0.16, 1, 0.3, 1)). Colour feedback stays around 120ms. Controls answer on the click: the sidebar highlights the page you chose straight away, and a toggle selects at once.
- **Do** respect `prefers-reduced-motion`; the global rule collapses durations to near zero.
- **Do** keep copy witty and reader-facing, and keep source caveats to one small line only where they change how a number reads.

### Don't:
- **Don't** use browser View Transitions or cross-fades between pages. Two pages on screen at once, a fade to an empty screen, and a frozen screen while the next page renders all looked broken in testing.
- **Don't** animate whole-table re-sorts or stagger rows onto a page that is already fading in.
- **Don't** use shadows, gradients, glass or rounded cards.
- **Don't** colour anything for decoration, including icons and illustrations.
- **Don't** put prose inside a bordered card. A card is for discrete items, such as one news item per player.
- **Don't** use lime to encode data, or put lime next to the difficulty ramp's greens without need.
- **Don't** introduce a new chart or data colour without checking it against the colour-blindness validator used for the luck palette.
