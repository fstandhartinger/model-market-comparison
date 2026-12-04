# CR-922: Coding Agent v2.1 join for the Composite

Owner: bh-coding-agent-v21-join-2026-12-02 (reply owner bh-self-heal-reply-2026-11-06). Follow-up promised on
Florian's card #20802 ("Weiter so"). Base: CR-906 / PR #752 (`composite-v4-fixed-reference`). Not for the queue
until the owner reviews it, an independent critic passes it and, because the public top five changes, Florian
approves a new ranking card (25 Oct top-five rule).

## Problem (dataset 2026-12-01T01:10:55.828Z, #752 head 0fb1038b)

- The Composite's only own-measured slot, `aa_coding_agent`, reads Coding Agent **v1.4** (`benchmarks.aa_coding_agent_index`).
- 31 of 66 v2.1 registry observations have `subject.model_id: null`. Unjoined: Claude Fable 5.2 (5 efforts), GPT-6.2 Astra
  (5), GPT-6.2 Sol (5), Gemini 4 Neon/Hydrogen (Xhigh), Muse Ember (Max), GLM-5.3-Flash (Max, 13 harness rows), and
  "Claude Opus 5.5 Max + GPT-6 Luna High". The catalog has only `claude-fable-5.2::default` and `gpt-6.2-astra::default`,
  so the per-effort labels have no target rows.
- Opus 5.5 and Gemini 4 Carbon v2.1 rows already join (`claude-opus-5.5::max`, `gemini-4-carbon::high`), but v2.1 never
  reaches the Composite, so they have 0 own-measured inputs under #752.

## Change

1. Build: create/attach effort-variant catalog rows from v2.1 the same way the v1.4 loop does (`normalizeFamily`,
   `detectVariant`, alias table, sibling display names), so every complete v2.1 row joins an exact product+effort row.
   Mixed-model harness entries (e.g. "Opus 5.5 Max + GPT-6 Luna High") stay unjoined.
2. Composite: the coding slot reads v2.1 only (median across harnesses), never mixing versions. v1.4 stays as a dated
   historical observation. Recalibrate the fixed reference for that slot from the v2.1 distribution and bump the scorer version.
3. Tests: existing ranking contracts stay unchanged. New tests cover the v2.1 join and the no-mixing rule.
4. Evidence: before/after top 20 and top 5, coverage counts and a calibration check, stored under `ops/cr-922/`.
