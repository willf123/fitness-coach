import { NextResponse } from "next/server";
import { askCoach, type HistoryTurn } from "@/lib/coach";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

export const maxDuration = 60;

const MAX_MESSAGE = 2000;
/** Last 10 turns (user + coach), matching the old n8n memory window. */
const MAX_HISTORY = 20;
const MAX_HISTORY_CHARS = 8000;

export async function POST(req: Request) {
  const limit = checkRateLimit(clientIp(req));
  if (!limit.ok) {
    return NextResponse.json(
      {
        success: false,
        error:
          limit.scope === "global"
            ? "The coach is busy right now. Please try again later."
            : "You're sending messages quickly. Try again in a minute.",
      },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const { message, sessionId, history } = (json ?? {}) as Record<string, unknown>;
  const text = typeof message === "string" ? message.trim() : "";
  const sid = typeof sessionId === "string" ? sessionId.trim() : "";

  if (!text || text.length > MAX_MESSAGE || !sid || sid.length > 100) {
    return NextResponse.json(
      { success: false, error: `Message must be 1–${MAX_MESSAGE} characters.` },
      { status: 400 },
    );
  }

  const { status, body } = await askCoach(text, cleanHistory(history));
  return NextResponse.json(body, { status });
}

/** Keep only well-formed recent turns; anything else is dropped, not rejected. */
function cleanHistory(raw: unknown): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: HistoryTurn[] = [];
  for (const t of raw.slice(-MAX_HISTORY)) {
    if (typeof t !== "object" || t === null) continue;
    const { role, content } = t as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") continue;
    const c = content.trim().slice(0, MAX_HISTORY_CHARS);
    if (c) turns.push({ role: role as HistoryTurn["role"], content: c });
  }
  return turns;
}
