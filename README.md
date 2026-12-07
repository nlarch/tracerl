# Video2Relate

**Temporal multi-actor video memory and causal graph debugging powered by Relate (Cypher 25, Node SDK, In-Browser WASM, and Read-Only MCP).**

> *`.rl` is to causal video reasoning what `.srt` is to subtitles.*
> A 47–62 minute multi-camera surgery weighs 265–335 MB as `.mp4`; its compiled `.rl` causal cartridge weighs ~10–11.5 MB (`23–33×` smaller), boots offline with zero API keys, and answers 4-hop temporal sterility queries in milliseconds with exact video timestamp provenance.

---

## 1. Use Case

### Problem: Long Operational Videos Break Linear & Stateless Video AI
In robotic orthopedic operating rooms, maintaining the sterile / non-sterile boundary is a **topological network problem across time**:
- Multiple actors operate concurrently (`surgeon_main`, `surgeon_assist`, `scrub_nurse`, non-sterile `circulator`, non-sterile `anesthesiologist`) across two fixed camera angles (`CAM A` overhead table/Mako arm, `CAM B` back instrument table & room perimeter).
- Contamination propagates transitively **only forward in time** ($t_1 \le t_2 \le t_3$) and is **cleared** only by explicit reset events (`DRAPE`, `REGLOVE`, `REGOWN`, `STERILIZE`, `REPLACE`) occurring strictly between contacts ($t_1 < t_{\text{reset}} < t_2$).

Three standard alternatives structurally fail on 47–62 minute surgical recordings:
1. **Raw Video-LLM:** Exceeds millions of tokens per question, suffers multi-second latency and *lost-in-the-middle* hallucinations on 4-hop causal chains.
2. **Vector Frame-RAG:** Retrieves isolated similar frame descriptions, but cannot enforce temporal monotonicity ($t_1 \le t_2$), temporal negation (*"reused without an intervening reglove/sterilize reset"*), or counterfactual interventions (*"What-If we cut contact X?"*).
3. **Flat SQL Tables:** Expressing variable-depth undirected contact propagation with per-node `reset_ms` interval negation and hybrid vector + full-text search is brittle and unnatural compared to native graph pattern matching.

### Solution: Video2Relate
Video2Relate compiles raw dual-camera `.mp4` videos into portable, air-gapped **Relate spatio-temporal causal graph cartridges (`.rl` + `scene.seed.json`)** using:
- `ffmpeg` conditioning (1280×480 @ 1 fps, ≥16 px center divider, `CAM A` / `CAM B` banners, global `HH:MM:SS` timecode overlay) + 60 s sliding windows (15 s overlap),
- Closed-registry multimodal VLM perception (`registry/mmor-or.yaml`) with raw response caching on disk before parsing,
- Local 384-dim `Xenova/all-MiniLM-L6-v2` embeddings (`@huggingface/transformers`),
- **Graph-Guided Self-Healing (P5):** 5 Cypher 25 anomaly audits (`queries/anomalies/*.cypher`) run on an in-memory staging graph to resolve temporal bounds, actor ubiquity (`IN_ZONE` overlaps), instrument teleportation, role overpopulation, and isolated low-confidence breaches — emitting `:Correction` nodes and `healing_report.json`.

---

## 2. How It Uses Relate

### Storage Mode Choice & Why Local-First Relate Beats Server Databases
Hospital operating rooms are air-gapped and privacy-sensitive (HIPAA/GDPR): streaming live multi-camera OR video to a remote cloud graph server is unacceptable. Video2Relate uses a **hybrid dual-runtime architecture** tailored to Relate `v1.5.0` (verified empirically in [`RELATE_GROUND_TRUTH.md`](RELATE_GROUND_TRUTH.md)):

1. **Persistent Single-File `.rl` Cartridges (`@relate/relate@1.5.0`):**
   - Each surgery compiles into a self-contained `.rl` bundle (`cartridges/{038,007,008,038-4min}/scene.rl`), versioned alongside the code, opened natively in Node.js (`Database.open(path, { readOnly: true })`) and served over stdio MCP (`relate serve --database cartridges/<id>/scene.rl --mcp stdio --read-only --safe`).
2. **In-Browser `:memory:` WASM Hydration (`@relate/relate-wasm@1.5.0`):**
   - Because `@relate/relate-wasm@1.5.0` does not open `.rl` or Parquet files directly, the compiler deterministically exports a paired `scene.seed.json` (with IEEE-754 float16 base64 embeddings and pre-computed `preset_embeddings`) from the exact same ingestion schema. The static web app hydrates `new RelateDb()` in-memory with zero server, zero Web Worker OPFS lock, and zero API keys.

