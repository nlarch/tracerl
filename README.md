# TraceRL

**Compile hours of multi-camera video into a single portable [Relate by Neo4j](https://relatedb.ai) (`.rl`) causal graph — queried offline in milliseconds via Cypher 25, In-Browser WASM, and Read-Only MCP.**

> **`.rl` is to causal video reasoning what `.srt` is to subtitles.**
> A 47–62 min robotic surgery weighs 265–335 MB as `.mp4`; its compiled `.rl` cartridge weighs **10–11.5 MB (`23–33×` smaller)**, boots offline with **zero API keys**, and answers 4-hop temporal queries in **4.45 ms** (`1,690×` faster than a raw Video-LLM).

**Live Browser Demo (0 API keys):** [https://tracerl.vercel.app](https://tracerl.vercel.app) · **License:** [MIT](LICENSE)

[![TraceRL — Live Relate WASM Debugger on Surgery 038](docs/screenshot-debugger.png)](https://tracerl.vercel.app)

### 30-Second Evaluation
- **Browser:** Open [https://tracerl.vercel.app](https://tracerl.vercel.app) to inspect `cartridges/038/scene.rl` live in `@relate/relate-wasm` (`34:13` contained breach, `22:40` 4-hop What-If simulation, live Cypher 25, cross-surgery diff). Full multi-tab explorer at `/?explorer`.
- **Terminal (offline, 0 API keys):**
  ```bash
  git clone https://github.com/nlarch/tracerl.git && cd tracerl && npm ci && make demo
  ```

### Measured Benchmark (`cartridges/038` — 47m13s, 12 Causal Questions)
Scored fairly via [`bench/`](bench/results/summary.md) with Entity Set F1, ±15 s temporal tolerance, and semantic negation credit on [`bench/questions.yaml`](bench/questions.yaml) (0 MM-OR ground-truth graphs used):

| Runner | Task Accuracy (±15s) | Entity F1 | Hallucinations | p50 Latency | p95 Latency | Query Tokens | Query Cost |
|---|---:|---:|---:|---:|---:|---:|---:|
| Raw Video-LLM (`gemini-2.5-flash`) | 16.7% | 31.8% | 50.0% | 7,526.65 ms | 20,064.61 ms | 2,211,768 | $0.6667 |
| Frame-RAG (MiniLM + `gemini-2.5-flash`) | 41.7% | 41.7% | 41.7% | 726.11 ms | 1,463.92 ms | 5,783 | $0.0039 |
| **TraceRL (`cartridges/038/scene.rl`, Cypher 25)** | **100.0%** | **83.3%** | **0.0%** | **4.45 ms** | **52.41 ms** | **0** | **$0.0000** |

*(One-time compilation is amortized offline across 63 windows; `83.3%` Entity F1 reflects Q2 hybrid-search rows returning event IDs/timestamps without joining `INVOLVES` lists.)*

---

## 1. Use Case

In robotic orthopedic operating rooms (and other multi-actor physical workflows like cleanrooms, factories, or robotics labs), sterility is a **topological network problem across time**: 5 concurrent actors pass instruments across 2 cameras, contamination flows **strictly forward in time** ($t_1 \le t_2$), and explicit resets (`DRAPE`, `REGLOVE`, `REGOWN`, `STERILIZE`, `REPLACE`) block downstream spread.

- **Why standard stacks fail:** Raw Video-LLMs burn millions of tokens and hallucinate on 4-hop chains; Vector Frame-RAG retrieves isolated frames without temporal monotonicity or counterfactuals; flat SQL struggles with variable-depth undirected contact traversal + per-node `reset_ms` interval negation + hybrid search.
- **How TraceRL compiles video:** `ffmpeg` dual-camera conditioning (`CAM A` / `CAM B` + timecode, 60 s windows with 15 s overlap) → closed-registry VLM perception (`registry/mmor-or.yaml`, cached raw on disk) + local 384-dim MiniLM embeddings → **Graph-Guided Self-Healing (P5)** running 5 Cypher 25 audits (`queries/anomalies/`) to auto-fix VLM inconsistencies as auditable `:Correction` nodes (`25 -> 0` on surgery `038`).

---

## 2. How It Uses Relate

- **Why local-first Relate beats server DBs:** Hospitals are air-gapped and privacy-sensitive (HIPAA/GDPR) — raw OR video cannot stream to a cloud graph server. Each surgery compiles into a portable `.rl` file checked into Git.
- **Hybrid dual runtime (`Relate v1.5.0`, verified in [`RELATE_GROUND_TRUTH.md`](RELATE_GROUND_TRUTH.md)):**
  - **Persistent `.rl` (`@relate/relate@1.5.0`):** Opened read-only in Node/CLI (`Database.open(path, { readOnly: true })`) and exposed to agents via stdio MCP (`relate serve --mcp stdio --read-only`).
  - **In-browser WASM (`@relate/relate-wasm@1.5.0`):** Since WASM v1.5.0 does not open `.rl` files directly, the compiler exports a deterministic paired `scene.seed.json` (float16 embeddings + `preset_embeddings`) that hydrates `new RelateDb()` (`:memory:`) with zero backend — verified by strict `Node (.rl) === WASM (:memory:) === TS Oracle` parity tests.
- **Graph schema:** Nodes `:Cartridge`, `:Entity` (`:Actor` | `:Equipment` | `:Instrument` with `sterile_from_ms`, `reset_ms`), `:Zone`, `:Event` (384-dim `embedding`, `t_ms`, `DATETIME`), `:Window`, `:Correction`. Edges `:CONTACT {t_ms, event_id, camera, confidence}`, `:INVOLVES`, `:IN_ZONE`, `:NEXT`, `:OBSERVED_IN`, `:FIXED`.
- **Shared Cypher 25 queries ([`queries/`](queries/)):**
  - `q0_breaches.cypher` — Non-sterile → sterile boundary contacts.
  - `q1_propagation.cypher` — Strictly monotonic ($t_1 \le t_2$) multi-hop spread with `reset_ms` blocking.
  - `q2_hybrid.cypher` — Portable WRRF ($k=60$) hybrid search via two `CALL () { MATCH ... SEARCH ... }` subqueries (no `CYPHER 5`, no deprecated `COMBINE`).
  - `q3_protocol_breach.cypher` — Temporal negation (contaminated reuse without intervening reset).
  - `q4_whatif.cypher` — Zero-write counterfactual simulation (`$cut` + `$virtual_resets`).
  - `q5_signature.cypher` — Structural profile for cross-surgery diffing (`007` vs `008` vs `038`).

---

## 3. Setup and Run (Zero API Keys Required)

**Prerequisites:** Node.js >= 20 (`make demo`, `make check`, and the WASM app require no external CLI or keys). Install `Relate v1.5.0` CLI only if running the stdio MCP server.

```bash
git clone https://github.com/nlarch/tracerl.git && cd tracerl && npm ci

make demo                                     # Verify 6 invariants + parity + Q0/Q5 on cartridges/038
make check                                    # Offline repo guard, typecheck, lint, full test suite
npm run dev --workspace=@v2r/web              # Run WASM web app locally (0 API keys)
npm run mcp:check --workspace=@v2r/web        # Verify read-only MCP handshake on 038, 007, 008
```

- **CLI (`tracerl`):** `npx tsx packages/compiler/src/cli.ts <verify|query|diff|build>` (e.g. `query cartridges/038 q0`, `diff cartridges/007 cartridges/008 cartridges/038`, `build --from-cache cache/038 --id 038 --out /tmp/repro-038`).
- **Read-Only MCP:** Pre-configured in [`.mcp.json`](.mcp.json) (`or-038`, `or-007`, `or-008`) — see [`docs/mcp.md`](docs/mcp.md) for agent prompts (`relate serve --database cartridges/038/scene.rl --mcp stdio --read-only`).
- **Optional — compiling a new `.mp4`:** Install `ffmpeg`, add `GEMINI_API_KEY` or `OPENROUTER_API_KEY` to `.env`, and run `npx tsx packages/compiler/src/cli.ts compile <video.mp4> --id custom --registry registry/mmor-or.yaml --out cartridges/custom`.

---

## 4. Where the Data Lives

Persistent `.rl` stores, compact WASM seeds, manifests, self-healing reports, and cached VLM windows are committed directly in Git (raw `.mp4` videos and MM-OR GT annotations are never committed):

| Path | Contents |
|---|---|
| [`cartridges/{038,007,008,038-4min}/`](cartridges/038/) | Compiled `scene.rl`, `scene.seed.json`, `graph.json`, `manifest.json`, `healing_report.json` |
| [`cache/{038,007,008,038-4min}/vlm/`](cache/038/vlm/) | Cached raw VLM window JSONs for keyless deterministic `build --from-cache` |
| [`fixtures/toy-or/`](fixtures/toy-or/) | 16-event deterministic synthetic fixture (`scene.rl`, `scene.seed.json`, `expected.json`) |
| [`queries/`](queries/) & [`registry/mmor-or.yaml`](registry/mmor-or.yaml) | Parameterized Cypher 25 queries, P5 audits, and closed 17-entity / 4-zone registry |
| [`bench/`](bench/results/summary.md) | 12 benchmark questions (`questions.yaml`), runners, and raw/summary results |

| Cartridge | Duration | `.mp4` | `.rl` Size | Compression | Events / Contacts | P5 Fixes | Q0 Breaches |
|---|---:|---:|---:|---:|---:|---:|---|
| `038` (flagship) | 47m 13s | 264.7 MB | 11.49 MB | 23.04× | 520 / 392 | `25 -> 0` | **2** (`02:05` reset-mitigated + `34:13` contained) |
| `007` (nominal) | 62m 29s | 334.6 MB | 10.03 MB | 33.35× | 454 / 339 | `4 -> 0` | **0** |
| `008` (nominal) | 60m 49s | 329.2 MB | 10.34 MB | 31.84× | 468 / 382 | `0 -> 0` | **0** |
| `038-4min` (clip) | 4m 00s | 28.8 MB | 1.13 MB | 25.53× | 49 / 31 | `1 -> 0` | **2** |

---

## 5. Team, Dataset & Disclosures

- **Team:** **Nicolas MASSELOT** ([`nicolasm.masselot@gmail.com`](mailto:nicolasm.masselot@gmail.com) · [`@nlarch`](https://github.com/nlarch)) & **Arthur Le Garrec** ([`arthur.legarrec@gmail.com`](mailto:arthur.legarrec@gmail.com) · [`@Technocratehumaniste`](https://github.com/Technocratehumaniste)).
- **Dataset:** Compiled from raw **MM-OR** (*Multimodal Operating Room*, Özsoy et al., CVPR 2025, TU Munich) videos; raw `.mp4` files and MM-OR ground-truth scene graph JSONs are excluded and never used.
- **Disclaimer:** Research and hackathon prototype — **not a medical device**; must not be used for clinical decisions.
- **AI Tooling Disclosure:** Built with **Claude Code** and **Antigravity** coding agents, using `google/gemini-3.5-flash` / `google/gemini-3.5-flash-lite` (OpenRouter) for compiler VLM perception and `gemini-2.5-flash` for benchmark baselines.
- **License:** [MIT](LICENSE)
