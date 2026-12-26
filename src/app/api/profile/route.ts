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
  let tutorialCompleted = false;
  if (sql) {
    try {
      await ensureSchema();
      const userIds = getSessionUserIds(session);
      const rows = await sql`
        SELECT display_name, tutorial_completed
        FROM abyssal_profiles
        WHERE user_id = ANY(${userIds})
        ORDER BY updated_at DESC
      `;
      if (rows[0]?.display_name && typeof rows[0].display_name === "string") {
        customName = rows[0].display_name;
      }
      tutorialCompleted = rows.some((r) => Boolean(r.tutorial_completed));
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
      tutorialCompleted,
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
    const body = (await req.json()) as {
      displayName?: unknown;
      tutorialCompleted?: unknown;
    };
    const hasDisplayName = body?.displayName !== undefined;
    const hasTutorialCompleted = typeof body?.tutorialCompleted === "boolean";

    if (!hasDisplayName && !hasTutorialCompleted) {
      return NextResponse.json(
        { error: "Provide displayName or tutorialCompleted." },
        { status: 400 },
      );
    }

    let cleanName: string | null = null;
    if (hasDisplayName) {
      cleanName = sanitizeDisplayName(body.displayName);
      if (!cleanName) {
        return NextResponse.json(
          { error: "Display name must be 1–24 characters." },
          { status: 400 },
        );
      }
    }

    await ensureSchema();
    const userId = session.user.id;
    const userIds = getSessionUserIds(session);

    if (cleanName && hasTutorialCompleted) {
      const completed = Boolean(body.tutorialCompleted);
      await sql`
        INSERT INTO abyssal_profiles (user_id, display_name, tutorial_completed, updated_at)
        VALUES (${userId}, ${cleanName}, ${completed}, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          display_name = EXCLUDED.display_name,
          tutorial_completed = EXCLUDED.tutorial_completed,
          updated_at = NOW()
      `;
    } else if (cleanName) {
      await sql`
        INSERT INTO abyssal_profiles (user_id, display_name, updated_at)
        VALUES (${userId}, ${cleanName}, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          display_name = EXCLUDED.display_name,
          updated_at = NOW()
      `;
    } else if (hasTutorialCompleted) {
      const completed = Boolean(body.tutorialCompleted);
      const fallbackName = sanitizeDisplayName(session.user.name) ?? "Deep Architect";
      await sql`
        INSERT INTO abyssal_profiles (user_id, display_name, tutorial_completed, updated_at)
        VALUES (${userId}, ${fallbackName}, ${completed}, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          tutorial_completed = EXCLUDED.tutorial_completed,
          updated_at = NOW()
      `;
    }

    if (cleanName) {
      // Reflect updated display name immediately across all leaderboard rows for this user
      await sql`
        UPDATE abyssal_leaderboard
        SET display_name = ${cleanName}, updated_at = NOW()
        WHERE user_id = ANY(${userIds})
      `;
    }

    return NextResponse.json({
      ok: true,
      ...(cleanName ? { displayName: cleanName } : {}),
      ...(hasTutorialCompleted ? { tutorialCompleted: Boolean(body.tutorialCompleted) } : {}),
    });
  } catch {
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }
}
