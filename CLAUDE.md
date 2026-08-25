# Purica AI Chat — Data Pre-Processing

Building a customer-facing AI chat for Purica (purica.com, Canadian nutraceutical company).
This directory holds the data pipeline that turns Shopify exports + site data into
knowledge files for the AI's vector store (OpenAI Assistants file_search).

## Project status

- **Phase 1 (done):** pre-process product/company data into knowledge files.
- **Phase 2 (next):** rewrite system prompt, choose model/settings, optimize for speed vs accuracy.
  Old setup used GPT-4.1 (screenshot showed gpt-4.1-nano) with a vector store; `reference/old_prompt.md`
  is the previous system prompt — good spirit, but references dead products and an old vector
  store ID (`vs_69476c23c9c48191b760430054e0cc4c`). Do not reuse verbatim.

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
- `purica_company.md` — story (founded 1999 by Watkin brothers Jason & Trevor; HQ Cowichan BC),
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
