# TASKS.md — Video2Relate Execution Backlog (80/20 Duo Split)

> **Setup:**
> * **TOI (Claude Code 100 €):** Moteur Relate, Cypher 25, Compilateur Vidéo, Self-Healing, Cartouches `.rl`, Benchmark.
> * **TON POTE (Antigravity 100 €):** Web App WASM (Swimlane, Query Lab, Replay, What-If, Diff), Déploiement Vercel, MCP, Polish UI & Vidéo Démo.
>
> **Rule:** Track 0 MUST merge to `main` tonight (J0). Once `T0.1–T0.5` are merged, both agents run **100% in parallel all day** without waiting on each other (`fixtures/toy-or` unblocks Antigravity immediately).

---

## TRACK 0 — Foundation & Spikes (BLOQUANT — J0 Soir, 2h)

### [T0.1] [P0] Relate v1.5.0 & WASM Spikes -> `RELATE_GROUND_TRUTH.md`
* **Owner:** TOI (Claude Code)
* **Write:** `scripts/spikes_j0.ts`, `RELATE_GROUND_TRUTH.md`, `docs/decisions.md`
* **Tasks:** Empirically test U1–U7 (`CREATE VECTOR/FULLTEXT INDEX`, `CALL () { MATCH ... SEARCH ... }` WRRF, WASM `:memory:` index support, path predicate perf on 5k edges, `DATETIME` in WASM, COOP/COEP headers, multi-MCP `--read-only`).
* **Done when:** `npx tsx scripts/spikes_j0.ts` exits `0` and writes verified snippets into `RELATE_GROUND_TRUTH.md`.

### [T0.2] [P0] Human Check on 4-min Clip (HUMAIN — 30 min en parallèle de T0.1)
* **Owner:** TOI + TON POTE
* **Write:** `registry/mmor-or.yaml`
* **Tasks:** Watch `extrait_chirurgie_038_contamination_4min.mp4`; note exact timestamps (`MM:SS`) of visible actors, equipment, draping, and sterility breach(es); lock exact IDs & uniform cues in `registry/mmor-or.yaml`; verify Gemini API key on 1 single 60s window.
* **Done when:** `registry/mmor-or.yaml` is committed and a real visible breach is confirmed.

### [T0.3] [P0] Monorepo Scaffold + `make check`
* **Owner:** TOI (Claude Code)
* **Write:** `package.json`, `tsconfig.base.json`, `Makefile`, `.gitignore`, workspace skeletons (`packages/core`, `packages/compiler`, `packages/web`, `bench`)
* **Tasks:** Configure workspaces, strict TS, Vitest, Prettier, ESLint. Add `STRATEGY_STORYTELLING.md`, `DISPATCH_DUO.md`, `*.mp4`, `work/`, `.env` to `.gitignore`. Wire `make check`.
* **Done when:** `make check` exits `0`.

### [T0.4] [P0] `packages/core` Contracts, Sterility Rules & TS Oracle
* **Owner:** TOI (Claude Code)
* **Write:** `packages/core/src/{schema.ts,registry.ts,sterility.ts,oracle.ts,embeddings.ts}`
* **Tasks:** Zod schemas (`VlmWindowOutput`, `CanonicalGraph`, `SeedPayload` with `preset_embeddings`, `Manifest`, `HealingReport`); `sterility.ts`; pure-TS `oracle.ts` (Q0, Q1, Q3, Q4); local `Xenova/all-MiniLM-L6-v2` 384-dim embedder wrapper.
* **Done when:** `npm test --workspace=@v2r/core && make check` exits `0`.

### [T0.5] [P0] Synthetic Deterministic Fixture (`fixtures/toy-or`)
* **Owner:** TOI (Claude Code)
* **Write:** `fixtures/toy-or/{graph.json,expected.json,generate.ts}`
* **Tasks:** 16-event, 6-entity synthetic surgery with: 1 breach, 3-hop monotonic chain, 1 `REGLOVE` reset blocking a branch, 1 backward-in-time trap (`t2 < t1`), 1 unremediated critical contact (Q3), exact expected answers for Q0–Q5.
* **Done when:** `npm test --workspace=@v2r/core` validates `oracle.ts === expected.json` and exits `0`.

> **GATE J0:** Push `main`. Ton pote clone/pull `main` et crée `feat/web-mcp`. Tu crées `feat/backend-core`.

---

## PARTIE TOI — Claude Code 100 € (`feat/backend-core`)

