/**
 * Every word on the site that is prose rather than a label.
 *
 * This file exists so the writing can be edited without going near a
 * component. Nothing here is code: it is strings, and changing one changes the
 * page. The layout, type and spacing are handled by `components/page-header`
 * and stay identical whatever you write, so a rewrite cannot break a design.
 *
 * Conventions:
 *
 * - `headline` — a newline is a deliberate line break in the big type. Two
 *   short lines read better than one long one at that size; three is usually
 *   too many. Wrap a word in *asterisks* to set it in italics.
 * - `standfirst` — the line under the headline. One sentence, about twenty
 *   words at most: the data should start on the first screen of a phone.
 * - `note` — a caveat. Shown under the header only while a page says it is
 *   true (early season, say); otherwise it opens the "How this works" block.
 * - `footnote` — method and small print, inside "How this works" at the foot.
 * - `{braces}` — filled in at render time with a real value. The keys each
 *   page supports are listed above it. Leave them in place.
 *
 * Labels, buttons and column headings live with their components; they are
 * part of the interface rather than the writing.
 */

export interface Note {
  /** The bold opening clause. Keep it to a few words. */
  lead: string;
  /** The rest of the caveat. */
  body: string;
}

export interface PageCopy {
  /** Browser tab and search results. */
  title: string;
  /** Search results and link previews. One sentence. */
  description: string;
  /** The small label above the headline. */
  kicker: string;
  /** The big type. Newlines are deliberate breaks. */
  headline: string;
  /** The paragraph under the headline. */
  standfirst: string;
  note?: Note;
  footnote?: string;
}

