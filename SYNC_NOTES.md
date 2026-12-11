# Sync Notes (`SYNC_NOTES.md`)

## [Integration Audit on `main`] Merged `origin/feat/web-mcp` & Resolved All Integration Checks
- **Date:** 2026-12-08
- **Status:** Merged `origin/feat/web-mcp` cleanly into `main`, restored `fixtures/toy-or/` `video_size_bytes: 8000000` (`compression_ratio: 37.56`), and resolved all 3 integration items directly on `main`:
  1. `.mcp.json` & `docs/mcp.md`: removed `--safe` (keeping `--read-only --query-timeout-secs 30`) so Relate v1.5.0 allows canonical `queries/q0_breaches.cypher` and `queries/q1_propagation.cypher` -> `npm run mcp:check --workspace=@v2r/web` now passes across `or-038`, `or-007`, and `or-008`.
  2. `packages/web/e2e/smoke.spec.ts`: aligned tests 1, 2, 3, and 9 with `default=038` (`?cartridge=toy-or` for `toy-or`-specific assertions/video duration, `zoom-all` fallback on `038` test 1).
  3. `packages/web/e2e/smoke.spec.ts:177`: used `.first()` on `provenance-correction` for `038-ev-0012` (`8` `ACTOR_UBIQUITY` fixes) -> all `9` Playwright E2E tests pass.

---

## [Synchro 4 Merged to `main`] 18-Question Benchmark on `038` (47m) Complete
- **Date:** 2026-12-08
- **Status:** Committed `bench/questions.yaml` (18 frozen questions on `038`), `bench/results/raw/*`, and `bench/results/summary.md`.
- **Measured `bench/results/summary.md`:**
  - `video_llm` (compact 0.25 fps OpenRouter `google/gemini-3.5-flash-lite`): `5.6%` exact accuracy, `55.6%` hallucination rate, `7,336.65 ms` p50 (`24,690.49 ms` p95), `3,321,378` tokens, `$1.0099`.
  - `frame_rag` (MiniLM + P2 captions/events + LLM synthesis): `11.1%` exact accuracy, `22.2%` hallucination rate, `648.17 ms` p50 (`1,290.49 ms` p95), `7,849` tokens, `$0.0053`.
  - `relate_template` (`cartridges/038/scene.rl` Cypher 25): `100.0%` exact accuracy, `0.0%` hallucination rate, `6.62 ms` p50 (`1,149.36 ms` p95), `0` tokens, `$0.0000`.
- **Note for Arthur:** `bench/results/summary.md` is now on `main` ready for the Web Benchmark tab!

---

## [Synchro 3 Merged to `main`] All 3 Full Surgeries (`038`, `007`, `008`) Verified & Pushed
- **Date:** 2026-12-08
- **Status:** `cartridges/007/` (62m29s) and `cartridges/008/` (60m49s) + `cache/{007,008}/vlm/` are now compiled from raw `.mp4`, verified 6/6 (`video2relate verify`), and merged to `main` alongside `038` and `038-4min`.
- **Measured `007` (`mmor_chirurgie_007_temps_reel_62min.mp4`):** `350,844,206` B -> `.rl` `10,526,720` B (`33.33x`), `.seed.json` `738,567` B, `83` windows, `454` events, `373` contacts, `4` P5 fixes (`4->0`), `41` breaches, `155` protocol breaches, `37` resets.
- **Measured `008` (`mmor_chirurgie_008_temps_reel_61min.mp4`):** `345,242,868` B -> `.rl` `10,850,304` B (`31.82x`), `.seed.json` `760,550` B, `81` windows, `468` events, `397` contacts, `0` anomalies, `27` breaches, `242` protocol breaches, `36` resets.
- **Next:** 18-question quantitative benchmark on `038` (`bench/results/summary.md`) + final `README.md`.

---

## [Synchro 2 Merged to `main`] Real `038` (47m) & `038-4min` Cartridges Verified & Pushed
- **Date:** 2026-12-08
- **Status:** `cartridges/038/` (and `cartridges/038-4min/`) + `cache/{038,038-4min}/vlm/` are compiled from raw MM-OR `.mp4` files, verified 6/6 (`video2relate verify`), and merged to `main`.
- **Measured `038` metrics (`cartridges/038/manifest.json` + `healing_report.json`):**
  - Source video: `mmor_chirurgie_038_temps_reel_47min.mp4` (`277,596,672` bytes, `2,833,000` ms / 47m13s)
  - `.rl` size: `12,029,952` bytes (`23.08x` compression); `scene.seed.json` size: `847,362` bytes (with `Xenova/all-MiniLM-L6-v2` 384-dim embeddings)
  - Graph: `16` entities, `4` zones, `63` windows, `519` events, `411` contacts, `25` P5 self-healing fixes (`25 -> 0` anomalies)
  - Sterility findings: `33` Q0 breaches (first at `125,000` ms), `12` contaminated entities, `357` protocol breaches, `30` resets
  - Node `.rl` === WASM `:memory:` === TS Oracle parity (`q0..q5` all `true`) verified (`Q5` runs in `545 ms` on Node SDK).
