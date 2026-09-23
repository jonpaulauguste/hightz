/**
 * The ignored build step decides whether a push becomes a deploy, so a bug in
 * it fails silently in one of two ways: a stale site, or the storage bill it
 * exists to prevent. Each case runs the real script against a throwaway repo.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(__dirname, "..", "scripts", "ignore-build.sh");
const BUILD = 1;
const SKIP = 0;

let repo: string;

function git(args: string[], env: Record<string, string> = {}): string {
  return execFileSync("git", args, {
    cwd: repo,
    env: { ...process.env, ...env },
    encoding: "utf-8",
  }).trim();
}

/** Commit changes to `files` at a given UTC hour; returns the new SHA. */
function commit(files: string[], hourUtc = 12): string {
  for (const file of files) {
    const path = join(repo, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${Math.random()}\n`);
  }
  const date = `2026-09-23T${String(hourUtc).padStart(2, "0")}:10:00Z`;
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "test"], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  return git(["rev-parse", "HEAD"]);
}

function decide(previous: string | undefined): number {
  const env = { ...process.env };
  delete env.VERCEL_GIT_PREVIOUS_SHA;
  if (previous !== undefined) env.VERCEL_GIT_PREVIOUS_SHA = previous;
  // Vercel runs the command from the root directory, which is frontend/.
  return spawnSync("bash", [SCRIPT], { cwd: join(repo, "frontend"), env }).status ?? -1;
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "ignore-build-"));
  git(["init", "-q"]);
  git(["config", "user.email", "test@example.com"]);
  git(["config", "user.name", "test"]);
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("ignore-build.sh", () => {
  it("skips a daytime snapshot commit", () => {
    const deployed = commit(["frontend/app/page.tsx"]);
    commit(["data/snapshots/2026-09.csv", "data/exports/price_watch.json"], 15);
    expect(decide(deployed)).toBe(SKIP);
  });

  it("builds the evening snapshot, so the price watch is fresh before prices change", () => {
    const deployed = commit(["frontend/app/page.tsx"]);
    commit(["data/snapshots/2026-09.csv", "data/exports/price_watch.json"], 21);
    expect(decide(deployed)).toBe(BUILD);
  });

  it("builds the daily export", () => {
    const deployed = commit(["frontend/app/page.tsx"]);
    commit(["data/exports/players.json", "data/snapshots/2026-09.csv"], 4);
    expect(decide(deployed)).toBe(BUILD);
  });

  it("builds a code change even when snapshots follow it", () => {
    const deployed = commit(["frontend/app/page.tsx"]);
    commit(["frontend/lib/data.ts"]);
    commit(["data/snapshots/2026-09.csv"], 15);
    expect(decide(deployed)).toBe(BUILD);
  });

  it("builds a change outside frontend/, such as the pipeline", () => {
    const deployed = commit(["frontend/app/page.tsx"]);
    commit(["scripts/export_data.py"]);
    expect(decide(deployed)).toBe(BUILD);
  });

  it("builds when there is no previous deployment", () => {
    commit(["frontend/app/page.tsx"]);
    expect(decide(undefined)).toBe(BUILD);
    expect(decide("")).toBe(BUILD);
  });

  it("builds when the previous deployment is outside the shallow clone", () => {
    commit(["frontend/app/page.tsx"]);
    expect(decide("0123456789abcdef0123456789abcdef01234567")).toBe(BUILD);
  });
});
