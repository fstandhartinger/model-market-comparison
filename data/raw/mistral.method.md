# Mistral AI (La Plateforme) pricing — how to (re)fetch & update

**Output file:** `data/raw/mistral.json`
**Last collected:** refreshed daily by `scripts/fetch-mistral-catalog.mjs` (first automated run
2026-09-14; manual refreshes before: 2026-09-08, 2026-08-26, 2026-07-22, 2026-07-12)

## Update 2026-11-27

The public pricing page returned to per-table controls. The collector checks the radio selections for
USD and Standard pricing and requires the regional switch to be off. The chat tables still state
`Prices /M Tokens`. The label is absent from the free moderation and self-hosted time-series tables.
Those tables are skipped only when their two-column headers and every row match the published format.

The linked model pages now publish API IDs and USD prices in embedded server-rendered data. The
collector reads that data as JSON and matches the requested docs path. When rechecking a cached price,
it selects the existing API ID if the page lists it, including verified `-latest` aliases. The pricing
table and model page both omit cached prices for Codestral, Mistral Small 4 and the three Ministral 3
sizes. The refresh removes those five old prices and records them in `diff.cache_read_dropped`.

## Update 2026-10-07 — the pricing page moved to the docs site as plain tables

From 2026-10-06 every run failed closed with `Mistral pricing: no model cards (page layout
changed?)`. `https://mistral.ai/pricing/api` now answers **301** to
`https://docs.mistral.ai/inference/pricing`; the collector fetches that URL directly.

- The page is a set of server-rendered tables (`Model | Input | Cached input | Output`), one per
  family section (Flagship, Specialized, Third-party hosted, Code). Each section states its unit
  above the table: `Prices /M Tokens`, or `Prices as marked` for the specialized section (OCR per
  1000 pages, transcription per minute, TTS per M characters, free moderation), which is skipped.
  A table without either heading fails the refresh closed, as does any other header row.
- The served default is the **Standard** pricing mode (`aria-pressed="true"`), i.e. not batch or
  priority and not the regional-inference surcharge; the refresh fails closed if that changes.
- Since 14 Oct 2026 each section also carries a **USD/EUR** currency toggle, so the served HTML
  presses two controls (`["USD","Standard"]`). The currency press is checked separately: USD is
  required when the toggle is present; EUR, or any other pressed control, fails closed.
- A chat/text model is a row whose input **and** output are bare USD amounts (embeddings have no
  output). Cached input is back in the served HTML and is read from the table.
- **Sale prices:** a struck-through list price beside a sale price (Mistral Large 4 on 7 Oct:
  list $1.36/$4.18, sale $0.68/$2.09) publishes the sale price — what the API charges, and what the
  model's own docs page lists — and the row's `notes` name the list price. The note is regenerated
  every run, so it disappears with the sale.
- Identity rules are unchanged, plus `source_name` (the name the page last used): the page lists
  the curated "GLM 5.3" as "Z.ai GLM 5.3". A row neither name matches has its id read from its docs
  page, and then also matches a snapshot row by API id.
- On the first new-layout capture GLM 5.2 and Voxtral Small are no longer listed (`diff.removed`);
  Mistral Large 4 is new (`mapping: "derived"`, id `mistral-large-4`).

## Update 2026-09-20 — the page stopped publishing API ids (iteration 134)

Between 2026-09-16 and 2026-09-20 Mistral rebuilt `/pricing/api`. Three things changed, and the
first one had silently frozen this source for four days (`WARN fetch-mistral-catalog: keeping the
previous snapshot`, last good capture 2026-09-16):

1. **The copy-to-clipboard API id is gone.** No card carries `data-text` any more, so every card
   parsed without an id and the collector ended in `Mistral pricing: no priced chat models`. The id
   moved to the Mistral **docs model page** each card links, as the page's single copyable badge
   (`title="Click to copy: mistral-medium-3-5"`). Note that the id is *not* the docs URL slug —
   `…/models/model-cards/mistral-medium-3-5-26-04` publishes `mistral-medium-3-5` — so the slug is
   never used as an id.