- **Next from backend:** `007` (62m) and `008` (61m) cartridges + 18-question benchmark (`bench/results/summary.md`).

---

## [Synchro 1 Merged to `main`] Both Tracks Unified (`feat/backend-core` + `feat/web-mcp`)
- **Date:** 2026-12-07
- **Status:** `main` now contains both `queries/*.cypher` + `@v2r/core` (`unpackSeedGraph`, `exportSeed`, `verifyCartridge`) + `packages/compiler` + `bench/` AND `packages/web` + `.mcp.json` + `docs/mcp.md` + `vercel.json`.
- **Action needed for `packages/web/scripts/coreAdapter.ts` (Arthur):**
  - `exportSeed` in `packages/core/src/db/seedExport.ts` packs event 384-dim embeddings into `embeddings_f16_b64` and omits `event.embedding` from `seed.graph.events` to keep `scene.seed.json` compact.
  - Please update `coreCartridgeToWeb` in `packages/web/scripts/coreAdapter.ts` to reconstruct the full `CanonicalGraph` via `unpackSeedGraph(core)` from `@v2r/core` instead of calling `CanonicalGraphSchema.parse(core.graph)` directly (which fails when `event.embedding` is stored in `embeddings_f16_b64`).
  - Also check alignment between `packages/web/src/queries/cypher.ts` and canonical `queries/q0..q5.cypher` before real cartridges (`038`, `007`, `008`) land on `main`.
  - **Bug logged on `main` (`make check` with `relate` CLI installed):** `packages/web/test/mcp.test.ts:69` runs `packages/web/scripts/buildRl.ts` a second time on the same `rlPath` (`findRelateBin()` is non-null here), throwing `RelateError: semantic error: IndexAlreadyExists` (92/93 web tests pass). Fix on `feat/web-mcp`: `rmSync(outPath, { force: true })` before `Database.open(outPath)` in `buildRl.ts` (or guard `if (!existsSync(rlPath))` at `mcp.test.ts:69`).

---

## [T1.1 + T1.2 Ready to Merge] `feat/backend-core` -> `main` (Unblocks UI / `packages/web`)
- **Date:** 2026-12-07
- **Branch:** `feat/backend-core`
- **Status:** `make check` green (`0` exit, 100% offline, 22 tests passing across `@v2r/core`).
- **What is ready for `packages/web`:**
  1. **Parameterized Cypher 25 queries** in `queries/` (`q0_breaches.cypher` through `q5_signature.cypher` + `queries/params.json`), verified strictly compliant with `RELATE_GROUND_TRUTH.md` (zero `CYPHER 5`, zero `COMBINE`, portable WRRF via two `CALL () { MATCH ... SEARCH ... }` subqueries).
  2. **Dual serializer & WASM hydrator** in `packages/core/src/db/` (`writeCartridgeIsolated`, `exportSeed`, `hydrateWasm`, `unpackSeedGraph`, `float16.ts`, `runner.ts`).
  3. **Ready-to-boot toy-or cartridge artifacts** in `fixtures/toy-or/` (`scene.seed.json`, `manifest.json`, `scene.rl`, `graph.json`, `expected.json`) with exact parity verified across `Node (.rl) === WASM (:memory:) === TS Oracle`.

---

## 2026-12-07 — Track 0 & Web Track Status (`feat/web-mcp`)
1. **Workspace + `make check`: OK** since `0f876e9`. `@v2r/web` keeps its own toolchain (Vite 8, React 19, TS 7, Vitest 5) as workspace devDependencies, so the root `package-lock.json` changes when web deps change — unavoidable with npm workspaces, please accept those hunks on merge. `@v2r/web` scripts `typecheck` / `test` plug into `make check` unchanged.
2. **`packages/core` (T0.4): consumed.** Build-time adapter `packages/web/scripts/coreAdapter.ts` converts core `CanonicalGraph` / `SeedPayload` / `Manifest` into a compact web seed (float16 embeddings). The browser never imports `@v2r/core` (it pulls `yaml` + optional transformers).
3. **`fixtures/toy-or` (T0.5): consumed.** It is the default web cartridge. `packages/web/test/coreParity.test.ts` proves Relate WASM reproduces `expected.json` and the core oracle for Q0, Q1 (incl. witness chains), Q2 top match, Q3, both Q4 what-ifs and Q5. Extra demo fixtures: `packages/web/fixtures/synthetic.ts` (`toy-chain`, `toy-contained`).
4. **No `queries/*.cypher`.** Local Q0–Q5 in `packages/web/src/queries/cypher.ts`, verified in the real Relate WASM 1.5.0 engine against a TS oracle (`src/domain/oracle.ts`). Q1 follows ADR-001: one frontier hop per statement (earliest contact per neighbour reset-epoch), driven ≤ 6 times by `packages/web/src/domain/propagate.ts` with exact dominance pruning; proven equal to an exhaustive DFS oracle on 40 random graphs × 3 scenarios, 5,000-edge dense graph in ~0.3 s. Q4 = the same Q0/Q1/Q3 statements re-run with `$cut` / `$virtual_resets` (zero mutation), diffed against the baseline.
5. **Ask for T1.1 `exportSeed`:** resolved via `unpackSeedGraph` in `@v2r/core` (see Synchro 1 note above). `packages/web/scripts/build-fixtures.ts` auto-links `cartridges/{038,007,008,038-4min}/{scene.seed.json,manifest.json}` when they validate against core's schemas, and logs why otherwise.
6. **Q5 circulator degree** uses the registry id `circulator` (role strings differ between registry and fixtures).

