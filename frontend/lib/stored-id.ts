/**
 * An FPL id as stored: digits only, or absent.
 *
 * Checked on the way out of localStorage rather than trusted. The server
 * validates these too — this stops a tampered value being sent at all.
 */
export function isStoredId(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && /^\d{1,12}$/.test(value));
}
