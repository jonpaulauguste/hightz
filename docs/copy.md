# Site copy

Every piece of writing on the site, in one place. Edit the wording here and
hand it back, or edit `frontend/content/copy.ts` directly — this document is
generated from that file by `npm run copy:doc`, so the two cannot disagree.

**What the fields mean**

| Field | Where it appears |
|---|---|
| `title` | Browser tab and search results |
| `description` | Search results and link previews. One sentence. |
| `kicker` | The small label above the headline |
| `headline` | The big type. `⏎` marks a deliberate line break. |
| `standfirst` | The paragraph under the headline |
| `note` | The caveat with the lime rule down its left |
| `footnote` | Small print at the foot of the page |

`{braces}` are filled in with a real value at render time — leave them where
they are. Anything not listed here (buttons, column headings, filter labels)
is part of the interface rather than the writing, and lives with its component.

## /scout

**title**

```
The Scout — Hightz
```

**description**

```
Who is worth buying for the gameweeks ahead, from underlying numbers, team quality and the fixtures — with the reasoning shown.
```

**kicker**

```
The Scout
```

**headline**

```
Buy him
⏎ before they do.
```

**standfirst**

```
Expected points for the next {horizon} gameweeks, split into who everyone owns and who nobody has noticed.
```

**note — lead (shown bold)**

```
Early on, most of this is last season.
```

**note — body**

```
A player's own numbers only start outweighing their history once they have played about six matches, so until then the projection leans on where they left off and who they face next. It gets sharper every week.
```

**footnote**

```
Back-tested over the last two seasons, a gameweek at a time: a twenty-player shortlist picked this way went on to average 4.92 points each per gameweek, against 4.23 for picking whoever had the most points so far and 4.03 for picking whoever was most owned. The league average is 1.16. Every pick who did not play counts as zero, so rotation risks are punished rather than excused. The chance of playing an hour comes from a model trained on four seasons of who played, which beat the rule of thumb it replaced on every measure.
```

## /luck

**title**

```
Luck — Hightz
```

**description**

```
Who is scoring far beyond their chances, who is owed a return, and which defences are keeping clean sheets they have not earned.
```

**kicker**

```
Luck
```

**headline**

```
Hot streak,
⏎ or hot air?
```

**standfirst**

```
Goals and assists against the chances behind them. The gap tends to close, and fast.
```

**note — lead (shown bold)**

```
Early on, most of this is noise.
```

**note — body**

```
That is rather the point: noise is what fades. A name at the top of either list is a reason to look closer, not a sure thing.
```

**footnote**

```
Expected points are the goals and assists a player's chances were worth, scored with the real rules: a goal is 6 points to a defender, 5 to a midfielder and 4 to a forward, an assist 3. Keepers are left out — their points come from elsewhere. Players need {minMinutes} minutes to appear.
```

## /captain

**title**

```
Captaincy — Hightz
```

**description**

```
The five best captain options for the next gameweek, with how often each one hauls and how often he blanks.
```

**kicker**

```
Captaincy
```

**headline**

```
Who gets
⏎ the armband?
```

**standfirst**

```
The five best armbands for Gameweek {gameweek}: expected points, and how often each hauls or blanks.
```

**footnote**

```
Back-tested over {gameweeks} gameweeks ({seasons}): captaining the top pick here averaged {scout} points before the armband, against {owned} for the most-owned player and {topScorer} for the season's top scorer so far. That is an edge of {edge} points a week, give or take {se} — real, modest, and not a certainty.
```

## /rotations

**title**

```
Rotations — Hightz
```

**description**

```
Pairs of Premier League clubs whose Fantasy fixtures cover each other, and the cheap players at each worth owning to rotate them.
```

**kicker**

```
Rotations
```

**headline**

```
Two clubs,
⏎ no bad weeks.
```

**standfirst**

```
Pairs of clubs whose hard fixtures never clash. Own one from each and start the kinder fixture.
```

**footnote**

```
Fixture difficulty is FPL's own rating; a clash is a week when both clubs' fixtures are 4 or 5, or a blank, and ties go to the likelier clean sheet. Clean sheets and goals are the Scout's odds for each fixture, the same numbers behind every projection. A pair only counts if each club gets at least a third of the starts over the {weeks} weeks shown. Players suggested are regular starters, at least two projected points a week, best projected first, with the total over the same weeks.
```

## /template

**title**

```
Elite template — Hightz
```

**description**

```
The team the top 10k are running: their most-owned players, as an eleven, with effective ownership.
```

