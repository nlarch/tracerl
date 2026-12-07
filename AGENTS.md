# AGENTS.md — Video2Relate Operating Constitution

*(Symlink this file to `CLAUDE.md` so both Claude Code and Antigravity load it automatically.)*

You are an autonomous coding agent working in parallel on a 4-day hackathon repository (`video2relate`). Read `SPEC.md` and `RELATE_GROUND_TRUTH.md` before writing code.

## 1. Non-Negotiable Technical Guardrails
1. **Relate Ground Truth Only:** Never guess or invent Relate v1.5.0 CLI flags, SDK methods, or Cypher 25 syntax. Only use syntax explicitly verified in `RELATE_GROUND_TRUTH.md`.
2. **Banned Cypher:** NEVER use `CYPHER 5` headers. NEVER use `COMBINE (... USING WRRF)`. Hybrid search MUST use two `CALL () { MATCH ... SEARCH ... }` subqueries with WRRF (`k=60`).
3. **No Live Network in Tests:** `make check` MUST run 100% offline with zero API keys and exit `0`. Any test calling Gemini or external APIs MUST be tagged `@live` and excluded from default test runs.
4. **No Media or Annotations in Git:** NEVER commit `.mp4`, extracted frames, `.env`, `DISPATCH_DUO.md`, or `STRATEGY_STORYTELLING.md`. NEVER read or ingest MM-OR ground-truth scene graph JSONs.
5. **No Fake Metrics:** Never hardcode latency, file size, token, or accuracy numbers in code, UI, or README. Always compute or load them from `manifest.json`, live timers, or `bench/results/`.
6. **Monotonicity Invariant:** Any causal propagation query MUST enforce non-decreasing timestamps (`t1 <= t2`) and respect entity `reset_ms`.

## 2. Two-Person / Two-Agent Folder Ownership (Zero Merge Conflicts)
Each person runs their agent in a dedicated git branch/worktree. **Do NOT edit files outside your assigned writable scope.** If you discover a missing type or bug in a read-only package (`packages/core`), stop and log a 5-line note in `SYNC_NOTES.md` instead of editing it silently.

| Owner / Tool | Branch | Writable Scope | Strictly Read-Only |
|---|---|---|---|
| **Track 0 (Foundation — J0)** | `main` | Repo root, `packages/core`, `fixtures/toy-or`, `registry/`, `RELATE_GROUND_TRUTH.md` | — |
| **TOI — Claude Code (100€)** | `feat/backend-core` | `packages/compiler/`, `queries/`, `packages/core/src/db/`, `packages/core/src/verify/`, `bench/`, `cache/`, `cartridges/` | `packages/web/`, `docs/mcp.md`, `.mcp.json` |
| **TON POTE — Antigravity (100€)** | `feat/web-mcp` | `packages/web/`, `.mcp.json`, `docs/mcp.md`, `vercel.json` | `packages/compiler/`, `queries/`, `packages/core/`, `bench/` |

## 3. Autonomous Closed-Loop Workflow
1. Pick ONLY the ticket(s) assigned to your owner in `TASKS.md`.
2. Implement cleanly with strict TypeScript (`no any`, Zod validation at all I/O boundaries).
3. Run your ticket's exact **Verification Command** AND `make check`.
4. **Do NOT stop, ask for permission, or hand back control until every verification command exits `0`.** If a test fails, read the error, fix root cause, and re-run (max 5 loops per error before logging blocker in `SYNC_NOTES.md`).
5. Make small, atomic git commits prefixed with ticket ID: `git commit -m "[T1.2] Implement ffmpeg CAM A/B conditioning"`.

## 4. API & Budget Discipline
* All VLM calls in `packages/compiler` MUST write raw JSON responses to `cache/<id>/vlm/` BEFORE parsing and skip already-cached windows.
* Never run full 47–62 min videos until the 4-min clip (`extrait_chirurgie_038_contamination_4min.mp4`) passes `video2relate verify`.