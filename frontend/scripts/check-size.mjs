/**
 * Page-size budget for the built site.
 *
 * Every prerendered page's HTML carries the data its client components need,
 * so a component that starts taking the whole player file shows up here as a
 * jump of several hundred KB. PR #2 cut the heaviest pages to about a third;
 * this keeps them there. Run after `npm run build`.
 *
 *   SIZE_BUDGET_KB=600 node scripts/check-size.mjs   # override the budget
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(process.cwd(), ".next/server/app");
const BUDGET_KB = Number(process.env.SIZE_BUDGET_KB ?? 500);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

let pages;
try {
  pages = walk(ROOT);
} catch {
  console.error(`No build found at ${ROOT}. Run \`npm run build\` first.`);
  process.exit(1);
}

const sized = pages
  .map((path) => ({ page: "/" + relative(ROOT, path).replace(/\.html$/, ""), kb: statSync(path).size / 1024 }))
  .sort((a, b) => b.kb - a.kb);

const over = sized.filter((p) => p.kb > BUDGET_KB);

console.log(`Largest pages (budget ${BUDGET_KB}KB):`);
for (const { page, kb } of sized.slice(0, 10)) {
  console.log(`  ${kb.toFixed(0).padStart(6)}KB  ${page}${kb > BUDGET_KB ? "  <- over budget" : ""}`);
}

if (over.length > 0) {
  console.error(`\n${over.length} page(s) over the ${BUDGET_KB}KB budget.`);
  process.exit(1);
}
console.log(`\nAll ${sized.length} pages within budget.`);