2. **Cached input became a client-side toggle.** `Cached input (/M tokens)` is no longer in the
   served HTML; the card only declares `data-discounts=["regional","cache"]`.
3. **Cards gained a first-party taxonomy** (`data-category-slug`), which the collector now needs:
   the fine-tuned **Classifier API model (3B/8B)** cards carry real `Input`/`Output (/M tokens)`
   prices, so "priced per million tokens" alone no longer means chat. Before the rebuild they were
   excluded only because they had no `data-text`.

The collector therefore now works like this:

- Identity is the card's **normalized model name** against the curated snapshot ("Ministral 3 (3B)"
  = "Ministral 3 3B"), which keeps every curated `api_model_id` — including aliases such as
  `mistral-large-latest`, which must never become a `model_id`/family identity.
- A card the snapshot does not name has its id read from the docs model page it links, recorded in
  `docs_sources` with `reason: "api_id"` and `mapping: "derived"`. A new card with no docs link, or
  one whose docs page was not resolved, **fails the refresh closed** rather than entering the
  snapshot unidentified.
- A row that already published a cached-input price has it re-read from its docs page
  (`reason: "cache_read"`), so the rebuild costs no coverage. Rows that never had one are not
  resolved — that would mean eight more third-party pages per daily run, and eight more ways for it
  to fail closed. **Open:** cached-input coverage for those rows.
- A resolved docs page must state the **same list prices** as the pricing card, or nothing is
  published from either.
- A card is a chat/text model only if its categories include `text-to-text` **and** it has both an
  `Input (/M tokens)` (Voxtral: `Text Input (per min / per M tok)`) and an `Output (/M tokens)` USD
  price. OCR (`text-to-text` but priced per 1000 pages), embeddings (`Input` only), classifiers
  (`classifier-apis`), transcription/TTS (`voice`) and the unpriced Labs endpoints drop out.
- Hero tiles carry no categories of their own; they still have to agree on price with the catalog
  entry they repeat.
- `diff.cache_read_dropped` names any row that lost its cached price anyway, so the loss is never
  silent.

Live run 2026-09-20: 10 models, all 9 curated rows reproduced with identical ids, names, orgs and
prices; **GLM 5.3** added (`zai-glm-5-3`, $1.4/$4.4, cached $0.14, both read from
`docs.mistral.ai/models/zai-glm-5-3`); GLM 5.2 kept its $0.14 cached price; nothing removed.

## Update 2026-09-14 — executable collector (R9.1)
`scripts/fetch-mistral-catalog.mjs` + `lib/mistral-catalog.mjs` (tests in
`test/mistral-catalog.test.mjs`) now do the refresh as the non-fatal daily step
`fetch-mistral-catalog` in `ops/daily/daily.mjs`. One GET of <https://mistral.ai/pricing/api>
(`robots.txt`: `Allow: /`); no browser needed.

- Each model is a `<mistral-block-card-model>`; the API id was the copy button's `data-text`
  (removed by the 2026-09-20 rebuild above).
- A card is a chat/text model only if it has both an `Input (/M tokens)` (Voxtral: `Text Input
  (per min / per M tok)`) and an `Output (/M tokens)` USD price. OCR (per 1000 pages),
  embeddings, classifiers, TTS/transcription and unpriced Labs endpoints (Leanstral) drop out by
  that rule — the scope below is enforced by structure, not by a name list.
- `Cached input (/M tokens)` → `cache_read_per_1m_usd` (today only GLM 5.2: $0.14).
- Hero tiles repeat catalog cards; duplicates must carry identical prices or the run fails.
- Curated rows are matched by `api_model_id` (not `model_id`, which build-dataset would use as the family identity — aliases such as `mistral-large-latest` would become fake families), else by normalized name ("Ministral 3 (3B)" =
  "Ministral 3 3B"); new cards get `mapping: "derived"`. Fewer than half of the previous models
  still listed → fail closed, previous snapshot untouched.

