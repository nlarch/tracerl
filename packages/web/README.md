# @v2r/web — Video2Relate in the browser

Static Vite + React 19 + Tailwind app. Relate WASM 1.5.0 hydrates `new RelateDb()` (`:memory:`) from `scene.seed.json` and runs Q0–Q5 locally: no server, no API key.

```bash
npm ci                                   # repo root
npm run dev --workspace=@v2r/web         # builds public/cartridges/ then serves http://localhost:5173
npm run build --workspace=@v2r/web       # static site in packages/web/dist (what vercel.json deploys)
npm run check --workspace=@v2r/web       # typecheck + Vitest (also part of `make check`)
npm run e2e --workspace=@v2r/web         # Playwright smoke (boot < 10 s, 0 console errors, Replay, What-If…)
```

- Cartridges: `scripts/build-fixtures.ts` converts `fixtures/toy-or` and any `cartridges/<id>/` produced by the backend (via `@v2r/core` schemas) into `public/cartridges/`. The default cartridge becomes `038` as soon as it exists.
- Queries: `src/queries/cypher.ts` (Cypher 25 only). Propagation is frontier-pruned hop by hop (ADR-001), driven by `src/domain/propagate.ts`.
- Tests: `test/coreParity.test.ts` (WASM = `fixtures/toy-or/expected.json` = core oracle), `test/propagation.property.test.ts` (40 random graphs vs exhaustive oracle + 5,000-edge perf), `test/mcp.test.ts` (read-only MCP).
- E2E browser: Playwright's bundled Chromium; set `PW_CHROMIUM_PATH=/path/to/chrome` if that revision is not installed, or `E2E_BASE_URL=https://…` to test a deployed URL. The video test generates a throwaway VP9 clip with `ffmpeg` (skipped without it).
- No COOP/COEP headers: `:memory:` WASM needs no `SharedArrayBuffer` (ADR-003).
