/**
 * Lists of records, sent to the browser column-wise.
 *
 * A page that hands 672 players to a client component serialises every field
 * name 672 times. Those names were three quarters of the bytes: the player
 * file is ~960KB as objects and ~250KB as a key list plus value rows. The
 * browser parses less and the page HTML shrinks by the same amount.
 *
 * `pack` runs on the server; `unpack` runs once in the client component,
 * inside a useMemo, and gives back exactly the objects that went in.
 * Undefined survives the trip: React's serialiser encodes it, unlike JSON.
 */

declare const brand: unique symbol;

export interface Packed<T> {
  keys: string[];
  rows: unknown[][];
  /** Type-only: carries T through the props boundary. */
  readonly [brand]?: T;
}

/** Pack every field, or only `keys` when the page needs a few. */
export function pack<T extends object>(records: T[]): Packed<T>;
export function pack<T extends object, K extends keyof T>(records: T[], keys: readonly K[]): Packed<Pick<T, K>>;
export function pack<T extends object>(records: T[], keys?: readonly (keyof T)[]): Packed<unknown> {
  const fields =
    keys ?? ([...new Set(records.flatMap((record) => Object.keys(record)))] as (keyof T)[]);
  return {
    keys: fields.map(String),
    rows: records.map((record) => fields.map((field) => record[field])),
  };
}

export function unpack<T>(packed: Packed<T>): T[] {
  const { keys, rows } = packed;
  return rows.map((row) => {
    const record: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) {
      if (row[i] !== undefined) record[keys[i]] = row[i];
    }
    return record as T;
  });
}
