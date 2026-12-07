# Sync Notes (`SYNC_NOTES.md`)

## [T1.1 + T1.2 Ready to Merge] `feat/backend-core` -> `main` (Unblocks UI / `packages/web`)
- **Date:** 2026-12-07
- **Branch:** `feat/backend-core`
- **Status:** `make check` green (`0` exit, 100% offline, 22 tests passing across `@v2r/core`).
- **What is ready for `packages/web`:**
  1. **Parameterized Cypher 25 queries** in `queries/` (`q0_breaches.cypher` through `q5_signature.cypher` + `queries/params.json`), verified strictly compliant with `RELATE_GROUND_TRUTH.md` (zero `CYPHER 5`, zero `COMBINE`, portable WRRF via two `CALL () { MATCH ... SEARCH ... }` subqueries).
  2. **Dual serializer & WASM hydrator** in `packages/core/src/db/` (`writeCartridgeIsolated`, `exportSeed`, `hydrateWasm`, `unpackSeedGraph`, `float16.ts`, `runner.ts`).
  3. **Ready-to-boot toy-or cartridge artifacts** in `fixtures/toy-or/` (`scene.seed.json`, `manifest.json`, `scene.rl`, `graph.json`, `expected.json`) with exact parity verified across `Node (.rl) === WASM (:memory:) === TS Oracle`.
- **Action:** `feat/backend-core` is pushed and ready to merge into `main` to unblock UI integration while backend continues on T1.3, T1.5, and T1.7.