export const PAGES = {
  scout: {
    title: "The Scout — Hightz",
    description:
      "Who is worth buying for the gameweeks ahead, from underlying numbers, team quality and the fixtures — with the reasoning shown.",
    kicker: "The Scout",
    headline: "Buy him\nbefore they do.",
    // {horizon} — how many gameweeks ahead the projection runs.
    standfirst: "Expected points for the next {horizon} gameweeks, split into who everyone owns and who nobody has noticed.",
    // Shown for the first few gameweeks only (see app/scout/page.tsx).
    note: {
      lead: "Early on, most of this is last season.",
      body: "A player's own numbers only start outweighing their history once they have played about six matches, so until then the projection leans on where they left off and who they face next. It gets sharper every week.",
    },
    footnote:
      "Back-tested over the last two seasons, a gameweek at a time: a twenty-player shortlist picked this way went on to average 4.92 points each per gameweek, against 4.23 for picking whoever had the most points so far and 4.03 for picking whoever was most owned. The league average is 1.16. Every pick who did not play counts as zero, so rotation risks are punished rather than excused. The chance of playing an hour comes from a model trained on four seasons of who played, which beat the rule of thumb it replaced on every measure.",
  },

  luck: {
    title: "Luck — Hightz",
    description:
      "Who is scoring far beyond their chances, who is owed a return, and which defences are keeping clean sheets they have not earned.",
    kicker: "Luck",
    headline: "Hot streak,\nor hot air?",
    standfirst: "Goals and assists against the chances behind them. The gap tends to close, and fast.",
    note: {
      lead: "Early on, most of this is noise.",
      body: "That is rather the point: noise is what fades. A name at the top of either list is a reason to look closer, not a sure thing.",
    },
    // {minMinutes} — minutes a player needs to appear.
    footnote:
      "Expected points are the goals and assists a player's chances were worth, scored with the real rules: a goal is 6 points to a defender, 5 to a midfielder and 4 to a forward, an assist 3. Keepers are left out — their points come from elsewhere. Players need {minMinutes} minutes to appear.",
  },

  captain: {
    title: "Captaincy — Hightz",
    description:
      "The five best captain options for the next gameweek, with how often each one hauls and how often he blanks.",
    kicker: "Captaincy",
    headline: "Who gets\nthe armband?",
    // {gameweek} — the gameweek the options are for.
    standfirst: "The five best armbands for Gameweek {gameweek}: expected points, and how often each hauls or blanks.",
    // {gameweeks} {seasons} {scout} {owned} {topScorer} {edge} {se}
    footnote:
      "Back-tested over {gameweeks} gameweeks ({seasons}): captaining the top pick here averaged {scout} points before the armband, against {owned} for the most-owned player and {topScorer} for the season's top scorer so far. That is an edge of {edge} points a week, give or take {se} — real, modest, and not a certainty.",
  },

  rotations: {
    title: "Rotations — Hightz",
    description:
      "Pairs of Premier League clubs whose Fantasy fixtures cover each other, and the cheap players at each worth owning to rotate them.",
    kicker: "Rotations",
    headline: "Two clubs,\nno bad weeks.",
    standfirst: "Pairs of clubs whose hard fixtures never clash. Own one from each and start the kinder fixture.",
    // {weeks}
    footnote:
      "Fixture difficulty is FPL's own rating; a clash is a week when both clubs' fixtures are 4 or 5, or a blank, and ties go to the likelier clean sheet. Clean sheets and goals are the Scout's odds for each fixture, the same numbers behind every projection. A pair only counts if each club gets at least a third of the starts over the {weeks} weeks shown. Players suggested are regular starters, at least two projected points a week, best projected first, with the total over the same weeks.",
  },
  template: {
    title: "Elite template — Hightz",
    description: "The team the top 10k are running: their most-owned players, as an eleven, with effective ownership.",
    kicker: "Elite template",
    headline: "The top 10k,\nin one team.",
    // {gameweek}
    standfirst: "What the top 10k own, start and captain for Gameweek {gameweek}.",
    note: {
      lead: "Not enough of the sample yet.",
      body: "The template appears once this gameweek's sample of the top 10k is in.",
    },
    // {sampled} {margin}
    footnote:
      "From a random sample of {sampled} managers in the top 10k, taken after the deadline; every percentage is within about ±{margin} points of the true figure, 19 times out of 20. Effective ownership counts a start once, a captaincy twice and a triple captain three times.",
  },

  differentials: {
    title: "Differentials — Hightz",
    description:
      "Good Fantasy Premier League picks the managers above your rank mostly do not own, ranked by the ground they would gain you.",
    kicker: "Differentials",
    headline: "Pass them,\ndon't *copy* them.",
    // {gameweek}
    standfirst: "Players the band above you has largely ignored for Gameweek {gameweek}, ranked by what they would gain you on it.",
  },

  ownership: {
    title: "Ownership near you — Hightz",
    description:
      "Effective ownership among managers at your level, and exactly where your team is exposed to them.",
    kicker: "Ownership",
    headline: "Ownership,\nnear you.",
    // {gameweek} — the gameweek the figures are for.
    standfirst: "Effective ownership for Gameweek {gameweek} at every level. Add your team to see where you differ.",
    note: {
      lead: "Effective ownership is what a player's points are worth to them.",
      body: "Starting him counts once, captaining him twice, a triple captain three times. At 150%, every point he scores gains the average manager in that band one and a half — and costs you the same if you do not have him.",
    },
    // {sampled} {margin} — sample size and 95% margin.
    footnote:
      "Picks only become visible once a deadline passes, so each band is sampled from the gameweek just locked and carried forward to the next one using each player's chance of playing. Each band is a random sample of {sampled} managers; any percentage here is within about ±{margin} points of the true figure, 19 times out of 20. Updated automatically after every deadline.",
  },

  lineups: {
    title: "Predicted lineups — Hightz",
    description:
      "Predicted lineups for every fixture in the next gameweek, with the odds, each side's form in expected goals, team news and the best FPL picks from the match.",
    kicker: "Lineups",
    headline: "Who *should* start.",
    // {gameweek}
    standfirst: "Predicted elevens, odds and form for every Gameweek {gameweek} fixture.",
    note: {
      lead: "The shape is the one each club has been playing lately.",
      body: "Managers change their minds, usually just after you have settled on a captain. Trust the eleven first and the formation second. Where it says our guess, we have not seen enough of a side to know, so it gets a 4-2-3-1 and our best wishes.",
    },
    // {seasons} {xi} {deputy} {fallback} {cases} {matches} {skill}
    footnote:
      "Back-tested over {seasons}. The predicted eleven gets {xi} of starters right — as good as assuming last week's team, which is hard to beat without team news; the game's injury flags are added on top. When a regular misses out, the stand-in named here starts {deputy} of the time, against {fallback} for the next player in his position. The odds, over {matches} matches, are {skill} better than knowing only how often home sides win, draw and lose: a real edge, and a modest one. A bookmaker knows more.",
  },

  planner: {
    title: "Planner — Hightz",
    description:
      "Plan transfers, chips and captains across the next fifteen Fantasy Premier League gameweeks, with bank, free transfers and hits tracked for you.",
    kicker: "Planner",
    headline: "The Planner.",
    standfirst: "Plan fifteen gameweeks of transfers, chips and captains, with the bank, free transfers and hits tracked.",
    note: {
      lead: "Proj is the Scout's expected points.",
      body: "The same model as the Scout — the chances a player gets, his minutes, his team and the opponent — discounted for anyone the game flags as doubtful, with the captain doubled. It is a projection, not a promise: it cannot see rotation coming.",
    },
  },

  team: {
    title: "My team — Hightz",
    description:
      "Connect your Fantasy Premier League team by ID: your gameweek live, your mini-leagues scored live, and your season so far.",
    kicker: "My team",
    headline: "Your team.",
    standfirst: "Your gameweek and mini-leagues, scored live. Just a team ID: no sign-up.",
  },

  fixtures: {
    title: "Fixtures & ticker — Hightz",
    description:
      "Every Premier League club's upcoming fixtures, colour-coded by difficulty, with the easiest runs first.",
    kicker: "Fixtures",
    headline: "The Fixtures.",
    standfirst: "Every club's next run, coloured by difficulty, easiest at the top.",
  },

  players: {
    title: "Players — Hightz",
    description:
      "Every Fantasy Premier League player, sortable on points, expected goals, assists, minutes, price and more.",
    kicker: "Players",
    // {count} — how many players are in the table.
    headline: "The Players.",
    standfirst: "All {count}, sortable on any column. On a short run, trust expected goals over goals.",
    // Shown before the first gameweek finishes only (see app/players/page.tsx).
    note: {
      lead: "These are last season's totals.",
      body: "Until a ball is kicked, last season is all anyone has — old numbers, new prices. Read them as a form guide, not as this year's form.",
    },
  },

  leaders: {
    title: "Leaders — Hightz",
    description: "Who tops the Premier League for goals, assists, bonus, clean sheets and value.",
    kicker: "Leaders",
    headline: "Top of\nthe lot.",
    standfirst: "Who leads what this season, updated as the goals go in.",
    note: {
      lead: "This season only.",
      body: "The boards update while the matches are on, so a scorer turns up here about a minute after the ball does.",
    },
  },

  compare: {
    title: "Compare — Hightz",
    description:
      "Compare Fantasy Premier League players side by side on a radar of expected goals, assists, threat, creativity and defensive work.",
    kicker: "Compare",
    headline: "Head to Head.",
    standfirst: "Players of one position, every axis a percentile against their peers.",
  },

  explore: {
    title: "Explore — Hightz",
    description:
      "Plot any two Fantasy Premier League metrics against each other to find players who are good at both.",
    kicker: "Explore",
    headline: "Find the\ncorner.",
    standfirst: "Any two metrics on one chart. The player worth buying is usually in the Barry zone.",
    note: {
      lead: "Looking for shots or big chances?",
      body: "Nobody gives those away for free. Threat is the closest stand-in — it is built from shot volume and where the shots came from — and Creativity does the same job for chances created.",
    },
  },

  teams: {
    title: "Teams — Hightz",
    description:
      "All twenty Premier League clubs, and the fixtures ahead of them.",
    kicker: "Teams",
    headline: "The Teams.",
    standfirst: "All twenty clubs, with the game's attack and defence ratings behind every difficulty colour.",
    footnote:
      "Strength is the game's own rating of each side — higher is stronger, revised through the season, and the root of every difficulty colour on this site.",
  },

  price: {
    title: "Price changes — Hightz",
    description:
      "Which Fantasy Premier League players are about to rise or fall in price, and a countdown to the next change.",
    kicker: "Price watch",
    headline: "Price Watch.",
    standfirst: "Who is about to rise or fall, how close each player is, and how long you have.",
    note: {
      lead: "The figures are FPL's own.",
      body: "Progress is how far a player has moved towards a price change: at +100% he is due a rise, at −100% a drop. Predicted is where FPL expects him to be when prices next change, and that is what decides his status. Very likely means it passes 100%, likely that it gets within a few points. It is a guide, not a guarantee.",
    },
    footnote:
      "What you paid is worked out from your team's public transfer history, up to the last deadline. You sell at today's price if it has dropped since you bought, and otherwise keep half the rise, rounded down to £0.1m. A dash means your team joined after Gameweek 1 and has had the player from the start, which FPL does not show.",
  },

  priceChanges: {
    title: "Recent price changes — Hightz",
    description: "Every recent Fantasy Premier League price rise and fall, night by night.",
    kicker: "Price watch",
    headline: "What moved.",
    standfirst: "Every recent rise and fall, newest first.",
  },

  priceTransfers: {
    title: "Last 24 hours — Hightz",
    description: "Who Fantasy Premier League managers have bought and sold over the last 24 hours.",
    kicker: "Price watch",
    headline: "In and out.",
    standfirst: "Who managers have bought and sold in the last 24 hours, sampled every three.",
  },

  news: {
    title: "News — Hightz",
    description:
      "Every knock, ban and departure across the Premier League, newest first, and how many managers it hurts.",
    kicker: "News",
    headline: "Bad news,\nmostly.",
    // {count} — how many players currently carry a status note.
    standfirst: "{count} players with a note against their name, newest first.",
    footnote:
      "The wording is the game's own; the labels are ours. It lands when it lands, which is sometimes a beat after the manager already said it out loud.",
  },
} satisfies Record<string, PageCopy>;

