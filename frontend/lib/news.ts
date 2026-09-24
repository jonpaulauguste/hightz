/**
 * Turning FPL's per-player status text into a readable feed.
 *
 * The API does publish this — an injury or transfer note per player, with the
 * timestamp it was added — but only as a field hanging off each player, so on
 * the official site you find it by clicking through one player at a time.
 * Sorted by `news_added` it becomes the thing managers actually want: what
 * changed since I last looked.
 *
 * Categories are inferred from the text, because FPL gives a status code but
 * no type. The code separates injured from suspended from unavailable; it does
 * not distinguish "signed for another club" from "out with a knee problem",
 * which are very different pieces of information to a manager.
 */

import type { Player } from "./types";

export type NewsKind = "injury" | "transfer" | "suspension" | "return" | "doubt" | "other";

export interface NewsItem {
  player: Player;
  kind: NewsKind;
  text: string;
  addedAt: string;
  /** FPL's own availability estimate, 0-100, where it gives one. */
  chance: number | null;
}

const LABELS: Record<NewsKind, string> = {
  injury: "Injury",
  transfer: "Transfer",
  suspension: "Suspension",
  return: "Available",
  doubt: "Doubt",
  other: "Update",
};

/** Colour per category. Only red for the things that cost you points. */
const TONES: Record<NewsKind, string> = {
  injury: "text-flare",
  suspension: "text-flare",
  transfer: "text-dim",
  doubt: "text-caution",
  return: "text-rise",
  other: "text-dim",
};

export const newsLabel = (kind: NewsKind) => LABELS[kind];
export const newsTone = (kind: NewsKind) => TONES[kind];

/**
 * Classify a news item.
 *
 * Status code first where it is unambiguous, then the text. Transfers are
 * detected from wording rather than status because a player who has left the
 * league and one who is injured both carry status "u".
 */
export function classify(player: Player): NewsKind {
  const text = (player.news ?? "").toLowerCase();

  if (/joined|loan|transferred|signed for/.test(text)) return "transfer";
  if (player.status === "s" || /suspend|ban/.test(text)) return "suspension";
  if (player.status === "i" || /injur|knock|strain|problem|surgery/.test(text)) return "injury";
  if (player.status === "d") return "doubt";
  if (player.status === "a") return "return";
  return "other";
}

/**
 * Build the feed, newest first.
 *
 * Players with an empty news field are skipped: the vast majority of the
 * league is simply fit, and listing them would bury the 110 that matter.
 */
export function buildFeed(players: Player[]): NewsItem[] {
  return players
    .filter((player) => (player.news ?? "").trim().length > 0)
    .map((player) => ({
      player,
      kind: classify(player),
      text: (player.news ?? "").trim(),
      addedAt: player.news_added ?? "",
      chance: player.chance_of_playing_next_round,
    }))
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

/** Group a feed into calendar days, preserving order. */
export function groupByDay(items: NewsItem[]): Array<[string, NewsItem[]]> {
  const days = new Map<string, NewsItem[]>();

  for (const item of items) {
    const day = item.addedAt.slice(0, 10) || "unknown";
    days.set(day, [...(days.get(day) ?? []), item]);
  }

  return [...days];
}
