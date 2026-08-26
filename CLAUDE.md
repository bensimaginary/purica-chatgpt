# Purica AI Chat — Data Pre-Processing

Building a customer-facing AI chat for Purica (purica.com, Canadian nutraceutical company).
This directory holds the data pipeline that turns Shopify exports + site data into
knowledge files for the AI's vector store (OpenAI Assistants file_search).

## Project status

- **Phase 1 (done):** pre-process product/company data into knowledge files.
- **Phase 2 (built + tested locally, needs deploy):** `chat-app/` — Next.js chat panel for
  Vercel, Responses API + file_search, new system prompt in `chat-app/prompts/system.md`.
  Vector store created: `vs_6a8d22b18af88191ad8491d5b4f4ac20` (in `.env.local`).
  Tested end-to-end 2026-08-24: recommendations, multi-turn, ingredient lookup, sales
  guardrail, bestsellers — all correct. Benchmark (3 questions): gpt-5.6/low ttft ~5-6s
  total ~8s; gpt-5-mini slower AND sloppier (bare URLs) → stick with gpt-5.6.
  Note: file_search requires reasoning effort ≥ low ('minimal'/'none' rejected).
  Remaining: Ben deploys to Vercel (set 4 env vars from `.env.local`); website embed later.
  Optional latency lever: OPENAI_SERVICE_TIER=priority (costs more).
  Old setup used GPT-4.1 (screenshot showed gpt-4.1-nano) with a vector store; `reference/old_prompt.md`
  is the previous system prompt — good spirit, but references dead products and an old vector
  store ID (`vs_69476c23c9c48191b760430054e0cc4c`). Do not reuse verbatim.

## Phase 2 architecture (decided 2026-08-24)

- Stack constraint: OpenAI + Vercel only, no new subscriptions.
- UI: chat modal opened from a header button on purica.com; chat app hosted on Vercel
  (input field + suggested common queries — open to rebuild).
- **Use the Responses API + file_search + vector store.** NOT the Assistants API — it shuts
  down 2026-08-26. Agent Builder/ChatKit considered and rejected: single-agent FAQ bot doesn't
  need workflow orchestration, and ChatKit's widget gives less UI control than the existing modal.
- Model: gpt-5.6 (Ben's pick, cost not a concern), minimal reasoning effort, streaming;
  gpt-5-mini as comparison candidate. Both env-swappable in chat-app.
- UI: right-sidebar assistant panel (like Shopify dev docs assistant), served in an iframe;
  NO floating bubble icon. Website embed handled in a later phase.
- Upload `knowledge/*.md` to a fresh vector store; multi-turn via previous_response_id
  or Conversations API.

## Key decisions (from Ben)

- **Source of truth for inclusion:** whatever is publicly visible at
  https://purica.com/collections/all — not manual curation. Non-public products excluded.
- **No sales/promo data ever.** Specials expire; the AI must never quote stale discounts.
  Concretely excluded: sale prices (use compare-at regular prices), free-gift promo products
  (Frother Gift, Pet Recovery Gift, Sleep Support Gift), short-dated clearance listings
  (Curcumin* / `curcumin-1`, Zensations Chilled Vibe* — trailing `*` in titles = clearance),
  "BONUS" SKUs, sale text, promo collections.
- **Limited scope:** basic customer questions only — "what helps with sleep", ingredients,
  prices/sizes, bestsellers, company story, shipping/returns. Not medical advice.
- Merch (Triskele items) + gift cards kept as one-liners only.
- Bestseller ranking included (customers ask), but no revenue figures published.

## Pipeline

`build_knowledge.py` — rerunnable. Reads:

- `inputs/Products.csv` — Matrixify export (rich metafields: FAQ Q&As with full ingredient
  dose tables, benefits, ratings). 82 products total; only public ones processed.
- `inputs/Pages.csv` — Matrixify pages export. Mostly empty bodies (theme-section pages);
  only shipping-returns, payment-taxes, disclaimer had usable text.
- `inputs/storefront_products.json` — `https://purica.com/collections/all/products.json?limit=250`
  (public product list + live variant/compare-at prices).
- `inputs/storefront_collections.json` — collection→handles map fetched from
  `https://purica.com/collections/<handle>/products.json` (benefit collections drive the
  goal→product guide).
- `inputs/Total sales by product - *.csv` — Shopify sales report, bestseller ranking only.

Outputs `knowledge/`:

- `purica_products.md` — one section per product: URL, category, sizes + regular CAD prices,
  rating, description, ingredients/doses, cautions, benefits.
- `purica_guide.md` — wellness-goal→product index, product families, top-15 bestsellers.
- `purica_company.md` — story (founded 1999 by Jason Watkin, owner/chief formulator; family all work there; HQ Duncan BC),
  contact (shop@purica.com, 1-877-746-9397), shipping, returns, payment/taxes, disclaimer.

**To refresh after catalog changes:** re-download the two storefront JSON files —
`curl -s "https://purica.com/collections/all/products.json?limit=250" -o inputs/storefront_products.json`
and re-fetch each collection in `inputs/storefront_collections.json` from
`https://purica.com/collections/<handle>/products.json` — then rerun
`python3 build_knowledge.py` and re-upload `knowledge/*.md` to the vector store.
(A fresh Matrixify export into `inputs/` is also needed if descriptions/FAQs changed.)

## Gotchas learned the hard way

- Export prices reflected an active 40%-off anniversary sale; regular price =
  `max(price, compare_at_price)` from the live products.json.
- Two products can share a display name after stripping `*` — script disambiguates by size.
- Old prompt lists 7 products no longer in catalog (Vegan Proteins, Skin Care, Vegan
  Glucosamine, "Extra Strength" names) — lineup changed.
- `reference/25 Anniversary Sale.html` is an archived page copy; only used for company story/timeline.
  Timeline year→milestone pairing on that page is unreliable (implied Recovery launched 2012;
  actually much earlier) — only 1999 founding and 2024 25th-anniversary dates asserted.
- Open question for Ben: Chilled Vibe exclusion means that Zensations flavor is never
  recommendable — confirm it's actually leaving the lineup.

## Old chat log analysis (2026-08-24)

`log_analysis.md` — 805 customer questions from OpenAI dashboard logs (Dec 2025–Aug 2026),
scraped from a saved dashboard HTML page (API keys CANNOT list logs; dashboard/session only).
Coverage vs new KB is strong. Open items needing Ben:
1. Renamed/discontinued product mapping (Rebalance→Menopause Relief? TrimActiv, Wellgreens,
   Skin Care, Red-Orange Complex, Pet Recovery Extra Strength) → add "former products" section.
2. Amazon: `custom.amazon_url` metafield exists in export — include or not?
3. General "how/when to take" guidance section.
Prompt already hardened (injection dumps, unverified identity claims, order-issue redirects,
respond in customer's language) — real injection attempts seen in the old logs.
The "Jason Watkin" chats in the logs are very likely genuinely the owner (he pre-announced
THE PULSE rebrand to the bot in June, before it went live). His volunteered facts (Recovery
family as #1 joint picks, Horse Journal vet trial claim, family ownership, George Romvari VP)
are listed in log_analysis.md — pending Ben's approval + compliance check before adding to KB.
Identity-claims prompt rule stays regardless: the bot can't authenticate anyone.