export type PageKey = keyof typeof PAGES;

/**
 * The teams page has a second version of its opening paragraph.
 *
 * FPL zeroes the separate attack and defence ratings between seasons, so
 * before any matches are played there is nothing to show and the page says so
 * rather than printing four columns of noughts.
 */
export const TEAMS_EARLY_STANDFIRST =
  "FPL rates every club's strength at home and away, and those numbers drive fixture difficulty. The separate attack and defence ratings reset for the new season and return once matches have been played.";

/** The front page, which is built from blocks rather than a standard header. */
export const HOME = {
  /** Sits above the countdown. {gameweek} is filled in with e.g. "Gameweek 2". */
  deadlineKicker: "{gameweek} · Deadline",
  /** Under the clock. {kickoff} is filled in; the date and time sit before it. */
  deadlineLine:
    "{kickoff} kicks off first. After that your team is locked, so the arguing has to happen before then.",
  /** The line used when no fixtures have been announced for that gameweek. */
  deadlineNoFixtures: "Fixtures to be confirmed.",
};

/** The three shelves on The Scout, in the order they appear. */
export const SCOUT_BANDS = {
  popular: {
    title: "The obvious ones",
    blurb: "Over 10% owned. Not having them is the risk.",
  },
  spicy: {
    title: "Spicy",
    blurb: "Between 5% and 10%. Enough of a differential to matter, not enough to be lonely.",
  },
  differential: {
    title: "Under the radar",
    blurb: "Under 5% owned. Now we're talking.",
  },
};

