# Purica Assistant (chat-app)

Customer-facing chat for purica.com. Next.js on Vercel, OpenAI Responses API +
`file_search` over the knowledge files in `../knowledge/`. Designed to be embedded
in a right-side panel/iframe opened from the site header.

## Setup

```bash
npm install
cp .env.example .env.local        # add your OPENAI_API_KEY
npm run setup:vector-store        # uploads ../knowledge/*.md, prints OPENAI_VECTOR_STORE_ID
# put the printed ID in .env.local, then:
npm run dev
```

Deploy: push to Vercel, set the same env vars in the Vercel project.

## Knowledge refresh

After regenerating `../knowledge/*.md` (see `../CLAUDE.md`), rerun
`npm run setup:vector-store` with `OPENAI_VECTOR_STORE_ID` set — it replaces the
store's files in place, so the ID (and deployed config) doesn't change.

## Model comparison

Model and reasoning effort are env vars (`OPENAI_MODEL`, `OPENAI_REASONING_EFFORT`)
— switch between e.g. `gpt-5.6` and `gpt-5-mini` without code changes.

## Files

- `app/page.tsx` — chat panel UI (streaming, suggested queries)
- `app/api/chat/route.ts` — Responses API call, SSE streaming, multi-turn via `previous_response_id`
- `prompts/system.md` — system prompt (the rewrite of `../reference/old_prompt.md`)
- `scripts/setup-vector-store.mjs` — create/refresh the vector store