### Graph Schema & Core Cypher 25 Queries
- **Nodes:** `:Cartridge`, `:Entity` (`:Actor` | `:Equipment` | `:Instrument`, carrying `sterile_from_ms` and sorted `reset_ms`), `:Zone`, `:Event` (13 closed event types, `t_ms`, anchored `DATETIME`, 384-dim `embedding`), `:Window`, `:Correction`.
- **Relationships:** `:CONTACT {t_ms, event_id, camera, confidence}`, `:INVOLVES {role}`, `:IN_ZONE {from_ms, to_ms, camera}`, `:NEXT`, `:OBSERVED_IN`, `:FIXED`.
- **5 Core Cypher 25 Queries ([`queries/`](queries/)):**
  - **Q0 (`q0_breaches.cypher`):** Primary non-sterile → sterile boundary contacts.
  - **Q1 (`q1_propagation.cypher`):** Strictly time-monotonic ($t_1 \le t_2$) multi-hop contamination propagation with reset-epoch blocking.
  - **Q2 (`q2_hybrid.cypher`):** Portable WRRF ($k=60$) hybrid search via two `CALL () { MATCH (e:Event) SEARCH ... }` subqueries (vector `event_vec` + full-text `event_ft` — zero `CYPHER 5`, zero deprecated `COMBINE`).
  - **Q3 (`q3_protocol_breach.cypher`):** Temporal negation detecting critical-target contacts with `none(rt IN x.reset_ms WHERE $t_contaminated < rt AND rt < u.t_ms)`.
  - **Q4 (`q4_whatif.cypher`):** Counterfactual What-If simulation via `$cut` and `$virtual_resets` parameters with zero DB mutation.
  - **Q5 (`q5_signature.cypher`):** Per-cartridge structural profile enabling cross-surgery diffing (`007` vs `008` vs `038`).

---

## 3. Setup and Run (Zero API Keys Required)

### Prerequisites
- **Node.js >= 20** (tested on Node v22)
- **Relate CLI `v1.5.0`** (`relate` on `PATH` or `~/.local/bin/relate`) — required for MCP stdio server & CLI inspection
- *(Optional, only if re-compiling raw `.mp4` videos from scratch)*: `ffmpeg` + `GEMINI_API_KEY` or `OPENROUTER_API_KEY` in `.env`

### Install & Verify Offline Demo
```bash
git clone https://github.com/nlarch/video2relate.git
cd video2relate
npm ci

# 1. Run offline demo (verifies 6 invariants + executes Q0 and Q5 on cartridges/038 with 0 API keys)
make demo

# 2. Run offline repo hygiene, typecheck, lint, and test suite
make check
```

### CLI Commands (`video2relate`)
```bash
# Verify all 6 invariants + strict Node (.rl) === WASM (:memory:) === TS Oracle parity
npx tsx packages/compiler/src/cli.ts verify cartridges/038 --registry registry/mmor-or.yaml

# Query a compiled cartridge directly with Cypher 25
npx tsx packages/compiler/src/cli.ts query cartridges/038 q0
npx tsx packages/compiler/src/cli.ts query cartridges/038 q1 --param src=mako_robot --param t0=172000
npx tsx packages/compiler/src/cli.ts query cartridges/038 q4 --param cut=038-ev-0021
npx tsx packages/compiler/src/cli.ts query cartridges/038 q5

# Compare structural sterility profiles across all 3 real surgeries
npx tsx packages/compiler/src/cli.ts diff cartridges/007 cartridges/008 cartridges/038

# Deterministically rebuild any cartridge offline from committed VLM cache (0 API keys)
npx tsx packages/compiler/src/cli.ts build --from-cache cache/038 --id 038 --out /tmp/repro-038
```

### In-Browser WASM Web App
- **Public URL:** _Pending Vercel deployment (see [`SYNC_NOTES.md`](SYNC_NOTES.md))_
- **Run locally (0 API keys):**
  ```bash
  npm run dev --workspace=@v2r/web
  ```
  Opens `cartridges/038` immediately in-browser via `@relate/relate-wasm` (`:memory:`), with Swimlane timeline, Query Lab, Causal Chain Replay (standalone + optional local `.mp4` drag-and-drop), What-If simulator, Multi-Surgery Diff, and Benchmark view.

### Read-Only MCP Server
Configured in [`.mcp.json`](.mcp.json) (`or-038`, `or-007`, `or-008`) — see [`docs/mcp.md`](docs/mcp.md) for copy-paste investigation prompts:
```bash
relate serve --database cartridges/038/scene.rl --mcp stdio --read-only --safe --query-timeout-secs 30
```

---

## 4. Where the Data Lives

All compiled Relate stores, compact WASM seeds, manifests, self-healing audit reports, and cached VLM perception outputs are committed directly in the repository (raw `.mp4` videos and MM-OR ground-truth scene graphs are **never** committed):

