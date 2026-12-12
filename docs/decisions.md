# Architectural Decisions Log (`docs/decisions.md`)

## ADR-001: Frontier-Pruned Hop-by-Hop Monotonic Propagation (U4 Fallback)
- **Date:** 2026-12-07
- **Context:** In J0 spike U4 (`scripts/spikes_j0.ts`), naive variable-length pattern matching (`MATCH p = (src)-[:CONTACT*1..N]-(dst) WHERE all(i ... rs[i].t_ms <= rs[i+1].t_ms)`) enumerates up to `deg^N` paths before evaluating the `WHERE` predicate. On a dense 5,000-edge / 20-entity surgical graph (avg degree ~500), this stalls execution.
- **Decision:** Implement Q1/Q4 causal propagation in Cypher 25 using **frontier-pruned hop-by-hop expansion** (grouping by `(entity, reset_epoch)` / taking `min(r.t_ms)` per hop and pushing `r.t_ms >= t_prev`, `NOT r.event_id IN $cut`, and `none(rt IN prev.reset_ms WHERE t_prev < rt AND rt < r.t_ms)` into every hop).
- **Measured Impact:** Reduced 5,000-edge dense traversal to ~127 ms in Node (`@relate/relate@1.5.0`) and ~332 ms in WASM (`@relate/relate-wasm@1.5.0`) with exact row-by-row parity.

## ADR-002: Isolated Writer Process for `.rl` Bundle Finalization
- **Date:** 2026-12-07
- **Context:** Empirical inspection of `@relate/relate@1.5.0` (`index.d.ts` / `index.js`) showed `Database` exposes `open()`, `connect()`, and `checkpoint()`, with no explicit `close()` method. A writable `Database` retains the `.rl` writer lock until process exit.
- **Decision:** Always call `db.checkpoint()` after writing a `.rl` bundle. In automated tests or tools that write a `.rl` file and immediately re-open it read-only (or spawn `relate serve --read-only`), perform the write in a short-lived child process so the OS deterministically releases the `.rl` lock on exit.

## ADR-003: No COOP/COEP Headers Required for `:memory:` WASM Web App (U6)
- **Date:** 2026-12-07
- **Context:** Inspected `@relate/relate-wasm@1.5.0` (`relate.js`): zero references to `SharedArrayBuffer` or `Atomics`.
- **Decision:** Deploy the static Vite + React app hydrating `new RelateDb()` (`:memory:`) from `scene.seed.json` without mandatory COOP/COEP headers (keeping local `.mp4` drag-and-drop and static asset loading friction-free).

## ADR-004: "Witness" landing page at `/`, full explorer behind `?explorer`
- **Date:** 2026-12-11
- **Context:** The jury lands on one page and has a few minutes. The previous root page stacked hero, method and a five-tab viewer; the use case and the Cypher 25 proof were below the fold.
- **Decision:** `/` renders `packages/web/src/witness/` — three sideways sheets (Debugger, Benchmark, Pipeline) under the public name **Witness** (the repo, package and CLI keep `video2relate`). The debugger opens on cartridge 038 with the plan, the timeline and a Cypher console re-running Q4/Q1/Q3/Q2 in Relate WASM. The previous multi-tab explorer is unchanged and reachable at `/?explorer`; its e2e suite now targets that URL.
- **Data rules:** every figure on the page comes from the live `Analysis`, `performance.now()` around the WASM calls, `manifest.json` or `bench.json`. The "At 22:40" scenario is the existing `STRESS_038_VIRTUAL_BREACH` (a simulated timing shift, labelled as such). Console excerpts are checked verbatim against `queries/*.cypher` by `test/witness.test.ts`.
- **Finding worth knowing:** on 038 as recorded, the 34:13 breach (`038-ev-0376`) reaches no other sterile entity — nobody touches `mako_robot` afterwards. The spread (11 entities, 4 hops) only appears in the shifted scenario. The page says so rather than implying otherwise. Hops are counted as `witness_chain.length − 1` (4), not `analysis.hops` (5, which counts driver iterations).

## ADR-005: Witness debugger is time-driven; playback runs under reduced motion
- **Date:** 2026-12-11
- **Decision:** the plan, the counters and the caption are pure functions of one playhead time `t` (`packages/web/src/witness/timeModel.ts`), built from `Analysis.arrivals` (now exposed, additive) and each entity's `reset_ms`. An entity is shown contaminated on `[arrival, next reset)`, the same rule the canonical queries apply. The graph floats on a plane above the room plan (CSS 3D, no WebGL) with a Plan / 3D model switch.
- **Reduced motion:** the built-in browser reported `prefers-reduced-motion: reduce`, and the first version disabled every animation under it, so the page looked static. Playback (intro, what-if replay, Play) is now treated as content and still runs; tilt, sheet slides, scaling and looping pulses are calmed.
- **Benchmark per question:** `scripts/benchQuestions.ts` scores the cached raw answers with the harness's own `scoreAnswer` at build time and writes `public/bench-questions.json` only if the result reproduces `summary.md` exactly.

## ADR-006: Witness debugger as three steps; benchmark shows where Witness wins
- **Date:** 2026-12-11
- **Steps:** 1 plays the recording, 2 moves the recorded contact (circulator → mako_robot) to another moment, 3 runs Q3 and pins its answers on the plan. The console follows the step (Q1, Q4, Q3) and every Run replays its rows on the plan in time order, so a query visibly does something.
- **Risk profile:** step 2 runs the same causal pass with the contact at every 30 s of the video (94 to 124 runs, about 1 s in Relate WASM) and draws the spread as red bars; the user drags the contact along the axis. Default moment: 22:40 on 038 (the explorer's preset), else the first peak of the measured profile. 007 and 008 have no recorded breach; their what-if is labelled hypothetical.
- **Removed:** the 3D model view, the "Full explorer" link (the explorer stays at `/?explorer`), light-grey text (hierarchy is size and weight; `--w-3/--w-4` are ink).
- **Benchmark:** leads with the measured advantages (accuracy, p50 ratio against the slowest baseline, tokens, hallucinations), a real-time replay of the median latencies and the per-question grid. Entity F1 and p95 stay in `bench/results/summary.md` and are no longer on the page. All figures are read from bench files; ratios are computed.
- **Sheet change:** clip-path reveal behind a red playhead line. It also runs under `prefers-reduced-motion` (only the receding zoom is dropped), at the owner's request.
- **Simplified (same day, owner feedback):** one place to act. The console has no tabs and no Run button: it shows the query of the current step (Q1, Q4, Q3; Q2 hybrid search is no longer on this page) and shades its rows as the playhead reaches them. Steps advance from the list itself (next step underlined in red, no arrow buttons). Replays run about twice slower.

## ADR-007: Unified public product name (`TraceRL`)
- **Date:** 2026-12-12
- **Decision:** Unified the public product name, GitHub repository (`nlarch/tracerl`), live deployment (`https://tracerl.vercel.app`), CLI alias (`tracerl`), and UI branding under **TraceRL** (keeping internal `@v2r/*` workspace package names and backwards-compatible `video2relate` CLI alias to avoid breaking existing scripts or lockfile integrity).