/**
 * The luck page, below its header.
 *
 * `method` is the "how this works" panel, one entry per heading. Placeholders:
 * {ratio} assists per xA · {qualifying} players judged · {unusual} of them at
 * 1 in 20 or rarer on the lucky side · {chance} how many chance alone would put
 * there · {pairs} history comparisons · {seasons} the seasons used ·
 * {topPast} {topExpected} {topNext} the luckiest tenth, per 90 ·
 * {bottomPast} {bottomExpected} {bottomNext} the unluckiest tenth ·
 * {corrActual} {corrExpected} how well actual and expected points predict the
 * next stretch · {carry} how much of the gap carries over · {margin} its margin
 * of error · {teamActual} {teamExpected} {teamPersistence} the same for clean
 * sheets.
 */
export const LUCK = {
  over: {
    title: "Riding their luck",
    blurb: "Scoring well beyond their chances. Enjoy it while it lasts.",
  },
  under: {
    title: "Owed one",
    blurb: "Getting the chances, not the returns. The returns tend to turn up.",
  },
  teams: {
    title: "Clean sheets, earned and otherwise",
    blurb:
      "Clean sheets kept against the number their defending says they should have. Ranks are out of twenty, per match played.",
    // {team} {cs} {sheets} {xcs} {rankCs} {rankXgc} — one line for the club
    // furthest above expectation and one for the club furthest below.
    standout:
      "{team}: {cs} clean {sheets} from {xcs} expected — {rankCs} in the league for clean sheets, {rankXgc} for chances conceded.",
  },
  recentUnavailable: "The last {recent} gameweeks are the whole season until Gameweek {from}.",
  empty:
    "Nothing to weigh up yet. Once a few gameweeks have been played, this fills itself in.",
  methodTitle: "How this works",
  method: [
    {
      heading: "What a chance is worth",
      body: "Every chance comes with an expected-goals value: the share of chances like it that go in. Add up a player's and you have the goals his chances were worth. Multiply by what a goal is worth in his position, do the same for assists, and you have the points he should have from them. The gap is what he actually got, minus that.",
    },
    {
      heading: "Assists need one adjustment",
      body: "The game hands out assists more generously than expected assists measure them — deflections, rebounds and won penalties all count. It works out at {ratio} assists for every 1.0 xA, season after season, so xA is scaled up by that before the comparison. Skip it and nearly everyone looks lucky.",
    },
    {
      heading: "What “1 in N” means",
      body: "Give a player exactly these chances again, let each go in at its expected rate, and count how often he does at least this well — or, on the other list, this badly. 1 in 3 is nothing. 1 in 50 is worth a raised eyebrow.",
    },
    {
      heading: "Why nobody here is proven",
      body: "{unusual} of {qualifying} players are at 1 in 20 or rarer on the lucky side. Look at enough players and chance alone puts about {chance} there. So these lists show who has been lucky, not who is a great finisher — that takes far longer than a few weeks to show.",
    },
    {
      heading: "Does it actually fade?",
      body: "Four seasons ({seasons}), cut into six-gameweek stretches, and each player's stretch set against his next one: {pairs} comparisons in all. The luckiest tenth scored {topPast} points per 90 when their chances were worth {topExpected} — then scored {topNext}. The unluckiest tenth scored {bottomPast}, were worth {bottomExpected}, then scored {bottomNext}.",
    },
    {
      heading: "Put more formally",
      body: "Expected points predict a player's next six gameweeks better than his actual points do (a correlation of {corrExpected} against {corrActual}), and the gap between the two predicts nothing at all: {carry} of it carries over, give or take {margin}.",
    },
    {
      heading: "Clean sheets",
      body: "A match's clean-sheet chance is e^−xGC: the chance of conceding nothing if goals arrive at the rate the chances say. Add those up and you have the clean sheets a defence earned. It is done match by match, never from the average, because one thrashing drags a team's average down without making its other matches any less likely to finish nil — which is how a side can rank last for chances conceded and still have been owed a clean sheet or two. Defensive luck hangs around a touch longer than scoring luck — the gap carries a little into the next six games ({teamPersistence}) — but expected clean sheets still predict the next stretch better than actual ones ({teamExpected} against {teamActual}).",
    },
  ],
  chart: {
    title: "The next six gameweeks follow the chances, not the goals",
    caption:
      "Players grouped into tenths by how lucky their first six gameweeks were. Points per 90 minutes.",
  },
};

/** The captaincy page, below its header. */
export const CAPTAIN = {
  top: "The shortlist",
  topBlurb: "Ranked by expected points. The bar shows how the week tends to go.",
  more: "Also worth a thought",
  record: "This season so far",
  recordBlurb:
    "The top pick here against the crowd's most-captained player, gameweek by gameweek, before the armband.",
  empty: "No fixtures to weigh up yet. Options appear once the next gameweek is scheduled.",
  methodTitle: "How the odds are made",
  method: [
    "Each option's gameweek is simulated 20,000 times from the same model as the Scout: his chance of playing, his goal and assist rates scaled to this opponent, and his team's chance of a clean sheet. Clean sheets and goals conceded come from the same simulated scoreline, so they never contradict each other, and bonus follows his goals and assists.",
    "A haul is {haul} points or more before the armband; a blank is two or fewer. Averaged over the simulations, the points match the expected points the page ranks by — which is how you know the odds and the ranking describe the same game.",
    // {topPredicted} {topObserved} {lowPredicted} {lowObserved} — the highest and
    // lowest calibration bins from the back-test.
    "Checked against four past seasons, the haul chances are honest in the middle of the range. At the edges they are too sure of themselves: when it said {topPredicted}, a haul came {topObserved} of the time, and when it said {lowPredicted}, it was really {lowObserved}. Long shots land more often than the model thinks.",
  ],
};

