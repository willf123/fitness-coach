# Coach

A minimal, gamified chat app with an AI fitness coach, first built on an n8n workflow. Users chat with an AI personal trainer and earn XP for check-ins. XP drives levels, daily streaks, a daily goal and badges.

**Stack:** Next.js (App Router) · React · TypeScript · Tailwind CSS · shadcn/ui
**Backend:** a Vercel serverless function (`/api/chat`) that calls OpenRouter directly

```
browser → POST /api/chat → OpenRouter (gpt-4o-mini) → { success, data: { reply } }
```

The browser never calls OpenRouter directly. The API key stays server-side. The browser sends the last 10 turns of the chat with each message, so the coach remembers the conversation.

The first version ran the coach as an n8n workflow (AI Agent, OpenRouter model, window memory) behind a webhook. That workflow export and its contract are kept in [`n8n/`](n8n/) for reference; the function uses the same system prompt and model.

## Run locally

```bash
cp .env.example .env.local   # add your OpenRouter API key
npm install
npm run dev                  # http://localhost:3000
```

| Variable | Value |
|---|---|
| `OPENROUTER_API_KEY` | Your OpenRouter API key |
| `OPENROUTER_MODEL` | Optional. Defaults to `openai/gpt-4o-mini` |

## Gamification rules

All progress is stored in the browser (`localStorage`, key `coach.progress.v1`). There are no accounts. Rules live in [`src/lib/gamification.ts`](src/lib/gamification.ts).

- **XP:** +10 per check-in. A message must have 3+ words, and XP pauses for 20s between messages. +15 for the first check-in of the day. +25 on reaching a 3-day streak, +50 every 7 days.
- **Levels:** next level costs `50 + 25 × (level − 1)` XP. Rookie → Regular → Committed → Athlete → Elite → Legend (then Legend II, III…). Shown as plates loading onto a barbell.
- **Streak:** consecutive calendar days with at least one check-in.
- **Daily goal:** 3 check-ins.
- **Badges:** First Rep, Warm-up, On a Roll, Week Strong, Fuel Up, Program Builder, Early Bird, Night Owl.

XP is only awarded after the coach replies successfully.

## Project layout

```
src/app/api/chat/route.ts   validates input and history, rate limits, asks the coach
src/lib/coach.ts            the single OpenRouter caller (system prompt, retry, timeout, errors)
src/lib/gamification.ts     pure rules engine
src/hooks/                  use-chat (history, session), use-progress (XP state)
src/components/chat/        message list, markdown, composer, empty state
src/components/progress/    barbell, goal ring, badges, panel, mobile sheet
n8n/                        original n8n workflow export + contract (no longer called)
```
