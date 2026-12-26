import { NextRequest, NextResponse } from "next/server";
import { runAppAi } from "@/lib/app-ai";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      summary?: unknown;
    };

    const summary = typeof body?.summary === "string" ? body.summary.trim().slice(0, 1500) : "";
    if (!summary) {
      return NextResponse.json({ ok: false, message: "Missing colony telemetry." }, { status: 400 });
    }

    const result = await runAppAi({
      operation: "summarize",
      input: summary,
      instructions:
        "You are Chief Engineer of an underwater dome city. Give a concise 2-sentence tactical recommendation focusing on the biggest bottleneck or next best build/tech/expansion move. Plain text only.",
      maxOutputTokens: 140,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, message: result.message },
        { status: result.status },
      );
    }

    return NextResponse.json({ ok: true, advice: result.output.trim() });
  } catch {
    return NextResponse.json(
      { ok: false, code: "unavailable", message: "Advisor is temporarily unavailable." },
      { status: 503 },
    );
  }
}
