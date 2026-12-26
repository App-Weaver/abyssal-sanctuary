import { getSql } from "@/lib/db";

let schemaPromise: Promise<void> | null = null;

export function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Strip ASCII control characters and collapse whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 1 || cleaned.length > 24) return null;
  return cleaned;
}

export async function ensureSchema(): Promise<boolean> {
  const sql = getSql();
  if (!sql) return false;

  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS abyssal_profiles (
          user_id TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          tutorial_completed BOOLEAN NOT NULL DEFAULT FALSE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        ALTER TABLE abyssal_profiles
        ADD COLUMN IF NOT EXISTS tutorial_completed BOOLEAN NOT NULL DEFAULT FALSE
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS abyssal_saves (
          user_id TEXT PRIMARY KEY,
          save_json JSONB NOT NULL,
          population INTEGER NOT NULL DEFAULT 10,
          peak_population INTEGER NOT NULL DEFAULT 10,
          sector_tier INTEGER NOT NULL DEFAULT 1,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS abyssal_leaderboard (
          id BIGSERIAL PRIMARY KEY,
          player_key TEXT NOT NULL,
          user_id TEXT,
          mode TEXT NOT NULL,
          date_key TEXT NOT NULL DEFAULT '',
          display_name TEXT NOT NULL,
          population INTEGER NOT NULL,
          sector_tier INTEGER NOT NULL DEFAULT 1,
          happiness INTEGER NOT NULL DEFAULT 75,
          tech_count INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (player_key, mode, date_key)
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_abyssal_leaderboard_rank
        ON abyssal_leaderboard (mode, date_key, population DESC, updated_at ASC)
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_abyssal_leaderboard_user
        ON abyssal_leaderboard (user_id)
      `;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }

  await schemaPromise;
  return true;
}
