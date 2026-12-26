import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { ensureSchema, sanitizeDisplayName } from "@/lib/schema";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ signedIn: false, user: null });
  }

  const sql = getSql();
  let customName: string | null = null;
  if (sql) {
    try {
      await ensureSchema();
      const userIds = getSessionUserIds(session);
      const rows = await sql`
        SELECT display_name
        FROM abyssal_profiles
        WHERE user_id = ANY(${userIds})
        ORDER BY updated_at DESC
        LIMIT 1
      `;
      if (rows[0]?.display_name && typeof rows[0].display_name === "string") {
        customName = rows[0].display_name;
      }
    } catch {
      // Fallback to session name
    }
  }

  const displayName =
    sanitizeDisplayName(customName) ??
    sanitizeDisplayName(session.user.name) ??
    "Deep Architect";

  return NextResponse.json({
    signedIn: true,
    user: {
      id: session.user.id,
      email: session.user.email,
      displayName,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  try {
    const body = (await req.json()) as { displayName?: unknown };
    const clean = sanitizeDisplayName(body?.displayName);
    if (!clean) {
      return NextResponse.json(
        { error: "Display name must be 1–24 characters." },
        { status: 400 },
      );
    }

    await ensureSchema();
    const userId = session.user.id;
    const userIds = getSessionUserIds(session);

    await sql`
      INSERT INTO abyssal_profiles (user_id, display_name, updated_at)
      VALUES (${userId}, ${clean}, NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        updated_at = NOW()
    `;

    // Reflect updated display name immediately across all leaderboard rows for this user
    await sql`
      UPDATE abyssal_leaderboard
      SET display_name = ${clean}, updated_at = NOW()
      WHERE user_id = ANY(${userIds})
    `;

    return NextResponse.json({ ok: true, displayName: clean });
  } catch {
    return NextResponse.json({ error: "Failed to update display name" }, { status: 500 });
  }
}