/** The planner, below its header. Labels live with the components. */
export const PLANNER = {
  building:
    "Build a squad from scratch, or load your own. Once all fifteen are in, every change is a transfer — counted, costed and carried into the weeks after.",
  selectToReplace: "First highlight who he replaces, with the arrows on a card on the pitch.",
  saleValue:
    "Sale values assume today's prices: the game only shows what you paid to you. Free transfers are worked out from your season so far — adjust them if you have made moves since.",
  suggestionsEmpty: "Nothing on the market beats what you have over the weeks left. That is a good sign.",
  // {span}: spanAll, spanSome or spanOne
  suggestionsEmptySpan: "Nothing on the market beats what you have over {span}.",
  suggestionsBuilding: "Fill all fifteen places and suggestions appear here.",
  // {span}
  suggestionsBlurb: "The best single move for each player you own, judged over {span}. Gains count only players who would make your best eleven.",
  // {size} {span}
  setsBlurb: "The best {size} transfers to make together, judged over {span}. One sale can help pay for another. Gains count only players who would make your best eleven.",
  spanAll: "every gameweek left in the plan, not just this one",
  // {first} {last}
  spanSome: "Gameweeks {first} to {last}",
  // {first}
  spanOne: "Gameweek {first} alone",
  // Under the bench: what the figures on each card's photo are.
  // {price} is cardKeyPrice, or nothing where the cards are too small for one.
  cardKey: "On each photo: ownership{price} and projected points.",
  // {ranks} {price}
  cardKeyNear: "On each photo: ownership among managers ranked {ranks}{price} and projected points.",
  cardKeyPrice: ", price",
  makeAll: "Make all",

  // The player list.
  inSquad: "In squad",
  listPlayer: "Player",
  listEmpty: "Nobody fits that. Loosen a filter, or check the spelling.",
  // The price slider. {price}
  priceLabel: "Price",
  anyPrice: "Any price",
  priceUpTo: "Up to £{price}m",
  sortLabel: "Sort",
  // The Sort menu. Those with a column can be sorted by its heading too.
  sorts: { xp: "xP this week", xp5: "xP to the end", price: "Price", next3: "Next 3 fixtures", owned: "Ownership" },
  // The headings, and what each says when pointed at.
  columns: { xp: "xP", xp5: "xP+", price: "£", next3: "Next 3" },
  columnHints: {
    xp: "Expected points this gameweek",
    xp5: "Expected points from this gameweek to the end of the plan",
    price: "Price",
    next3: "How easy the next three gameweeks are. A double counts twice and a blank adds nothing",
  },
  // The headings, for screen readers. {column} {sort} {direction}
  sortBy: "{column}: sort by {sort}",
  sortedBy: "{column}: sorted by {sort}, {direction}",
  highestFirst: "highest first",
  lowestFirst: "lowest first",
  easiestFirst: "easiest first",
  hardestFirst: "hardest first",
  // {size} {gameweek}
  madeAll: "Made {size} transfers in Gameweek {gameweek}.",

  // The line above the pitch: a hint, then what just happened or is expected.
  tapHint: "Tap a player for his options. Or highlight him with the arrows, then tap a teammate to swap or anyone in the player list to transfer.",
  // While a card is dragged. {name}
  swapPrompt: "Choose who swaps with {name}.",
  // While a player is highlighted. {name}
  highlightPrompt: "{name} is highlighted. Tap a teammate to swap, or a player in the list to transfer.",
  // The arrows on each card, for screen readers. {name}
  swapStart: "Swap {name}",
  swapWith: "Swap with {name}",
  swapCancel: "Stop swapping {name}",
  // {name} {other}
  swapRefused: "{name} and {other} can't swap: it would leave an illegal formation.",
  // {on} {off}
  swapped: "{on} is on for {off}.",
  // {name} {other}
  reordered: "{name} and {other} swapped places on the bench.",
  // {name} {role} {gameweek} {last}
  armbandOne: "{name} is {role} for Gameweek {gameweek}.",
  armbandRun: "{name} is {role} from Gameweek {gameweek} to {last}.",
  armbandOn: "{name} is {role} from Gameweek {gameweek} until you change it.",
  captain: "captain",
  vice: "vice-captain",
  // {name} {gameweek}
  tripled: "{name} is your Triple Captain in Gameweek {gameweek}.",
  // {on} {off}
  bought: "{on} is in for {off}.",
  // {off} {on}
  returned: "{off} is back, and {on} is out.",
};

