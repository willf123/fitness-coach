import "server-only";

export type CoachResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

type CallResult<T> = { status: number; body: CoachResult<T> };

export type HistoryTurn = { role: "user" | "assistant"; content: string };

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-4o-mini";
const TIMEOUT_MS = 25_000; // two tries + delay stay under the route's 60s maxDuration
const RETRY_DELAY_MS = 2_000;

/** Same system prompt the n8n "Fitness Coach" agent used (see n8n/workflow.json). */
const SYSTEM_PROMPT =
  "You are Fitness Coach, a friendly, knowledgeable personal trainer. Give practical, safe advice on workouts, hypertrophy training, programming, recovery, and nutrition. Ask about the user's goals, experience, and any limitations when it matters. Keep answers concise and actionable. Format replies with light markdown: short paragraphs, bullet lists, **bold** for key points, and a small table when laying out a program or meal plan. For medical concerns or injuries, recommend seeing a qualified professional.";

/**
 * Single entry point for asking the coach. Calls OpenRouter directly from the
 * server, so the API key never reaches the browser. Replaces the n8n webhook.
 *
 * Conversation memory: the browser already keeps the visible chat history, so
 * it sends the recent turns with each message (the n8n workflow kept the last
 * 10 turns in its own memory instead).
 */
export async function askCoach(message: string, history: HistoryTurn[]): Promise<CallResult<{ reply: string }>> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("[coach] OPENROUTER_API_KEY is not set");
    return fail(500, "The coach isn't configured yet.");
  }

  const body = JSON.stringify({
    model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      ...history,
      { role: "user", content: message },
    ],
  });

  // One automatic retry, like the n8n agent node (retryOnFail, 2 tries).
  let result = await attempt(apiKey, body);
  if (!result.ok && result.retryable) {
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    result = await attempt(apiKey, body);
  }
  if (result.ok) return { status: 200, body: { success: true, data: { reply: result.reply } } };
  return fail(result.status, result.error);
}

type Attempt =
  | { ok: true; reply: string }
  | { ok: false; status: number; error: string; retryable: boolean };

async function attempt(apiKey: string, body: string): Promise<Attempt> {
  let res: Response;
  try {
    res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "x-title": "Fitness Coach",
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    console.error("[coach] request failed", err);
    return timedOut
      ? { ok: false, status: 504, error: "The coach is taking too long to respond. Please try again.", retryable: false }
      : { ok: false, status: 502, error: "Couldn't reach the coach. Please try again.", retryable: true };
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("[coach] OpenRouter error", res.status, detail.slice(0, 500));
    // 402: OpenRouter credit balance ran out. 401/403: bad key. Neither fixes itself on retry.
    const retryable = res.status === 429 || res.status >= 500;
    return { ok: false, status: 500, error: "The coach is unavailable right now. Please try again.", retryable };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    console.error("[coach] non-JSON response", res.status);
    return { ok: false, status: 502, error: "The coach sent an unexpected response.", retryable: true };
  }

  const reply = extractReply(json);
  if (!reply) {
    console.error("[coach] empty or unexpected response shape");
    return { ok: false, status: 500, error: "The coach is unavailable right now. Please try again.", retryable: true };
  }
  return { ok: true, reply };
}

function extractReply(v: unknown): string | null {
  if (typeof v !== "object" || v === null) return null;
  const choices = (v as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const content = (choices[0] as { message?: { content?: unknown } })?.message?.content;
  return typeof content === "string" && content.trim() ? content.trim() : null;
}

function fail(status: number, error: string): CallResult<never> {
  return { status, body: { success: false, error } };
}