First run 2026-09-14: all 9 rows reproduced with identical names, orgs and prices; no additions
or removals.

## Update 2026-07-22
First standalone method file (previously the method lived only in the JSON's
`method` field). Refreshed from <https://mistral.ai/pricing/api> — the page is
still server-rendered and plain `curl` works (no anti-bot):

```bash
curl -sL -A "Mozilla/5.0 ... Chrome/126.0 Safari/537.36" \
  "https://mistral.ai/pricing/api" -o /tmp/mistral_api.html
```

Then strip `<script>`/`<style>`/tags and split on tag boundaries; each model
card renders as: model name, license badge (`Open`/`Premier`/`Labs`),
description, capability tags, `Input (/M tokens)` `$X`, `Output (/M tokens)`
`$Y`, and the API model id (e.g. `mistral-medium-latest`).

**Result: no changes.** All 15 tracked chat/text models present with identical
prices vs 2026-07-12. No new priced text models. The only new catalog entry is
**Leanstral** (`labs-leanstral-2603`), a Lean 4 code agent that is **free for a
limited period** — excluded per scope (temporary free Labs endpoint, no price).

## Scope (what goes into mistral.json)
Include all priced chat/text-token models (15 as of 2026-07-22), including
Voxtral Small's text-token axis (audio input $0.004/min noted in `notes`).
Exclude: embeddings (Mistral Embed, Codestral Embed), classifiers
(Mistral Moderation, Classifier API 3B/8B), OCR-only (OCR 4 — priced **per
1000 pages**, $4 OCR / $5 Document AI, not per token), transcription-only
(Voxtral Mini Transcribe 2 / Realtime), TTS (Voxtral TTS), fine-tuning fees,
and temporary free Labs endpoints (Leanstral).

## Currency / region
- The page has a USD/EUR toggle; the default server-rendered prices are
  **native USD** — no EUR conversion is applied to this source.
- Mistral hosts data in the EU (France) by default unless the explicit US API
  endpoint is selected → `region: "eu"` for all rows.

## Gotchas
- <https://mistral.ai/pricing> (without `/api`) is the **consumer plan** page
  (Pro $14.99 etc.), not API pricing — use `/pricing/api`.
- The page lists each flagship model twice (hero tiles + full catalog);
  dedupe by model name.
- Legacy models (Mistral NeMo, Mixtral 8x7B, Mixtral 8x22B) sit at the bottom
  of the catalog list — don't miss them.

## Current snapshot (2026-07-22, unchanged since 2026-07-12)
| Model | In $/1M | Out $/1M |
|---|---|---|
| Mistral Large 3 | 0.50 | 1.50 |
| Mistral Medium 3.5 | 1.50 | 7.50 |
| Magistral Medium | 2.00 | 5.00 |
| Mistral Small 4 | 0.15 | 0.60 |
| Codestral | 0.30 | 0.90 |
| Devstral 2 | 0.40 | 2.00 |
| Voxtral Small (text) | 0.10 | 0.40 |
| Devstral Small 2 | 0.10 | 0.30 |
| Magistral Small | 0.50 | 1.50 |
| Ministral 3 3B | 0.10 | 0.10 |
| Ministral 3 8B | 0.15 | 0.15 |
| Ministral 3 14B | 0.20 | 0.20 |
| Mistral Nemo | 0.15 | 0.15 |
| Mixtral 8x7B | 0.70 | 0.70 |
| Mixtral 8x22B | 2.00 | 6.00 |


**Update 2026-12-20.** The Mistral 5 Nano and Flash preview pages list two API IDs per offer.
The collector uses the published versioned IDs `mistral-5-0-nano` and `mistral-5-0-flash`
for new rows and checks that the linked page still lists each ID. The docs payload can
label the cached-input tier with the `inputCached` direction.