/** Two versions of a plan, and the view that sets them side by side. */
export const COMPARE_PLANS = {
  split: "Try a second version",
  splitDetail: "Copy this plan, change the copy, and compare the two",
  versions: "Version of your plan",
  // {version}
  version: "Plan {version}",
  compare: "Compare",
  // {version}
  keep: "Keep only plan {version}",
  // {version} {other}
  keepConfirm: "Keep plan {version} and delete plan {other}?",
  // {version}
  clearConfirm: "Clear plan {version}? The other version is kept.",
  // {version} {other}
  created: "This is plan {version}, a copy of plan {other}. Change it, then press Compare. The rest of the site uses whichever plan is on the pitch.",
  title: "Your two plans compared",
  from: "From",
  fromName: "First gameweek compared",
  to: "to",
  toName: "Last gameweek compared",
  // {version} {points} {span}
  verdict: "Plan {version} is {points} points ahead {span}",
  // {span}
  verdictLevel: "Nothing between them {span}",
  // {first}
  spanOne: "in Gameweek {first}",
  // {first} {last}
  spanSome: "over Gameweeks {first} to {last}",
  ahead: "Ahead",
  points: "xP",
  hits: "Hits",
  bank: "Bank",
  freeTransfers: "FT left",
  // {last}
  key: "xP is projected points after hits. Bank and free transfers are what you'd have after Gameweek {last}.",
  same: "Same",
  level: "Level",
  // {points}
  hit: "−{points} hit",
  captain: "C",
  bench: "bench",
  // {version} {gameweek} {problem}
  problem: "Plan {version}, Gameweek {gameweek}: {problem}",
};

/** What opens when you tap a player on the planner's pitch. */
export const PLAYER_SHEET = {
  close: "Close",
  // Read out after the player's name. {gameweek}
  inGameweek: ", Gameweek {gameweek}",
  makeCaptain: "Make captain",
  makeTriple: "Make Triple Captain",
  makeVice: "Make vice-captain",
  substitute: "Substitute",
  transferOut: "Transfer out",
  playTriple: "Play Triple Captain on him",
  playTripleCaptain: "Play Triple Captain",
  undoTransfer: "Undo his transfer",
  remove: "Remove",
  removeDetail: "Leaves his place empty",
  // {gain} {name}
  captainGain: "{gain} xP against {name}",
  // {name}
  captainLevel: "Level with {name} on xP",
  // {gain}
  tripleGain: "{gain} xP this gameweek, and uses the chip",
  alreadyCaptain: "Already your captain",
  alreadyVice: "Already your vice-captain",
  // {name}
  viceFor: "Instead of {name}",
  // {name}
  viceSwap: "{name} becomes captain",
  noMatch: "He has no match this gameweek",
  // {name} {gain}
  comesOn: "Comes on for {name}, {gain}\u00a0xP",
  swapOff: "Choose who comes on",
  swapOn: "Choose who goes off",
  swapNobody: "Nobody can legally swap with him",
  transferBuilding: "Free until your squad is full",
  nobodyYet: "Nobody has the armband yet",
  transferFree: "Uses a free transfer",
  transferChip: "Free with your chip",
  // {points}
  transferHit: "Costs {points} points",
  transferChange: "No extra cost: he's new this week",
  // {name}
  undoBrings: "Brings {name} back",
  bestReplacement: "Best replacement",
  afterHit: "after the 4-point hit",
  replace: "Swap in",
  // {name}
  replaceWith: "Swap in {name}",
  fixturesKey: "Capitals are home games. Projected points beneath.",
  // {value}
  owned: "owned by {value} of managers",
  // {value}
  ownedNear: "owned by {value} of managers near your rank",
  profile: "Full player page",
};

/** The ownership page, below its header. */
export const OWNERSHIP = {
  table: "Highest effective ownership",
  gameweekSwitch: "Gameweek",
  bandSwitch: "Rank level",
  // {gameweek}
  viewPlaying: "Gameweek {gameweek} · playing now",
  // {gameweek}
  viewPlayed: "Gameweek {gameweek} · last played",
  // {gameweek}
  viewPlanned: "Gameweek {gameweek} · planned",
  // {gameweek}
  squad: "Your Gameweek {gameweek} squad",
  bench: "Your bench",
  // {gameweek}
  yourTeamNote:
    "Your Gameweek {gameweek} team, bench and all, as it lined up at the deadline. Anyone you've signed since joins in from the next one.",
  // {gameweek}
  freeHitNote:
    "You played your Free Hit in Gameweek {gameweek}, so this is that one-week team, not the squad you went back to.",
  // {gameweek}
  plannedNote:
    "Your planner team for Gameweek {gameweek}, transfers, captain and bench included. Made a move on the FPL site? Make it in the planner too and it shows up here.",
  // {gameweek} {sample}
  waiting:
    "Gameweek {gameweek} ownership is still being counted, so these are Gameweek {sample} numbers. The new ones usually land within a couple of hours of the deadline.",
  // {gameweek}
  noTeam: "Add your team ID above to see your Gameweek {gameweek} squad.",
  // {gameweek}
  noPlan: "No plan for Gameweek {gameweek} yet.",
  openPlanner: "Open the planner",
  // {next} {sample}
  projectedNote:
    "Gameweek {next} is projected from Gameweek {sample} picks, adjusted for each player's fixture and fitness. Transfers since that deadline aren't in it.",
  threats: "Working against you",
  threatsBlurb: "Every point these score costs you ground on managers at this level.",
  compare: "Compare my team",
  loading: "Loading your team…",
  loadFailed: "Could not load that team.",
  invalidId: "Enter your FPL team ID — the number in your team's URL on the FPL site.",
  // {rank} {band}
  rankLine: "Ranked {rank} — comparing you with {band}.",
  noPicks: "No picks for that team this gameweek.",
};

