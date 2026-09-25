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
 *   too many.
 * - `standfirst` — the paragraph under the headline. Two or three sentences.
 * - `note` — the caveat with the lime rule down its left. Use it when a number
 *   on the page would mislead without it, and not otherwise.
 * - `footnote` — small print at the foot of the page.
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
    standfirst:
      "Expected points for the next {horizon} gameweeks, built from what players create, how good their team is at creating it, and who they have to play. Sorted into the ones everybody already owns and the ones nobody has noticed.",
    // Shown for the first few gameweeks only (see app/scout/page.tsx).
    note: {
      lead: "Early on, most of this is last season.",
      body: "A player's own numbers only start outweighing their history once they have played about six matches, so until then the projection leans on where they left off and who they face next. It gets sharper every week.",
    },
    footnote:
      "Back-tested over four seasons: a twenty-player shortlist picked this way went on to average 4.67 points each per gameweek, against 4.40 for picking whoever had the most points so far and 4.13 for picking whoever was most owned. The league average is 1.16. Every pick who did not play counts as zero, so rotation risks are punished rather than excused.",
  },

  luck: {
    title: "Luck — Hightz",
    description:
      "Who is scoring far beyond their chances, who is owed a return, and which defences are keeping clean sheets they have not earned.",
    kicker: "Luck",
    headline: "Hot streak,\nor hot air?",
    standfirst:
      "Every goal and assist, set against the chances behind it. Some players are scoring far more than those chances are worth and some far less. Four seasons of history say the gap closes — almost all of it, and quickly.",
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
    standfirst:
      "The five best captains for Gameweek {gameweek}, ranked by expected points. Next to each: how often he hauls and how often he blanks — because two players with the same average can be very different bets, and the armband doubles whichever one you picked.",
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
    standfirst:
      "Own a player from each of two clubs whose hard fixtures never land in the same week, start whichever has the kinder one, and the slot is always playing. Here are the clubs that fit best, and who to own at each: two keepers, two defenders, or a midfielder and a forward.",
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
    standfirst:
      "The fifteen players the top 10k own most going into Gameweek {gameweek}, the eleven they start most, and their most-captained player. Every card shows effective ownership: what that player's points are worth to them.",
    note: {
      lead: "Not enough of the sample yet.",
      body: "The template appears once this gameweek's sample of the top 10k is in.",
    },
    // {sampled} {margin}
    footnote:
      "From a random sample of {sampled} managers in the top 10k, taken after the deadline; every percentage is within about ±{margin} points of the true figure, 19 times out of 20. Effective ownership counts a start once, a captaincy twice and a triple captain three times.",
  },

  ownership: {
    title: "Ownership near you — Hightz",
    description:
      "Effective ownership among managers at your level, and exactly where your team is exposed to them.",
    kicker: "Ownership",
    headline: "Ownership,\nnear you.",
    // {gameweek} — the gameweek the picks are from.
    standfirst:
      "Effective ownership for Gameweek {gameweek} at every level of the game, from the top 10k down. Put your team in to see the managers ranked around you — who they start, who they captain, and where you differ.",
    note: {
      lead: "Effective ownership is what a player's points are worth to them.",
      body: "Starting him counts once, captaining him twice, a triple captain three times. At 150%, every point he scores gains the average manager in that band one and a half — and costs you the same if you do not have him.",
    },
    // {sampled} {margin} {bands} — sample size, 95% margin, and the bands.
    footnote:
      "Picks only become visible once a deadline passes, so this is always the gameweek just locked. Each band is a random sample of {sampled} managers; any percentage here is within about ±{margin} points of the true figure, 19 times out of 20. Updated automatically after every deadline.",
  },

  lineups: {
    title: "Predicted lineups — Hightz",
    description:
      "Predicted lineups for every fixture in the next gameweek, with the odds, each side's form in expected goals, team news and the best FPL picks from the match.",
    kicker: "Lineups",
    headline: "Who starts.",
    // {gameweek}
    standfirst:
      "Pick a Gameweek {gameweek} fixture: both predicted elevens, the odds from each side's expected goals, how both teams have really been playing, and who to pick from the match.",
    note: {
      lead: "Positions are the game's four, not the manager's.",
      body: "A wing-back the game calls a midfielder is a midfielder here, so a back five can read as 3-6-1. The eleven is what matters; the shape is a rough guide.",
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
    standfirst:
      "Load your team, then plan the next fifteen gameweeks: transfers, chips and captains, with the bank, free transfers and hits worked out as you go.",
    note: {
      lead: "Proj is the Scout's expected points.",
      body: "The same model as the Scout — the chances a player gets, his minutes, his team and the opponent — discounted for anyone the game flags as doubtful, with the captain doubled. It is a projection, not a promise: it cannot see rotation coming.",
    },
  },

  squad: {
    title: "Your squad — Hightz",
    description:
      "Connect your Fantasy Premier League team by ID to see your season history, mini-leagues and squad value.",
    kicker: "Your squad",
    headline: "Your Squad.",
    standfirst:
      "Type in your team ID and Hightz will pull your history, your rank and the mini-leagues you are in. No sign-up, no password, nothing stored on a server.",
  },

  leagues: {
    title: "Leagues — Hightz",
    description:
      "Live mini-league tables: everyone's score as it stands, including the bonus points the game has not applied yet.",
    kicker: "Leagues",
    headline: "Who's winning,\nfor now.",
    standfirst:
      "Your mini-league, scored live while the games are on — bonus points included before the game gets round to awarding them, and a count of who still has players left to play.",
  },

  fixtures: {
    title: "Fixtures & ticker — Hightz",
    description:
      "Every Premier League club's upcoming fixtures, colour-coded by difficulty, with the easiest runs first.",
    kicker: "Fixtures",
    headline: "The Fixtures.",
    standfirst:
      "Every club's next fixtures, coloured by difficulty and ordered so the easiest runs float to the top. This is the view worth checking before you plan two transfers ahead.",
  },

  players: {
    title: "Players — Hightz",
    description:
      "Every Fantasy Premier League player, sortable on points, expected goals, assists, minutes, price and more.",
    kicker: "Players",
    // {count} — how many players are in the table.
    headline: "The Players.",
    standfirst:
      "All {count} of them, sortable on any column. Expected goals and assists are the ones worth trusting over a short run — they describe the chances a player got, which repeats, rather than whether they went in, which does not.",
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
    standfirst:
      "Who leads what. Filter by position to find the best defender for clean sheets or the midfielder quietly racking up bonus, then go and see how they got there.",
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
    standfirst:
      "Pick players of the same position and see what kind of footballer each one is. Every axis is a percentile against their positional peers, so the shape shows strengths rather than raw totals.",
  },

  explore: {
    title: "Explore — Hightz",
    description:
      "Plot any two Fantasy Premier League metrics against each other to find players who are good at both.",
    kicker: "Explore",
    headline: "Find the\ncorner.",
    standfirst:
      "A sorted table shows you who leads one column. It cannot show you who is good at two things at once — and that is usually the player worth buying. Put any two metrics on the axes and look at the top right.",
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
    standfirst:
      "All twenty clubs, with the game's own ratings of their attack and defence at home and away — the numbers behind every fixture difficulty colour. Search for one, or pick a badge.",
    footnote:
      "Strength is the game's own rating of each side — higher is stronger, revised through the season, and the root of every difficulty colour on this site.",
  },

  price: {
    title: "Price watch — Hightz",
    description:
      "See how the market is moving.",
    kicker: "Price watch",
    headline: "Price Watch.",
    standfirst:
      "FPL changes prices once a day, overnight, driven by how many managers are buying and selling. The game never publishes the history of those numbers, so Hightz samples them every three hours and keeps the record.",
    note: {
      lead: "This is pressure, not a prediction.",
      body: "FPL has never published the thresholds that trigger a change, and they shift with ownership. Treat a player near the top as at risk tonight, not certain to move.",
    },
  },

  news: {
    title: "News — Hightz",
    description:
      "Every knock, ban and departure across the Premier League, newest first, and how many managers it hurts.",
    kicker: "News",
    headline: "Bad news,\nmostly.",
    // {count} — how many players currently carry a status note.
    standfirst:
      "{count} players have a note against their name right now — knocks, bans, and a fair few who quietly moved abroad. Newest first, or sort by ownership to see which of them is about to ruin the most teams.",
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
  /** Under the clock. {date}, {time} and {kickoff} are filled in. */
  deadlineLine:
    "{kickoff} kicks off first. After that your team is locked, so the arguing has to happen before then.",
  /** The line used when no fixtures have been announced for that gameweek. */
  deadlineNoFixtures: "Fixtures to be confirmed.",

  about: {
    heading: "Every number the game\ngives you, arranged\nso you can read it.",
    body: [
      "Hightz pulls the official Fantasy Premier League data every few hours and lays it out properly. Fixture runs you can scan in one look. Player numbers you can sort without exporting a spreadsheet. Price pressure as it builds, not after it has happened.",
      "Where Hightz does have an opinion — who to buy, who is riding their luck — it shows its working, so you can disagree with it properly. The decision is more fun when it is yours; this just makes sure you are making it with everything on the table.",
    ],
  },

  indexHeading: "Start here",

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
  selectToReplace: "Pick a player on the pitch to replace, or ask for suggestions.",
  saleValue:
    "Sale values assume today's prices: the game only shows what you paid to you. Free transfers are worked out from your season so far — adjust them if you have made moves since.",
  suggestionsEmpty: "Nothing on the market beats what you have over the weeks left. That is a good sign.",
  suggestionsBlurb:
    "The best single move for each player you own, judged over every gameweek left in the plan, not just this one.",
  // {count} — how many weeks the plan covers.
  horizon: "Next {count} gameweeks",
};

/** The ownership page, below its header. */
export const OWNERSHIP = {
  table: "Highest effective ownership",
  yourTeam: "Your team against this band",
  // {gameweek}
  yourTeamNote:
    "Your Gameweek {gameweek} team, bench and all, as it lined up at the deadline. Anyone you've signed since joins in from the next one.",
  // {gameweek}
  freeHitNote:
    "You played your Free Hit in Gameweek {gameweek}, so this is that one-week team, not the squad you went back to.",
  // {gameweek}
  plannedNote:
    "Your planner team for Gameweek {gameweek}, transfers, captain and bench included, against how this band is projected to line up for it (below). Made a move on the FPL site? Make it in the planner too and it shows up here.",
  // {next} {sample}
  projectedNote:
    "Gameweek {next} is projected from who managers picked in Gameweek {sample}, before anyone was autosubbed off, moved for each player's change of fixture: owners start a player more against an easier side. A player less likely to play than at that deadline is started less; one back from a knock is started as often as similarly popular players at his position; a blank is nobody's. Transfers made since the deadline aren't in it.",
  // {gameweek}
  useConfirmed: "Use my Gameweek {gameweek} team instead",
  usePlanned: "Back to my planned team",
  threats: "Working against you",
  threatsBlurb: "Every point these score costs you ground on managers at this level.",
  differentials: "Working for you",
  differentialsBlurb: "Every point these score gains you ground.",
  // {rank} {band}
  rankLine: "Ranked {rank} — comparing you with {band}.",
  noPicks: "No picks for that team this gameweek.",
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

/** The lineups page, below its header. Labels live with the components. */
export const LINEUPS = {
  odds: "The odds",
  // {attack} {xg} {rank} {defence} {xgc} {rankc}
  matchup: "{attack} create {xg} xG a game ({rank}); {defence} allow {xgc} ({rankc}).",
  picks: "Best picks from this match",
  news: "Team news",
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
