import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { isValidDailyDateKey } from "@/lib/game/date";
import type { GameMode, LeaderboardEntry } from "@/lib/game/types";
import { ensureSchema, sanitizeDisplayName } from "@/lib/schema";

function sanitizeGuestId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(trimmed)) return null;
  return trimmed;
}

export async function GET(req: NextRequest) {
  const modeParam = req.nextUrl.searchParams.get("mode");
  const mode: GameMode = modeParam === "daily" ? "daily" : "sanctuary";
  const rawDateKey = req.nextUrl.searchParams.get("dateKey") ?? "";
  const dateKey = mode === "daily" ? rawDateKey.trim() : "";

  if (mode === "daily" && !isValidDailyDateKey(dateKey)) {
    return NextResponse.json({ error: "Invalid local date key" }, { status: 400 });
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ entries: [] as LeaderboardEntry[], configured: false });
  }

  try {
    await ensureSchema();
    const rows = await sql`
      SELECT
        id,
        player_key,
        user_id,
        display_name,
        population,
        sector_tier,
        happiness,
        tech_count,
        mode,
        date_key,
        updated_at
      FROM abyssal_leaderboard
      WHERE mode = ${mode} AND date_key = ${dateKey}
      ORDER BY population DESC, updated_at ASC
      LIMIT 30
    `;

    const entries: LeaderboardEntry[] = rows.map((r) => ({
      id: String(r.id),
      playerKey: String(r.player_key),
      displayName: String(r.display_name),
      population: Number(r.population),
      sectorTier: Number(r.sector_tier),
      happiness: Number(r.happiness),
      techCount: Number(r.tech_count),
      mode: r.mode === "daily" ? "daily" : "sanctuary",
      dateKey: r.date_key ? String(r.date_key) : null,
      isSignedIn: Boolean(r.user_id),
      updatedAt: String(r.updated_at),
    }));

    return NextResponse.json({ entries, configured: true });
  } catch {
    return NextResponse.json({ error: "Failed to load leaderboard" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ error: "Leaderboard database not configured" }, { status: 503 });
  }

  try {
    const body = (await req.json()) as {
      mode?: unknown;
      dateKey?: unknown;
      displayName?: unknown;
      guestId?: unknown;
      population?: unknown;
      sectorTier?: unknown;
      happiness?: unknown;
      techCount?: unknown;
    };

    const mode: GameMode = body.mode === "daily" ? "daily" : "sanctuary";
    const dateKey = mode === "daily" && typeof body.dateKey === "string" ? body.dateKey.trim() : "";
    if (mode === "daily" && !isValidDailyDateKey(dateKey)) {
      return NextResponse.json({ error: "Invalid daily date key" }, { status: 400 });
    }

    const population = Math.floor(Number(body.population));
    if (!Number.isFinite(population) || population < 0 || population > 100000) {
      return NextResponse.json({ error: "Invalid population score" }, { status: 400 });
    }
    const sectorTier = Math.min(3, Math.max(1, Math.floor(Number(body.sectorTier) || 1)));
    const happiness = Math.min(100, Math.max(0, Math.floor(Number(body.happiness) || 75)));
    const techCount = Math.min(20, Math.max(0, Math.floor(Number(body.techCount) || 0)));

    await ensureSchema();
    const session = await getServerSession();

    let playerKey: string;
    let userId: string | null = null;
    let displayName: string | null = sanitizeDisplayName(body.displayName);

    if (session) {
      userId = session.user.id;
      playerKey = `user:${userId}`;
      const userIds = getSessionUserIds(session);

      if (displayName) {
        // Save custom display name if submitted
        await sql`
          INSERT INTO abyssal_profiles (user_id, display_name, updated_at)
          VALUES (${userId}, ${displayName}, NOW())
          ON CONFLICT (user_id) DO UPDATE SET
            display_name = EXCLUDED.display_name,
            updated_at = NOW()
        `;
        await sql`
          UPDATE abyssal_leaderboard
          SET display_name = ${displayName}
          WHERE user_id = ANY(${userIds})
        `;
      } else {
        const profileRows = await sql`
          SELECT display_name
          FROM abyssal_profiles
          WHERE user_id = ANY(${userIds})
          ORDER BY updated_at DESC
          LIMIT 1
        `;
        displayName =
          sanitizeDisplayName(profileRows[0]?.display_name) ??
          sanitizeDisplayName(session.user.name) ??
          "Deep Architect";
      }
    } else {
      const guestId = sanitizeGuestId(body.guestId);
      if (!guestId) {
        return NextResponse.json({ error: "Invalid guest identifier" }, { status: 400 });
      }
      if (!displayName) {
        return NextResponse.json(
          { error: "Enter a display name (1–24 characters) to join the leaderboard." },
          { status: 400 },
        );
      }
      playerKey = `guest:${guestId}`;
    }

    await sql`
      INSERT INTO abyssal_leaderboard (
        player_key, user_id, mode, date_key, display_name,
        population, sector_tier, happiness, tech_count, updated_at
      )
      VALUES (
        ${playerKey}, ${userId}, ${mode}, ${dateKey}, ${displayName},
        ${population}, ${sectorTier}, ${happiness}, ${techCount}, NOW()
      )
      ON CONFLICT (player_key, mode, date_key) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        population = GREATEST(abyssal_leaderboard.population, EXCLUDED.population),
        sector_tier = GREATEST(abyssal_leaderboard.sector_tier, EXCLUDED.sector_tier),
        happiness = EXCLUDED.happiness,
        tech_count = GREATEST(abyssal_leaderboard.tech_count, EXCLUDED.tech_count),
        updated_at = NOW()
    `;

    return NextResponse.json({ ok: true, playerKey, displayName, population });
  } catch {
    return NextResponse.json({ error: "Failed to submit score" }, { status: 500 });
  }
}
