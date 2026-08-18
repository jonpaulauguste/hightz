// Copies the pipeline's JSON exports into the Next app so the build never
// depends on paths outside the project root (which Vercel does not expose
// when the root directory is set to frontend/).
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "..", "data", "exports");
const target = join(here, "..", "data");

if (!existsSync(source)) {
  console.error(`No exports at ${source}. Run: python scripts/export_data.py full`);
  process.exit(1);
}

mkdirSync(target, { recursive: true });
const files = readdirSync(source).filter((f) => f.endsWith(".json"));
for (const file of files) {
  copyFileSync(join(source, file), join(target, file));
}
console.log(`synced ${files.length} export(s) -> frontend/data/`);
