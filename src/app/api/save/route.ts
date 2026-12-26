import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { sanitizeSaveState } from "@/lib/game/engine";
import { ensureSchema, sanitizeDisplayName } from "@/lib/schema";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ save: null, configured: false });
  }

  try {
    await ensureSchema();
    const userIds = getSessionUserIds(session);
    const rows = await sql`
      SELECT save_json, population, peak_population, sector_tier, updated_at
      FROM abyssal_saves
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
      LIMIT 1
    `;

    const row = rows[0];
    if (!row) {
      return NextResponse.json({ save: null, configured: true });
    }

    return NextResponse.json({
      save: row.save_json,
      updatedAt: row.updated_at,
      configured: true,
    });
  } catch {
    return NextResponse.json({ error: "Failed to load save" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ saved: false, configured: false }, { status: 503 });
  }

  try {
    const body = (await req.json()) as { save?: unknown };
    const sanitized = sanitizeSaveState(body?.save);
    if (!sanitized) {
      return NextResponse.json({ error: "Invalid save payload" }, { status: 400 });
    }

    // Only persist sanctuary mode as the user's single persistent city save
    if (sanitized.mode !== "sanctuary") {
      return NextResponse.json({ saved: false, reason: "daily_mode_not_cloud_save" });
    }

    await ensureSchema();
    const userId = session.user.id;
    const userIds = getSessionUserIds(session);
    const pop = Math.max(0, Math.floor(sanitized.population));
    const peakPop = Math.max(pop, Math.floor(sanitized.peakPopulation));

    await sql`
      INSERT INTO abyssal_saves (user_id, save_json, population, peak_population, sector_tier, updated_at)
      VALUES (${userId}, ${JSON.stringify(sanitized)}::jsonb, ${pop}, ${peakPop}, ${sanitized.sectorTier}, NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        save_json = EXCLUDED.save_json,
        population = EXCLUDED.population,
        peak_population = GREATEST(abyssal_saves.peak_population, EXCLUDED.peak_population),
        sector_tier = EXCLUDED.sector_tier,
        updated_at = NOW()
    `;

    // Resolve user's display name and sync their peak population to the global leaderboard
    const profileRows = await sql`
      SELECT display_name
      FROM abyssal_profiles
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
      LIMIT 1
    `;
    const displayName =
      sanitizeDisplayName(profileRows[0]?.display_name) ??
      sanitizeDisplayName(session.user.name) ??
      "Deep Architect";

    const playerKey = `user:${userId}`;
    await sql`
      INSERT INTO abyssal_leaderboard (
        player_key, user_id, mode, date_key, display_name,
        population, sector_tier, happiness, tech_count, updated_at
      )
      VALUES (
        ${playerKey}, ${userId}, 'sanctuary', '', ${displayName},
        ${peakPop}, ${sanitized.sectorTier}, ${Math.round(sanitized.happiness)},
        ${sanitized.unlockedTechs.length}, NOW()
      )
      ON CONFLICT (player_key, mode, date_key) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        population = GREATEST(abyssal_leaderboard.population, EXCLUDED.population),
        sector_tier = GREATEST(abyssal_leaderboard.sector_tier, EXCLUDED.sector_tier),
        happiness = EXCLUDED.happiness,
        tech_count = GREATEST(abyssal_leaderboard.tech_count, EXCLUDED.tech_count),
        updated_at = NOW()
    `;

    return NextResponse.json({ saved: true, peakPopulation: peakPop });
  } catch {
    return NextResponse.json({ error: "Failed to save state" }, { status: 500 });
  }
}