**kicker**

```
Elite template
```

**headline**

```
The top 10k,
⏎ in one team.
```

**standfirst**

```
What the top 10k own, start and captain for Gameweek {gameweek}.
```

**note — lead (shown bold)**

```
Not enough of the sample yet.
```

**note — body**

```
The template appears once this gameweek's sample of the top 10k is in.
```

**footnote**

```
From a random sample of {sampled} managers in the top 10k, taken after the deadline; every percentage is within about ±{margin} points of the true figure, 19 times out of 20. Effective ownership counts a start once, a captaincy twice and a triple captain three times.
```

## /differentials

**title**

```
Differentials — Hightz
```

**description**

```
Good Fantasy Premier League picks the managers above your rank mostly do not own, ranked by the ground they would gain you.
```

**kicker**

```
Differentials
```

**headline**

```
Pass them,
⏎ don't *copy* them.
```

**standfirst**

```
Players the band above you has largely ignored for Gameweek {gameweek}, ranked by what they would gain you on it.
```

## /ownership

**title**

```
Ownership near you — Hightz
```

**description**

```
Effective ownership among managers at your level, and exactly where your team is exposed to them.
```

**kicker**

```
Ownership
```

**headline**

```
Ownership,
⏎ near you.
```

**standfirst**

```
Effective ownership for Gameweek {gameweek} at every level. Add your team to see where you differ.
```

**note — lead (shown bold)**

```
Effective ownership is what a player's points are worth to them.
```

**note — body**

```
Starting him counts once, captaining him twice, a triple captain three times. At 150%, every point he scores gains the average manager in that band one and a half — and costs you the same if you do not have him.
```

**footnote**

```
Picks only become visible once a deadline passes, so each band is sampled from the gameweek just locked and carried forward to the next one using each player's chance of playing. Each band is a random sample of {sampled} managers; any percentage here is within about ±{margin} points of the true figure, 19 times out of 20. Updated automatically after every deadline.
```

## /lineups

**title**

```
Predicted lineups — Hightz
```

**description**

```
Predicted lineups for every fixture in the next gameweek, with the odds, each side's form in expected goals, team news and the best FPL picks from the match.
```

**kicker**

```
Lineups
```

**headline**

```
Who *should* start.
```

**standfirst**

```
Predicted elevens, odds and form for every Gameweek {gameweek} fixture.
```

**note — lead (shown bold)**

```
The shape is the one each club has been playing lately.
```

**note — body**

```
Managers change their minds, usually just after you have settled on a captain. Trust the eleven first and the formation second. Where it says our guess, we have not seen enough of a side to know, so it gets a 4-2-3-1 and our best wishes.
```

**footnote**

```
Back-tested over {seasons}. The predicted eleven gets {xi} of starters right — as good as assuming last week's team, which is hard to beat without team news; the game's injury flags are added on top. When a regular misses out, the stand-in named here starts {deputy} of the time, against {fallback} for the next player in his position. The odds, over {matches} matches, are {skill} better than knowing only how often home sides win, draw and lose: a real edge, and a modest one. A bookmaker knows more.
```

## /planner

**title**

```
Planner — Hightz
```

**description**

```
Plan transfers, chips and captains across the next fifteen Fantasy Premier League gameweeks, with bank, free transfers and hits tracked for you.
```

**kicker**

```
Planner
```

**headline**

```
The Planner.
```

**standfirst**

```
Plan fifteen gameweeks of transfers, chips and captains, with the bank, free transfers and hits tracked.
```

**note — lead (shown bold)**

```
Proj is the Scout's expected points.
```

**note — body**

```
The same model as the Scout — the chances a player gets, his minutes, his team and the opponent — discounted for anyone the game flags as doubtful, with the captain doubled. It is a projection, not a promise: it cannot see rotation coming.
```

## /team

**title**

```
My team — Hightz
```

**description**

```
Connect your Fantasy Premier League team by ID: your gameweek live, your mini-leagues scored live, and your season so far.
```

**kicker**

```
My team
```

**headline**

```
Your team.
```

**standfirst**

```
Your gameweek and mini-leagues, scored live. Just a team ID: no sign-up.
```

## /fixtures

**title**

```
Fixtures & ticker — Hightz
```

**description**

```
Every Premier League club's upcoming fixtures, colour-coded by difficulty, with the easiest runs first.
```

**kicker**

```
Fixtures
```

**headline**

```
The Fixtures.
```

**standfirst**

```
Every club's next run, coloured by difficulty, easiest at the top.
```

