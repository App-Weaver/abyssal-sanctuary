import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import type { GameProgressReport } from "@/lib/hub-bridge";
import { ensureSchema } from "@/lib/schema";

export async function GET(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { synced: false, reason: "unauthorized", reports: [] as GameProgressReport[] },
      { status: 401 },
    );
  }

  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? 14);
  const days = Number.isFinite(rawDays) ? Math.min(60, Math.max(1, Math.floor(rawDays))) : 14;

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      synced: true,
      days,
      reports: [] as GameProgressReport[],
    });
  }

  try {
    await ensureSchema();
    const userIds = getSessionUserIds(session);
    const rows = await sql`
      SELECT date_key, population, sector_tier, updated_at
      FROM abyssal_leaderboard
      WHERE user_id = ANY(${userIds})
        AND mode = 'daily'
        AND date_key <> ''
      ORDER BY date_key DESC
      LIMIT ${days}
    `;

    const reports: GameProgressReport[] = rows.map((r) => ({
      date: String(r.date_key),
      status: "solved",
      summaryNote: `Abyssal Daily: ${Number(r.population)} pop (Sector ${Number(r.sector_tier)})`,
      metrics: {
        score: Number(r.population),
      },
      updatedAt: new Date(String(r.updated_at)).toISOString(),
    }));

    return NextResponse.json({
      synced: true,
      days,
      reports,
    });
  } catch {
    return NextResponse.json({
      synced: false,
      days,
      reports: [] as GameProgressReport[],
    });
  }
}
