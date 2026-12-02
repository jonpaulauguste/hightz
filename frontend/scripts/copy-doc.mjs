// Writes docs/copy.md from content/copy.ts.
//
// The TypeScript file is the single source of truth; this is a readable view
// of it for editing and review. Generating rather than maintaining the two
// separately means the document can never quietly fall behind the site.
//
//   npm run copy:doc            # write docs/copy.md
//   npm run copy:doc -- --check # exit 1 if docs/copy.md is out of date
//
// The check runs in the unit tests (tests/copy-doc.test.ts), so a change to
// the copy that is not regenerated here, or a change that breaks this
// script, fails CI instead of leaving the document quietly stale.
//
// Node's type stripping runs the .ts file directly, so there is no build step
// and no extra dependency.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { PAGES, HOME, SCOUT_BANDS, LUCK, COLOPHON, TEAMS_EARLY_STANDFIRST } = await import(
  join(here, "..", "content", "copy.ts")
);

const out = [];

out.push("# Site copy");
out.push("");
out.push(
  "Every piece of writing on the site, in one place. Edit the wording here and",
  "hand it back, or edit `frontend/content/copy.ts` directly — this document is",
  "generated from that file by `npm run copy:doc`, so the two cannot disagree.",
);
out.push("");
out.push("**What the fields mean**");
out.push("");
out.push("| Field | Where it appears |");
out.push("|---|---|");
out.push("| `title` | Browser tab and search results |");
out.push("| `description` | Search results and link previews. One sentence. |");
out.push("| `kicker` | The small label above the headline |");
out.push("| `headline` | The big type. `⏎` marks a deliberate line break. |");
out.push("| `standfirst` | The paragraph under the headline |");
out.push("| `note` | The caveat with the lime rule down its left |");
out.push("| `footnote` | Small print at the foot of the page |");
out.push("");
out.push(
  "`{braces}` are filled in with a real value at render time — leave them where",
  "they are. Anything not listed here (buttons, column headings, filter labels)",
  "is part of the interface rather than the writing, and lives with its component.",
);
out.push("");

const field = (label, value) => {
  if (!value) return;
  out.push(`**${label}**`);
  out.push("");
  out.push("```");
  out.push(String(value).replace(/\n/g, "\n⏎ "));
  out.push("```");
  out.push("");
};

for (const [key, page] of Object.entries(PAGES)) {
  out.push(`## /${key === "home" ? "" : key}`);
  out.push("");
  field("title", page.title);
  field("description", page.description);
  field("kicker", page.kicker);
  field("headline", page.headline);
  field("standfirst", page.standfirst);
  if (page.note) {
    field("note — lead (shown bold)", page.note.lead);
    field("note — body", page.note.body);
  }
  field("footnote", page.footnote);

  if (key === "teams") {
    field("standfirst, pre-season variant", TEAMS_EARLY_STANDFIRST);
  }
}

out.push("## / (front page)");
out.push("");
field("deadline kicker", HOME.deadlineKicker);
field("line under the clock", HOME.deadlineLine);
field("line when fixtures are unannounced", HOME.deadlineNoFixtures);

out.push("## The Scout — the three shelves");
out.push("");
for (const [key, band] of Object.entries(SCOUT_BANDS)) {
  field(`${key} — title`, band.title);
  field(`${key} — blurb`, band.blurb);
}

out.push("## Luck — below the header");
out.push("");
for (const key of ["over", "under", "teams"]) {
  field(`${key} — title`, LUCK[key].title);
  field(`${key} — blurb`, LUCK[key].blurb);
}
field("teams — standout line", LUCK.teams.standout);
field("recent view unavailable", LUCK.recentUnavailable);
field("empty state", LUCK.empty);
field("chart — title", LUCK.chart.title);
field("chart — caption", LUCK.chart.caption);
field("how this works — title", LUCK.methodTitle);
for (const section of LUCK.method) field(`how this works — ${section.heading}`, section.body);

out.push("## Footer");
out.push("");
field("blurb", COLOPHON.blurb);
field("disclaimer", COLOPHON.disclaimer);

const target = join(here, "..", "..", "docs", "copy.md");
const document = `${out.join("\n").replace(/\n{3,}/g, "\n\n")}\n`;

if (process.argv.includes("--check")) {
  const current = existsSync(target) ? readFileSync(target, "utf-8") : "";
  if (current !== document) {
    console.error("docs/copy.md is out of date. Regenerate it: cd frontend && npm run copy:doc");
    process.exit(1);
  }
  console.log("docs/copy.md is up to date");
} else {
  writeFileSync(target, document, "utf-8");
  console.log(`wrote ${target}`);
}