/** The differentials view, below its header. */
export const DIFFERENTIALS = {
  // {rank} {band}
  rankLine: "Ranked {rank}, so you are chasing the {band}. Their ownership is the bar to beat.",
  noRank: "Connect your team on My team and this picks the band above your rank. Until then, it chases the top 10k.",
  chasing: "Chasing",
  over: "Over",
  under: "EO up to",
  selling: "Selling",
  sort: "Sort by",
  sortGain: "Gain on them",
  nobody: "Nobody: show every position",
  // {budget}
  affordable: "Only players up to £{budget}m (his price plus your bank)",
  // {name} {xp} {eo} {band} {gain}
  sellerLine:
    "{name}: {xp} xP at {eo}% EO in the {band}, so +{gain} on them. The last column is what each replacement gains you over keeping him.",
  position: "Position",
  yours: "Yours",
  risingHint: "The band above owns him more than yours: the climbers are already buying.",
  none: "Nobody fit is projected to score at or under that ownership. Raise the EO limit.",
  empty: "No ownership sample yet. Differentials appear once a gameweek's picks are in.",
  // {band} {threshold}
  caption: "Players at or under {threshold}% effective ownership in the {band}, by projected points gained on them.",
  // {band}
  footnote:
    "Gain on them is projected points times the share of the {band} who would not score them with you: a 10% EO player's 5 points gain you 4.5 on the average manager there. Effective ownership is projected for the next gameweek from the latest sample; anyone less than 75% likely to play is left out.",
  // The Safe / Differential toggle on suggested transfers.
  kind: "Kind of transfer",
  safe: "Safe",
  differential: "Differential",
  // {band}
  weighted: "Weighted by how few managers in the {band} own each player: points they don't also score.",
  // {band}
  gainOn: "on the {band}",
};

/** Best transfers on My team, and Suggestions in the planner. */
export const TRANSFERS = {
  rollTitle: "Roll it",
  // {cost} {value} {deadlines}
  roll: "Waiting a week costs {cost} points at most. The extra free transfer is worth about {value}, with {deadlines} deadlines in the next two weeks.",
  moveTitle: "Worth making now",
  move: "Waiting a week would cost up to {cost} points. An extra free transfer is worth about {value}, with {deadlines} deadlines in the next two weeks.",
  moveFull: "You already have five free transfers, the most you can hold, so an unused one is lost.",
  congested: "Only players with an hour in at least {nailed} of their last {recent} matches are suggested while games come this fast.",
  // {name} {yellows}
  booking: "{name} is on {yellows} yellows: one more is a ban",
  moves: "Moves",
  over: "Over",
  oneMove: "1 move",
  // {size}
  manyMoves: "{size} moves",
  // Under the toggles on My team
  elevenOnly: "Gains count only players who would make your best eleven.",
  nextGameweek: "Next GW",
  // {weeks}
  someGameweeks: "{weeks} GWs",
  // {weeks}
  allGameweeks: "All {weeks}",
  // {size} {span}
  noSets:
    "No set of {size} transfers beats rolling over the next {span}, once hits are counted. Try fewer moves or a longer run.",
  // {gameweek} — moves already in the planner, above the suggestions
  planned: "In your plan for Gameweek {gameweek}:",
  changePlan: "Change in Planner",
  // {gameweek}
  from: "From your Gameweek {gameweek} squad, plus whatever your Planner has lined up. Moved on the FPL site? Tell the Planner, or we’ll cheerfully spend that money twice.",
  noSellPrices:
    "Couldn’t fetch what you paid, so sales are counted at today’s price. Treat the change as optimistic.",
};

// Squad value and bank on My team
export const TEAM_MONEY = {
  value: "Squad value",
  bank: "In the bank",
  planned: "Includes your planned moves",
  deadline: "As of the last deadline",
};

/** The rotations page, below its header. */
export const ROTATIONS = {
  fixtures: "Fixture difficulty",
  cleanSheets: "Clean sheets",
  goals: "Goals",
  weeks: "Weeks",
  maxPrice: "Players up to",
  with: "Rotates with",
  anyClub: "Any club",
  yours: "Your clubs:",
  empty: "No pairs of clubs fit. A pair only counts if each club gets at least a third of the starts: otherwise one is a passenger.",
  clashes: "clash weeks",
  noClashes: "no clash weeks",
  hardAlone: "bad weeks alone:",
  easier: "easier fixture on average",
  cleanSheetWeek: "clean-sheet chance a week",
  goalsWeek: "expected goals a week",
  betterAlone: "for the better club alone",
  start: "Start",
  starts: "starts",
  nobody: "nobody under the price",
  groups: { keepers: "Keepers", defenders: "Defenders", attackers: "Mids & forwards" },
};