---

## 2026-12-07 (late) — `feat/web-mcp`: real-cartridge contract fixed, 1-hour UI, MCP prompts (Arthur)
1. **Seed contract fixed:** `coreCartridgeToWeb` now rebuilds the graph with core's `unpackSeedGraph` (`embeddings_f16_b64`, no `event.embedding`) and reads `healing_report.json` + `manifest.compression_ratio`. Test: `packages/web/test/coreAdapter.test.ts` (committed `fixtures/toy-or/scene.seed.json`, a fresh `exportSeed`, and a synthetic 1-hour cartridge). `buildRl.ts` IndexAlreadyExists bug fixed (bundle removed before re-open).
2. **Query parity:** the web runs `queries/q0`, `q2`, `q5` verbatim (Vite `?raw`), and Q1/Q3 with the canonical predicates (per-origin, no return to origin, per-level `(entity, epoch)` dedupe). `test/canonicalParity.test.ts`: byte equality + result parity on toy-or, demo fixtures, 30 random graphs, sim-1h, and every `cartridges/<id>` present.
3. **For Nico — perf of `queries/q1_propagation.cypher` / `q4_whatif.cypher`:** on a synthetic 1-hour graph (~1,070 events, ~1,500 contacts, registry entities) ONE `q1` run (one breach) takes ~14 s in Relate WASM; `q4` (all breaches) > 2 min. Natively (Node SDK) the four MCP prompts incl. one `q1` run take ~7 s. The web keeps the ADR-001 frontier driver (~0.5 s for all breaches) and only runs `q4` verbatim in the Query Lab when the cartridge has ≤ 300 contacts. Over MCP, run `q1` per breach (30 s server timeout). Worth checking with the bench C1 runner on 038.
4. **What the web needs from `main`:** `cartridges/{038,007,008}/{scene.seed.json,manifest.json,healing_report.json}` (+ `scene.rl` for MCP). `build-fixtures.ts` links them automatically; 038 becomes the default. Bench: `bench/results/summary.md` (the `formatSummaryMarkdown` table) or a results JSON with `metrics[]` → shown verbatim in a Benchmark tab (hidden when absent). `manifest.video_size_bytes` must be > 0 for the compression ratio to show (else "n/a").
5. **Scale fixture:** `V2R_STRESS=1 npm run build --workspace=@v2r/web` adds `sim-1h` (synthetic, never default, labelled SYNTHETIC) for 1-hour UI work. Headless Chromium: ready in ~2 s (hydrate ~1 s, Q0+Q1+Q3 ~0.6 s).
6. **MCP:** `npm run mcp:check` now also runs canonical Q0 then Q1 over `read_cypher`; `npm run mcp:prompts -- cartridges/038/scene.rl` runs the 4 prompts of `docs/mcp.md` read-only. Not yet run on a real cartridge (none on the branch, no `relate` CLI in the agent container).
7. **Vercel:** not deployed yet (no Vercel access from the agent container). Public URL: _pending_ — will be recorded here once deployed and the Playwright suite has passed against it (`E2E_BASE_URL=<url> npm run e2e --workspace=@v2r/web`).

---

## 2026-12-11 — `claude/video2relate-landing-page-66d2d3`: Witness page, bench scorer on Vercel (Nico + Claude)
1. **Vercel cannot load `@relate/relate` native:** its build image lacks `GLIBC_2.39` (`librelate_ffi.so`). Anything the web build imports from `@v2r/core` (index) loads it. `bench/src/scoring.ts` imports `isKnownEntity` from `@v2r/core`; `@v2r/core/pure` already re-exports `registry.js`, so switching that import to `@v2r/core/pure` would let the web build score per-question answers on Vercel too.
2. Until then `packages/web/scripts/benchQuestions.ts` skips the per-question file when the import fails (the Benchmark sheet falls back to the summary squares). Production was deployed prebuilt from a Mac (`vercel deploy --prebuilt --prod`), so it does include the per-question grid.
3. Production now serves the Witness page at `/` (explorer at `/?explorer`), commit on PR nlarch/video2relate#2.
