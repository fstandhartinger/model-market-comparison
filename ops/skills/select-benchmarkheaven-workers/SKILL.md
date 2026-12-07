---
name: select-benchmarkheaven-workers
description: Choose currently qualified free or cheap workers for Benchmark Heaven collection and independent source review. Use for this repository's daily refresh and gauntlet tasks.
---

# Select Benchmark Heaven workers

Pick the cheapest qualified model for a collection or review task in the Benchmark Heaven repo.
Floor and price ceiling (rule): `/home/flori/AGENTS.d/benchmarkheaven-harold.md` § Data and registry. Review round: `/home/flori/.agents/skills/run-benchmarkheaven-gauntlet/SKILL.md`.

Run from your job worktree `/home/flori/wt/<job>`, never in `/opt/model-market-comparison` (the Coolify deploy checkout):

```bash
node ops/rebuild-2026-09/bin/pick-worker-models.mjs --json
bash ops/rebuild-2026-09/bin/worker.sh --help
bash ops/rebuild-2026-09/bin/worker.sh --list
```

## Who qualifies
- The picker fetches the current OpenRouter catalog and joins `data/dataset.json`.
- Floor: Epoch ECI 152.78 (`MIN_WORKER_ECI` in `ops/rebuild-2026-09/bin/worker-policy.mjs`), verified for the exact vendor and model family. It replaced the AA Intelligence Index on 1 Dec 2026; the dataset no longer carries the AA field.
- Only models on Florian's allowlist `FLORIAN_ALLOWED_SCHEDULED_WORKERS` in `worker-policy.mjs`. Free routes need the same allowlist and floor, plus live router health.
- Price: at most USD 4 per 1M tokens in each direction. Set `BH_WORKER_MAX_PRICE_PER_1M=4` for unattended work. The runner rechecks input and output prices against the live catalog even when a model ID is pinned.
- Explicit OpenRouter IDs are preferred; an exact family or organization fallback is labelled. Dated model IDs are never guessed.
- A missing price is not a free model. A missing score and a passed known-answer smoke test never qualify unattended work.
- A model that cannot complete the actual source task is not viable just because it passed the floor.

## Choosing and calling
- Choose the cheapest qualified model within the task's price ceiling.
- Record the actual execution identities and the `.meta.json` receipts, not just the requested IDs.
- The critic comes from a different vendor family than every producer of the artifact:

```bash
bash ops/rebuild-2026-09/bin/worker.sh --file frozen-packet.json --out draft.json 'Collect the candidate artifact using the supplied primary evidence.'
bash ops/rebuild-2026-09/bin/worker.sh --critic --producer 'ACTUAL/PRODUCER-ID' --file frozen-review.json --out review.json 'Review the supplied artifact against its primary evidence and JSON acceptance contract.'
```

- Replace the producer placeholder with the IDs from the receipts.
- `--file` embeds the contents. The completion transport cannot browse or read a path written in the prompt. Supply source contents, locators, timestamps or hashes and explicit coverage IDs.
- Malformed output, incomplete coverage and missing source evidence are failed reviews (`ops/rebuild-2026-09/GAUNTLET.md`).
- If no qualified critic from a distinct family fits the ceiling: keep the prior snapshot and record a failed review. Do not lower the floor or raise the price cap on your own.
- Candidates that cannot be verified: keep the prior dated data or quarantine them.

## Daily run
- The daily job uses the tracked `ops/daily/` orchestrator. How it is scheduled and gated: `/home/flori/AGENTS.d/benchmarkheaven-harold.md` § Site.
- The USD 4 ceiling leaves room for a qualified fallback when the two cheapest families time out. Cheapest first.
- `unavailable-models.jsonl` (in the run's `BH_STATE` folder) records failures and excludes those exact model IDs for the rest of that run. The next run starts with a new live catalog.
- Set `BH_WORKER_REASONING_EFFORT=low`. Daily data work keeps reasoning enabled; the transport's optional reasoning-disable switch (`BH_WORKER_DISABLE_OPTIONAL_REASONING`) is not the daily setting.
- Every receipt records the effective choice and the returned charges.
- Astra is an explicit escalation path for repeated failures, not a daily worker. A Codex escalation must unset API-key and base-URL overrides and verify ChatGPT subscription authentication (`worker.sh` already unsets `OPENAI_API_KEY` and `OPENAI_BASE_URL`).