## /players

**title**

```
Players — Hightz
```

**description**

```
Every Fantasy Premier League player, sortable on points, expected goals, assists, minutes, price and more.
```

**kicker**

```
Players
```

**headline**

```
The Players.
```

**standfirst**

```
All {count}, sortable on any column. On a short run, trust expected goals over goals.
```

**note — lead (shown bold)**

```
These are last season's totals.
```

**note — body**

```
Until a ball is kicked, last season is all anyone has — old numbers, new prices. Read them as a form guide, not as this year's form.
```

## /leaders

**title**

```
Leaders — Hightz
```

**description**

```
Who tops the Premier League for goals, assists, bonus, clean sheets and value.
```

**kicker**

```
Leaders
```

**headline**

```
Top of
⏎ the lot.
```

**standfirst**

```
Who leads what this season, updated as the goals go in.
```

**note — lead (shown bold)**

```
This season only.
```

**note — body**

```
The boards update while the matches are on, so a scorer turns up here about a minute after the ball does.
```

## /compare

**title**

```
Compare — Hightz
```

**description**

```
Compare Fantasy Premier League players side by side on a radar of expected goals, assists, threat, creativity and defensive work.
```

**kicker**

```
Compare
```

**headline**

```
Head to Head.
```

**standfirst**

```
Players of one position, every axis a percentile against their peers.
```

## /explore

**title**

```
Explore — Hightz
```

**description**

```
Plot any two Fantasy Premier League metrics against each other to find players who are good at both.
```

**kicker**

```
Explore
```

**headline**

```
Find the
⏎ corner.
```

**standfirst**

```
Any two metrics on one chart. The player worth buying is usually in the Barry zone.
```

**note — lead (shown bold)**

```
Looking for shots or big chances?
```

**note — body**

```
Nobody gives those away for free. Threat is the closest stand-in — it is built from shot volume and where the shots came from — and Creativity does the same job for chances created.
```

## /teams

**title**

```
Teams — Hightz
```

**description**

```
All twenty Premier League clubs, and the fixtures ahead of them.
```

**kicker**

```
Teams
```

**headline**

```
The Teams.
```

**standfirst**

```
All twenty clubs, with the game's attack and defence ratings behind every difficulty colour.
```

**footnote**

```
Strength is the game's own rating of each side — higher is stronger, revised through the season, and the root of every difficulty colour on this site.
```

**standfirst, pre-season variant**

```
FPL rates every club's strength at home and away, and those numbers drive fixture difficulty. The separate attack and defence ratings reset for the new season and return once matches have been played.
```

## /price

**title**

```
Price changes — Hightz
```

**description**

```
Which Fantasy Premier League players are about to rise or fall in price, and a countdown to the next change.
```

**kicker**

```
Price watch
```

**headline**

```
Price Watch.
```

**standfirst**

```
Who is about to rise or fall, how close each player is, and how long you have.
```

**note — lead (shown bold)**

```
The figures are FPL's own.
```

**note — body**

```
Progress is how far a player has moved towards a price change: at +100% he is due a rise, at −100% a drop. Predicted is where FPL expects him to be when prices next change, and that is what decides his status. Very likely means it passes 100%, likely that it gets within a few points. It is a guide, not a guarantee.
```

**footnote**

```
What you paid is worked out from your team's public transfer history, up to the last deadline. You sell at today's price if it has dropped since you bought, and otherwise keep half the rise, rounded down to £0.1m. A dash means your team joined after Gameweek 1 and has had the player from the start, which FPL does not show.
```

## /priceChanges

**title**

```
Recent price changes — Hightz
```

**description**

```
Every recent Fantasy Premier League price rise and fall, night by night.
```

**kicker**

```
Price watch
```

**headline**

```
What moved.
```

**standfirst**

```
Every recent rise and fall, newest first.
```

## /priceTransfers

**title**

```
Last 24 hours — Hightz
```

**description**

```
Who Fantasy Premier League managers have bought and sold over the last 24 hours.
```

**kicker**

```
Price watch
```

**headline**

```
In and out.
```

**standfirst**

```
Who managers have bought and sold in the last 24 hours, sampled every three.
```

## /news

**title**

```
News — Hightz
```

**description**

```
Every knock, ban and departure across the Premier League, newest first, and how many managers it hurts.
```

**kicker**

```
News
```

**headline**

```
Bad news,
⏎ mostly.
```

**standfirst**

```
{count} players with a note against their name, newest first.
```

**footnote**