### [T1.1] [P0] Dual Serializer (`graph.json` -> `scene.rl` + `scene.seed.json`) — J1 Matin
* **Write:** `packages/core/src/db/{ingestNode.ts,seedExport.ts,hydrateWasm.ts}`
* **Tasks:** Implement `writeCartridge` (`@relate/relate@1.5.0`), `exportSeed` (float16/base64 + `preset_embeddings`), and `hydrateWasm`.
* **Done when:** Unit test builds `fixtures/toy-or/scene.rl` + `scene.seed.json` and exits `0`.

### [T1.2] [P0] Cypher 25 Queries (Q0–Q5) + Node/WASM Parity + `verify` — J1 Matin
* **Write:** `queries/*.cypher`, `packages/core/src/db/runner.ts`, `packages/core/src/verify/verifyCartridge.ts`, `packages/core/test/parity.test.ts`
* **Tasks:** Implement Q0–Q5 strictly per `RELATE_GROUND_TRUTH.md`; verify `Node (.rl) === WASM (:memory:) === TS Oracle === fixtures/toy-or/expected.json`; implement 6 `verify` invariants.
* **Done when:** `parity.test.ts` passes and `make check` exits `0`. *(Push & ping ton pote pour qu'il pull les vraies requêtes + `toy-or/scene.seed.json`.)*

### [T1.3] [P0] Compiler Pipeline P0–P3 (`ffmpeg`, Gemini + Cache, Merge, CLI) — J1 Aprèm
* **Write:** `packages/compiler/src/{preprocess.ts,windowing.ts,vlm.ts,prompt.ts,cache.ts,merge.ts,cli.ts}`
* **Tasks:** `ffmpeg` (`1280x480` 1fps, center bar >=16px, CAM A/B labels, `HH:MM:SS` timecode, 60s/15s windows); `PerceptionProvider` (Gemini, temp 0, Zod, retries, raw JSON cache in `cache/<id>/vlm/` before parsing); overlap deduplication (`<= 3000ms`); CLI (`compile`, `build --from-cache`, `verify`, `query`, `diff`).
* **Done when:** Offline mocked tests + `build --from-cache` determinism test pass; `make check` exits `0`.

### [T1.4] [P0] Vertical Slice — Compile `038` (4-min Clip) [LIVE API] — J1 Soir
* **Write:** `cache/038-4min/vlm/*`, `cartridges/038-4min/*`
* **Tasks:** Run `video2relate compile` on `extrait_chirurgie_038_contamination_4min.mp4`; run `verify`; compare Q0+Q1 against human timeline; tune prompt/registry if needed.
* **Done when:** `video2relate verify cartridges/038-4min` exits `0` AND real breach matches human timeline. *(Push `cartridges/038-4min` pour ton pote.)*

### [T1.5] [P1] Self-Healing Audits + Loop (P5) — J2 Matin
* **Write:** `queries/anomalies/*.cypher`, `packages/compiler/src/healing.ts`
* **Tasks:** 5 anomaly queries (bounds, ubiquity, teleport, overpopulation, isolated breach) + max-2-pass healing loop with `:Correction` nodes and `healing_report.json`.
* **Done when:** Re-running `038-4min` reduces anomalies in `healing_report.json` and passes `verify`.

### [T1.6] [P0/P1] Full Surgery Compilations (`038` 47m, `007` 62m, `008` 61m) [LIVE API — BACKGROUND] — J2
* **Write:** `cache/{038,007,008}/vlm/*`, `cartridges/{038,007,008}/*`
* **Tasks:** Compile `038` (47m) first -> verify -> launch `007` (62m) and `008` (61m) in parallel (`--concurrency 6`). Run `verify` on all 3 and `diff`.
* **Done when:** All 3 cartridges pass `verify` and `build --from-cache` reproduces exact `graph.json` hashes.

### [T1.7] [P1] Quantitative Benchmark (`038` 47m) & Final `README.md` — J3 & J4
* **Write:** `bench/questions.yaml`, `bench/runners/*`, `bench/results/*`, `README.md`
* **Tasks:** Freeze 18 human-annotated questions in `bench/questions.yaml`; run A (Video-LLM, cost-check on 2 Qs first), B (Frame-RAG on our P2 captions), C1 (Relate templates); generate `summary.md`; write final English `README.md` (4 required sections + AI disclosure + MM-OR citation); run clean-room `/tmp` clone test.
* **Done when:** Clean-room `/tmp` `make demo` passes with 0 API keys and `git ls-files '*.mp4'` is empty.

---

## PARTIE TON POTE — Antigravity 100 € (`feat/web-mcp`)

### [T2.1] [P0] Vite + React + Relate WASM Boot Layer — J1 Matin
* **Write:** `packages/web/src/{db/wasmClient.ts,store/appStore.ts,App.tsx}`
* **Tasks:** Static fetch of `.seed.json`, hydrate `new RelateDb()` (`:memory:`), live hydration & query latency timers (ms), header metrics bar (compression ratio from `manifest.json`, node/edge counts, healing fixes). Start immediately with `fixtures/toy-or`.
* **Done when:** `npm run build --workspace=@v2r/web` exits `0` and boots cleanly in headless browser.

### [T2.2] [P0] Causal Swimlane View (Primary Visual) — J1 Matin/Aprèm
* **Write:** `packages/web/src/components/SwimlaneView.tsx`
* **Tasks:** Interactive SVG/Canvas timeline: rows grouped by `Actor` / `Equipment` / `Instrument`, X-axis = `MM:SS`, vertical contact edges color-coded by sterility state (sterile green, non-sterile blue, breach red, downstream amber, saved teal, reset badge). Click edge -> provenance card (window, camera, confidence, healing status).
* **Done when:** Renders `toy-or` breach chain clearly with interactive hover/click; `make check` exits `0`.

### [T2.3] [P0] Query Lab + Hybrid Presets + Live Cypher Viewer — J1 Aprèm
* **Write:** `packages/web/src/components/QueryLab.tsx`
* **Tasks:** One-click buttons for Q0, Q1, Q2 (using `preset_embeddings` from `seed.json` for instant 0-wait WRRF hybrid search), Q3. Collapsible live Cypher 25 viewer + measured WASM latency badge.
* **Done when:** All preset buttons execute real Cypher 25 in WASM and update Swimlane highlights; `make check` exits `0`.

### [T2.4] [P0/P1] Causal Chain Replay (Standalone + Local `.mp4` Drop) — J1 Soir / J2 Matin
* **Write:** `packages/web/src/components/ReplayPanel.tsx`
* **Tasks:** Default no-video mode (auto-step timeline cards with timestamp, `CAM A`/`CAM B` badge, description) + local `.mp4` drag-and-drop (`URL.createObjectURL`, duration/size check vs `manifest.json`, auto-seek `[t_ms - 2s, t_ms + 2s]` synced with Swimlane).
* **Done when:** Standalone replay works without video; seek logic unit-tested; `make check` exits `0`.

### [T2.5] [P1] Counterfactual What-If (Q4) & Multi-Surgery Diff (Q5) — J2 Aprèm
* **Write:** `packages/web/src/components/{WhatIfPanel.tsx,DiffView.tsx}`
* **Tasks:** Click any event in Swimlane to toggle `Cut contact` (`$cut`) or `Insert virtual reset` (`$virtual_resets`) -> runs Q4 live in WASM -> shows `Entities Saved` & `Protocol Breaches Prevented` + turns saved hops teal. Add cartridge selector (`038` / `007` / `008`) and Diff tab running Q5.
* **Done when:** Cutting breach link in `toy-or` changes saved count to expected oracle value; `make check` exits `0`.

### [T2.6] [P1] Read-Only MCP Config & Investigation Guide — J3 Matin
* **Write:** `.mcp.json`, `docs/mcp.md`
* **Tasks:** Configure `.mcp.json` for `or-038`, `or-007`, `or-008` (`--read-only`); write `docs/mcp.md` with 4 copy-paste agent investigation prompts; add automated stdio MCP handshake test (`get_schema` + `read_cypher`).
* **Done when:** Automated MCP handshake test exits `0`.

### [T2.7] [P0] Playwright E2E, Vercel Deployment & Demo Video — J3 Aprèm & J4
* **Write:** `packages/web/e2e/smoke.spec.ts`, `vercel.json`
* **Tasks:** Playwright E2E (boot on `038`, breach rendered, Replay, What-If, 0 console errors, boot < 10s); deploy public Vercel URL; test in incognito Chrome (< 30s); polish UI; record & edit 90–110s demo video; verify GitHub topic `relate` & submit Devpost before **Friday Dec 11 23:00 CET**.
* **Done when:** Live URL verified + Playwright E2E green + Devpost submitted.

---

## 80/20 Cut Order (If Behind Schedule at J2/J3)
1. Cut P2 non-OR videos & Cytoscape network view (keep Swimlane).
2. Cut MCP benchmark runner C2 (keep A, B, C1).
3. Cut browser free-text embedding download (keep preset hybrid buttons + CLI Q2).
4. Cut `008` cartridge (keep `038` + `007` for Diff).
5. Cut VLM re-perception inside Self-Healing (keep Cypher anomaly detection + `healing_report.json`).
**NEVER CUT:** Committed `.rl` cartridges, instant WASM public URL, 4-section README, `relate` GitHub topic, AI disclosure, 90–110s video.