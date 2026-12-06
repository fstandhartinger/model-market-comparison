---
name: maintain-benchmarkheaven-registry
description: Maintain Benchmark Heaven's versioned benchmark registry and ingest new benchmark scores with full provenance. Use when adding or updating a benchmark entry, ingesting leaderboard or vendor scores, pinning benchmark versions, or validating that no number reaches the dataset without a source, date and basis.
---

# Maintain the Benchmark Heaven benchmark registry

How to add or update a benchmark entry and ingest scores so that every number has a source, a date and a basis.
Rules (provenance, no ranking across versions, self-reported rows, review before publication): `/home/flori/AGENTS.d/benchmarkheaven-harold.md` § Data and registry.

Work in your job worktree `/home/flori/wt/<job>`, never in `/opt/model-market-comparison` (the Coolify deploy checkout). Worktree, CR ID, PR: `/home/flori/.agents/skills/benchmarkheaven-site-merge-queue/SKILL.md`. All paths below are relative to the worktree.

## Where things live
The published dataset is `data/dataset.json`. Registry and sources are under `data/raw/benchmarks/`:

| File or folder | Role |
| --- | --- |
| `registry.json` | The benchmark registry: identity, version, scoring, source, recipe. |
| `collection-plan.json` | Per benchmark: raw URLs, parsers, selectors, scales, splits, version guards. |
| `score-approvals.json` | Acceptance entries for self-reported scores, bound to the canonical SHA-256 of the observation. |
| `scores.json`, `public-observations.json`, `vendor-candidates.json` | Retained observations by provenance class. |
| `exclusions.json`, `daily-checks.json` | Exclusion ledger and current checks. Never redate retained rows. |
| `daily-evidence/` | New source bytes and review artifacts per daily run. |
| `ingestion-lock.json`, `aa-observed-fields.json` | Retained Artificial Analysis snapshot and its extraction lock. No new AA data: `/home/flori/AGENTS.d/benchmarkheaven-harold.md` § Site (1 Dec 2026). |

## Entry schema (`registry.json`)
- Each `entries[]` item: `id`, `name`, `version`, `version_status`, `family`, `category`, `one_sentence_description` (English), `scoring`, `maintainer`, `source_type`, `primary_url`, `publication_urls[]`, `how_to_collect`, `update_cadence`, `saturated`, `superseded_by`, `status`, `first_seen`, `last_verified`, `evidence`; `aa_field_map` on entries that read the retained AA snapshot.
- Every entry stays fully populated.
- The join key is `family::version`. Where no release version exists, use a dated identity: `name::snapshot-YYYY-MM-DD`.

## Provenance: what an observation carries
- Exact source identity, optional catalog `model_id`, source effort or harness, numeric value, `basis`, protocol, an HTTPS `source_url`, the original retrieval and publication dates, an immutable file with hash, and a locator.
- `basis` is one of: `measured` (published by the evaluator), `self_reported` (vendor claim or independence not established), `derived` (scale conversion or reconstruction; also record `source_basis`, formula and inputs), `assumed` (explicitly flagged fallback).
- A missing value is `unknown`. `not_tested` and `not_published` need an explicit source statement about that model. An omitted leaderboard cell proves neither.
- A changed protocol, judge or harness needs a new registry identity. Terminal-Bench 4.0 is not 3.0. Coding Agent v1.4 stays frozen; v1.5 is a separate identity.
- Primary source first. Secondary quotes and values read off a graph are not measurements.
- A self-reported row: the registry's check requires its entry in `score-approvals.json`, bound to the SHA-256 of the whole observation, plus the hashed output of a critic from another vendor family.
- X as a source: only the `xplainervideo` account in the existing desktop Chrome, with the shared locks and cooldown, never `airesearch12`. Grok supplies leads only (`data/raw/benchmarks/README.md`). X rules: `/home/flori/AGENTS.d/outbound-x.md`.

## Add or update a benchmark
1. Add or verify the `registry.json` entry: all fields, English one-sentence description, pinned version, primary URL, collection recipe. Check that `family::version` is unique.
2. `node scripts/validate-benchmark-registry.mjs`
3. Capture the primary source: `python3 scripts/capture-benchmark-sources.py URL_LIST.json CAPTURE_DIR`. It records robots and crawl delay, bounds time and size, hashes the bytes and never executes downloaded JavaScript. Stop on a restriction or challenge.
4. Public boards: copy `collection-plan.json` to a candidate plan, replace the source receipts with the successful capture receipts, compare task set, split, harness, judge and metric with the registry evidence, then run `python3 scripts/collect-public-benchmarks.py --plan CANDIDATE_PLAN.json CANDIDATE_RESULTS.json`.
5. Freeze the candidates with real primary content and hashes. Run one critic round: `/home/flori/.agents/skills/run-benchmarkheaven-gauntlet/SKILL.md`. Drop unverifiable values and log them.
6. Inspect the joins before binding approvals: `node scripts/ingest-benchmark-scores.mjs --draft`, then `npm run data:benchmarks`.
7. Rebuild and verify: `node scripts/build-dataset.mjs`, `npm test`, `npx tsc --noEmit -p .`. On Sandy run these through `~/bin/heavy-run` or on LeChonk, not in the session (`/home/flori/AGENTS.md` § 3 rule 9). Keep the original dates of retained sources.

## Do not
- Do not edit `score-approvals.json` to "fix" a value. A changed value, identity, source or protocol voids the entry: run the review again.
- Do not overwrite the retained v1.4 file or its date, and do not redate retained observations.
- Do not write outside the worktree, and never reference `/opt/benchmarkheaven*` (the daily pipeline folders: `/home/flori/AGENTS.d/benchmarkheaven-harold.md` § Site).