```
The wording is the game's own; the labels are ours. It lands when it lands, which is sometimes a beat after the manager already said it out loud.
```

## / (front page)

**deadline kicker**

```
{gameweek} · Deadline
```

**line under the clock**

```
{kickoff} kicks off first. After that your team is locked, so the arguing has to happen before then.
```

**line when fixtures are unannounced**

```
Fixtures to be confirmed.
```

## The Scout — the three shelves

**popular — title**

```
The obvious ones
```

**popular — blurb**

```
Over 10% owned. Not having them is the risk.
```

**spicy — title**

```
Spicy
```

**spicy — blurb**

```
Between 5% and 10%. Enough of a differential to matter, not enough to be lonely.
```

**differential — title**

```
Under the radar
```

**differential — blurb**

```
Under 5% owned. Now we're talking.
```

## Luck — below the header

**over — title**

```
Riding their luck
```

**over — blurb**

```
Scoring well beyond their chances. Enjoy it while it lasts.
```

**under — title**

```
Owed one
```

**under — blurb**

```
Getting the chances, not the returns. The returns tend to turn up.
```

**teams — title**

```
Clean sheets, earned and otherwise
```

**teams — blurb**

```
Clean sheets kept against the number their defending says they should have. Ranks are out of twenty, per match played.
```

**teams — standout line**

```
{team}: {cs} clean {sheets} from {xcs} expected — {rankCs} in the league for clean sheets, {rankXgc} for chances conceded.
```

**recent view unavailable**

```
The last {recent} gameweeks are the whole season until Gameweek {from}.
```

**empty state**

```
Nothing to weigh up yet. Once a few gameweeks have been played, this fills itself in.
```

**chart — title**

```
The next six gameweeks follow the chances, not the goals
```

**chart — caption**

```
Players grouped into tenths by how lucky their first six gameweeks were. Points per 90 minutes.
```

**how this works — title**

```
How this works
```

**how this works — What a chance is worth**

```
Every chance comes with an expected-goals value: the share of chances like it that go in. Add up a player's and you have the goals his chances were worth. Multiply by what a goal is worth in his position, do the same for assists, and you have the points he should have from them. The gap is what he actually got, minus that.
```

**how this works — Assists need one adjustment**

```
The game hands out assists more generously than expected assists measure them — deflections, rebounds and won penalties all count. It works out at {ratio} assists for every 1.0 xA, season after season, so xA is scaled up by that before the comparison. Skip it and nearly everyone looks lucky.
```

**how this works — What “1 in N” means**

```
Give a player exactly these chances again, let each go in at its expected rate, and count how often he does at least this well — or, on the other list, this badly. 1 in 3 is nothing. 1 in 50 is worth a raised eyebrow.
```

**how this works — Why nobody here is proven**

```
{unusual} of {qualifying} players are at 1 in 20 or rarer on the lucky side. Look at enough players and chance alone puts about {chance} there. So these lists show who has been lucky, not who is a great finisher — that takes far longer than a few weeks to show.
```

**how this works — Does it actually fade?**

```
Four seasons ({seasons}), cut into six-gameweek stretches, and each player's stretch set against his next one: {pairs} comparisons in all. The luckiest tenth scored {topPast} points per 90 when their chances were worth {topExpected} — then scored {topNext}. The unluckiest tenth scored {bottomPast}, were worth {bottomExpected}, then scored {bottomNext}.
```

**how this works — Put more formally**

```
Expected points predict a player's next six gameweeks better than his actual points do (a correlation of {corrExpected} against {corrActual}), and the gap between the two predicts nothing at all: {carry} of it carries over, give or take {margin}.
```

**how this works — Clean sheets**

```
A match's clean-sheet chance is e^−xGC: the chance of conceding nothing if goals arrive at the rate the chances say. Add those up and you have the clean sheets a defence earned. It is done match by match, never from the average, because one thrashing drags a team's average down without making its other matches any less likely to finish nil — which is how a side can rank last for chances conceded and still have been owed a clean sheet or two. Defensive luck hangs around a touch longer than scoring luck — the gap carries a little into the next six games ({teamPersistence}) — but expected clean sheets still predict the next stretch better than actual ones ({teamExpected} against {teamActual}).
```

## Footer

**blurb**

```
Fantasy Premier League numbers, arranged so you can read them. The working is always shown — you make the call.
```

**disclaimer**

```
Not affiliated with, endorsed by, or connected to the Premier League, the Football Association Premier League Limited, or the official Fantasy Premier League game. For information only — not betting, gambling, or financial advice.
```

