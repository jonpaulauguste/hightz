export interface PriceRange {
  min: number;
  max: number;
}

/** The cheapest and dearest of these players, or null if there are none. */
export function priceRange(players: ReadonlyArray<{ price: number }>): PriceRange | null {
  if (players.length === 0) return null;
  const prices = players.map((p) => p.price);
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

/** The reader's price limit, held inside the range on offer. Infinity is no limit. */
export function priceCap(limit: number, range: PriceRange | null): number {
  return range ? Math.min(Math.max(limit, range.min), range.max) : limit;
}
