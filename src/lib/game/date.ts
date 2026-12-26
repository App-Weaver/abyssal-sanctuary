/**
 * Local-timezone date key (YYYY-MM-DD) for daily seabed challenges.
 * Never uses UTC / toISOString().slice(0, 10) so daily resets happen at 12:00 AM local time.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    50,
  );
  return Math.max(1000, next.getTime() - now.getTime());
}

/**
 * Validates that a client-provided YYYY-MM-DD dateKey is within ±1 day of UTC
 * to support all global timezones while preventing future-date spoofing.
 */
export function isValidDailyDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [y, m, d] = dateKey.split("-").map(Number);
  const parsed = Date.UTC(y, m - 1, d);
  if (!Number.isFinite(parsed)) return false;
  const check = new Date(parsed);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return false;
  }
  const nowUtcMidnight = Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate(),
  );
  const diffDays = Math.abs(parsed - nowUtcMidnight) / (24 * 60 * 60 * 1000);
  return diffDays <= 1.5;
}

/** Deterministic PRNG (Mulberry32) from a string seed */
export function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