/** The price pages, below their headers. */
export const PRICES = {
  predictions: "Predictions",
  recent: "Recent changes",

  // The clock.
  next: "Next price changes in",
  // {uk}
  atUk: "At {uk}",
  // {local} {uk}
  atLocal: "At {local} your time ({uk})",
  updated: "Updated",
  cadence: "FPL recalculates every 15 minutes",
  stale: "Prices have changed since these figures. New ones are on their way.",
  offline: "FPL is not answering. These are the last figures we have.",

  // The connected team.
  connect: "Add your team to see what you paid and what you would get.",
  connectChanges: "Add your team to pick out your own players.",
  connectAction: "Add team",
  badId: "Digits only: it is the number in your FPL team's address.",
  teamLoading: "Loading your team…",
  // {team} {gameweek}
  teamLoaded: "{team}, as it stood at the Gameweek {gameweek} deadline.",
  yourTeam: "Your team",
  disconnect: "Disconnect",
  yours: "Yours",

  // The filters.
  search: "Search player or club",
  searchLabel: "Search players",
  directionLabel: "Direction",
  directions: { all: "Rise & drop", rise: "Rise", drop: "Drop", locked: "Locked" },
  groupLabel: "Players",
  groups: {
    all: "All players",
    mine: "My team",
    GKP: "Goalkeepers",
    DEF: "Defenders",
    MID: "Midfielders",
    FWD: "Forwards",
  },
  reset: "Reset",

  // The predictions table.
  columns: {
    player: "Player",
    status: "Status",
    progress: "Progress",
    projected: "Predicted",
    net: "Net transfers",
    cost: "Price",
    paid: "You paid",
    sell: "You'd get",
  },
  hints: {
    player: "Sort by name",
    status: "How likely FPL thinks a change is next time",
    progress: "How far he is towards a change now. 100% is due",
    projected: "Where FPL expects his progress to be when prices next change",
    net: "Transfers in less transfers out this gameweek",
    cost: "His price today",
    paid: "What you bought him for",
    sell: "What selling him today would give you",
  },
  status: {
    "very-rise": "Very likely to rise",
    rise: "Likely to rise",
    hold: "Unlikely to change",
    drop: "Likely to drop",
    "very-drop": "Very likely to drop",
    calibrating: "Calibrating",
    locked: "Locked",
  },
  // {days}
  unlocks: "Unlocks in {days} days",
  unlocksOne: "Unlocks in 1 day",
  up: "Up",
  down: "Down",

  // The recent changes table.
  changeColumns: { player: "Player", date: "Date", change: "Change", from: "Was", to: "Now" },

  loading: "Loading…",
  failed: "FPL is not answering right now. This page will keep trying.",
  changesFailed: "FPL's list of changes is not available right now. This page will keep trying.",
  nobody: "Nobody fits that. Loosen a filter, or check the spelling.",
  noChanges: "No price changes fit that.",
  mineNeedsTeam: "Add your team above to see only your players.",
};

/** The lineups page, below its header. Labels live with the components. */
export const LINEUPS = {
  odds: "The odds",
  // {attack} {xg} {rank} {defence} {xgc} {rankc}
  matchup: "{attack} create {xg} xG a game ({rank}); {defence} allow {xgc} ({rankc}).",
  picks: "Best picks from this match",
  news: "Team news",
  /** Beside a formation that is a default rather than one the club has played. */
  formationGuess: "our guess",
  form: "How they have been playing",
  empty: "No fixtures to predict yet. They appear once the next gameweek is scheduled.",
};

/** Player pages. Labels live with the page; this is the prose. */
export const PLAYER = {
  next: "The Scout's expected points for each of his next ten gameweeks.",
  // {duties}, e.g. "1st on penalties, ahead of Gyökeres and Ødegaard"
  setPieces: "Set pieces: {duties}",
  nextDefensive:
    "The Scout's expected points for each of his next ten gameweeks, and underneath, his side's chance of keeping a clean sheet.",
  season: "Every match this season.",
  luck: "Points from his goals and assists, against what his chances were worth.",
  // {oneIn} — how rarely chance alone would produce his returns.
  luckUnusual: "Returns like these from chances like his come about 1 time in {oneIn}.",
  luckOrdinary: "Nothing unusual: returns like these come along often from chances like his.",
  percentiles:
    "Against other {position}s with 450+ minutes. The bar is the percentile; the number is the real value.",
  ownership: "Effective ownership counts a start once and a captaincy twice.",
  price: "One point a day, from the price snapshots taken every three hours.",
  empty: "No minutes this season yet.",
};

/** The footer. */
export const COLOPHON = {
  blurb:
    "Fantasy Premier League numbers, arranged so you can read them. The working is always shown — you make the call.",
  disclaimer:
    "Not affiliated with, endorsed by, or connected to the Premier League, the Football Association Premier League Limited, or the official Fantasy Premier League game. For information only — not betting, gambling, or financial advice.",
};

/**
 * Fill `{placeholders}` in a string.
 *
 * A key with no value is left alone rather than replaced with "undefined", so
 * a typo in the copy shows up as a visible brace instead of silently reading
 * as though it were meant.
 */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
