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
