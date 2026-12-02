import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * docs/copy.md is generated from content/copy.ts. It once went stale for
 * weeks because the generator broke and nothing noticed; this runs the
 * generator's own check, so a broken script or an unregenerated document
 * fails here.
 */
describe("docs/copy.md", () => {
  it("is up to date with content/copy.ts", () => {
    const script = join(__dirname, "..", "scripts", "copy-doc.mjs");
    const run = () =>
      execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", script, "--check"], {
        encoding: "utf-8",
        stdio: "pipe",
      });
    expect(run).not.toThrow();
  });
});