| Artifact / Directory | Purpose |
|---|---|
| [`cartridges/038/`](cartridges/038/) | Flagship 47m13s surgery (`scene.rl`, `scene.seed.json`, `graph.json`, `manifest.json`, `healing_report.json`) |
| [`cartridges/007/`](cartridges/007/) | Full 62m29s surgery (`scene.rl`, `scene.seed.json`, `graph.json`, `manifest.json`, `healing_report.json`) |
| [`cartridges/008/`](cartridges/008/) | Full 60m49s surgery (`scene.rl`, `scene.seed.json`, `graph.json`, `manifest.json`, `healing_report.json`) |
| [`cartridges/038-4min/`](cartridges/038-4min/) | 4-minute contamination clip (`scene.rl`, `scene.seed.json`, `graph.json`, `manifest.json`, `healing_report.json`) |
| [`cache/{038,007,008,038-4min}/vlm/`](cache/038/vlm/) | Raw cached VLM JSON window responses enabling deterministic offline `build --from-cache` |
| [`fixtures/toy-or/`](fixtures/toy-or/) | 16-event deterministic synthetic surgery fixture (`scene.rl`, `scene.seed.json`, `expected.json`) |
| [`queries/`](queries/) | Shared parameterized Cypher 25 queries (`q0`–`q5`) and P5 anomaly audits (`queries/anomalies/`) |
| [`registry/mmor-or.yaml`](registry/mmor-or.yaml) | Closed canonical entity & zone registry (`16` entities, `4` zones) |
| [`bench/questions.yaml`](bench/questions.yaml) & [`bench/results/`](bench/results/summary.md) | 18 frozen graduated benchmark questions on `038` + raw outputs & summary table |

### Compiled Cartridge Metrics (Measured from `manifest.json` & `healing_report.json`)

| Cartridge | Source Duration | Source `.mp4` | `.rl` Size | Compression | `seed.json` | Windows | Events | Contacts | P5 Fixes (`before -> after`) | Q0 Breaches | Protocol Breaches |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `038` (flagship) | 47m 13s | 264.7 MB | 11.47 MB | 23.08× | 827.5 KB | 63 | 519 | 411 | 25 (`25 -> 0`) | 33 | 357 |
| `007` | 62m 29s | 334.6 MB | 10.04 MB | 33.33× | 721.3 KB | 83 | 454 | 373 | 4 (`4 -> 0`) | 41 | 155 |
| `008` | 60m 49s | 329.2 MB | 10.35 MB | 31.82× | 742.7 KB | 81 | 468 | 397 | 0 (`0 -> 0`) | 27 | 242 |
| `038-4min` | 4m 00s | 28.8 MB | 1.13 MB | 25.53× | 111.2 KB | 5 | 49 | 32 | 1 (`1 -> 0`) | 3 | 13 |

---

## 5. Quantitative Benchmark (`038` — 47 min, 18 Questions)

Measured directly via `make bench` ([`bench/results/summary.md`](bench/results/summary.md)) across 18 frozen causal questions ([`bench/questions.yaml`](bench/questions.yaml)) covering primary breaches (Q0), 2–4 hop monotonic propagation & reset blocking (Q1), hybrid WRRF search (Q2), temporal negation (Q3), counterfactual What-If (Q4), and structural profile (Q5):

| Runner | Questions | Exact Accuracy (%) | Hallucination Rate (%) | p50 Latency (ms) | p95 Latency (ms) | Total Tokens | USD Cost |
|---|---:|---:|---:|---:|---:|---:|---:|
| `video_llm` *(0.25 fps compact stream, `google/gemini-3.5-flash-lite`)* | 18 | 5.6 | 55.6 | 7336.65 | 24690.49 | 3321378 | $1.0099 |
| `frame_rag` *(MiniLM retrieval + LLM synthesis)* | 18 | 11.1 | 22.2 | 648.17 | 1290.49 | 7849 | $0.0053 |
| `relate_template` *(Cypher 25 on `cartridges/038/scene.rl`)* | 18 | **100.0** | **0.0** | **6.62** | **1149.36** | **0** | **$0.0000** |

---

## 6. Dataset Citation, Disclaimer & AI Tooling Disclosure

- **Dataset Citation:** Surgical videos used for compilation are from **MM-OR** (*Multimodal Operating Room*, Özsoy et al., CVPR 2025, TU Munich). Raw `.mp4` videos and MM-OR ground-truth scene graph JSON annotations are excluded from this repository and were never used to construct or evaluate any `.rl` cartridge.
- **Disclaimer:** Video2Relate is a research and hackathon prototype built for causal graph reasoning demonstrations. **It is not a medical device** and must not be used for clinical decision-making.
- **AI Tooling Disclosure:** Built by a 2-person team using **Claude Code** and **Antigravity** AI coding agents for implementation, verification, and test authoring, alongside `google/gemini-3.5-flash` / `google/gemini-3.5-flash-lite` (via OpenRouter) as the VLM perception backend in the compiler and benchmark baselines.
