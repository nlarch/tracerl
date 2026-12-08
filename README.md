# Video2Relate

**Temporal multi-actor video memory and causal graph debugging powered by Relate (Cypher 25, Node SDK, In-Browser WASM, and Read-Only MCP).**

> *`.rl` is to causal video reasoning what `.srt` is to subtitles.*
> A 47–62 minute multi-camera surgery weighs 265–335 MB as `.mp4`; its compiled `.rl` causal cartridge weighs ~10–11.5 MB (`23–33×` smaller), boots offline with zero API keys, and answers 4-hop temporal sterility queries in milliseconds with exact video timestamp provenance.

### Why Local-First: the LLM Queries the Graph, Never the Patient Video
Operating-room footage cannot be sent to a cloud video model: it shows the patient's body, the staff's faces, and it falls under HIPAA / GDPR health-data rules. That disqualifies the obvious "just ask a Video-LLM" approach in a real hospital *before* it even fails on accuracy.

Video2Relate's core value is to **turn the video into a database once, where the video lives, and let every AI question hit the database instead of the video**:

1. **Compile once, on-site.** The `.mp4` is compiled into a `.rl` cartridge: closed-registry role IDs (`surgeon_main`, `circulator`, `mako_robot`, ...), zones, timestamped events and contacts. **No pixels, no frames, no faces** are stored, and timestamps are relative to the start of the surgery (anchored on `2000-01-01`, not the real date).
2. **Query forever, on the `.rl`.** When an LLM agent needs to check an infection / sterility risk, it calls the read-only MCP server (`relate serve --read-only`) and runs Cypher on the cartridge. It reads *"`circulator` contacted `mako_robot` at 34:13, no `REGLOVE` in between"*, never the patient image. The same holds for the CLI and the in-browser WASM app (the optional `.mp4` replay is opened locally with `URL.createObjectURL` and is never uploaded).

| | Raw OR video (`.mp4`) | Video2Relate cartridge (`.rl`) |
|---|---|---|
| Patient / staff images | Yes | **No** (structured events only) |
| What the LLM agent reads | Nothing (never exposed) | Read-only Cypher results via MCP |
| Needs to leave the hospital | Never | Optional (it is the only thing that can) |
| Write access for the agent | — | None (`--read-only`, writes rejected) |

> **Honest scope (prototype vs. hospital deployment).** In this hackathon, the one-time perception step (P2) ran on **public MM-OR research videos** through a cloud VLM (`google/gemini-3.5-flash-lite` via OpenRouter). In a hospital, that single step has to run **on-prem** (open-weights VLM on a local GPU): perception sits behind one interface, `PerceptionProvider` ([`packages/compiler/src/vlm.ts`](packages/compiler/src/vlm.ts)), so it is the only component to swap; graph schema, Cypher queries, web app and MCP server stay unchanged and already run 100% locally today with zero API keys (`make demo`). Two limits remain: event `description` fields are short VLM-written captions (constrained by the closed-registry prompt, but a de-identification pass would be required for clinical use), and if the querying agent is itself a cloud LLM, the query *results* (role IDs, timestamps, captions) leave the site, never the video. With a local LLM, nothing leaves.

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
Hospital operating rooms are privacy-sensitive (HIPAA/GDPR), often with no outbound network: streaming multi-camera OR video to a remote cloud graph server is unacceptable, and so is a server database holding derived patient-care data off-site. Relate is embedded (single-file `.rl`, Node, CLI, browser WASM), so the graph lives next to the video on a hospital workstation, with no database server to operate (see [Why Local-First](#why-local-first-the-llm-queries-the-graph-never-the-patient-video)). Video2Relate uses a **hybrid dual-runtime architecture** tailored to Relate `v1.5.0` (verified empirically in [`RELATE_GROUND_TRUTH.md`](RELATE_GROUND_TRUTH.md)):

1. **Persistent Single-File `.rl` Cartridges (`@relate/relate@1.5.0`):**
   - Each surgery compiles into a self-contained `.rl` bundle (`cartridges/{038,007,008,038-4min}/scene.rl`), versioned alongside the code, opened natively in Node.js (`Database.open(path, { readOnly: true })`) and served over stdio MCP (`relate serve --database cartridges/<id>/scene.rl --mcp stdio --read-only --query-timeout-secs 30`).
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
- **Public URL:** [https://video2relate.vercel.app](https://video2relate.vercel.app) (zero API keys, instant in-browser `@relate/relate-wasm` hydration + animated 2D OR Spatial Twin)
- **Run locally (0 API keys):**
  ```bash
  npm run dev --workspace=@v2r/web
  ```
  Opens `cartridges/038` immediately in-browser via `@relate/relate-wasm` (`:memory:`), with Swimlane timeline, animated 2D OR Spatial Twin, Query Lab, Causal Chain Replay (standalone + optional local `.mp4` drag-and-drop), Counterfactual What-If & Timing Stress-Test simulator, Multi-Surgery Diff, and Benchmark view.

### Read-Only MCP Server
Configured in [`.mcp.json`](.mcp.json) (`or-038`, `or-007`, `or-008`) — see [`docs/mcp.md`](docs/mcp.md) for copy-paste investigation prompts:
```bash
relate serve --database cartridges/038/scene.rl --mcp stdio --read-only --query-timeout-secs 30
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
| [`registry/mmor-or.yaml`](registry/mmor-or.yaml) | Closed canonical entity & zone registry (`17` entities incl. non-sterile `mako_console`, `4` zones) |
| [`bench/questions.yaml`](bench/questions.yaml) & [`bench/results/`](bench/results/summary.md) | 12 clinically grounded causal benchmark questions on `038` + raw outputs & summary table |

### Compiled Cartridge Metrics (Measured from `manifest.json`, `healing_report.json`, and `q5`)

Clinical P3 resolution disambiguates the non-sterile Mako navigation console (`mako_console`) from the sterile draped robotic arm (`mako_robot`), separates routine circulating duties (back-of-gown ties, aseptic pack presentation, perimeter proximity, pre-drape setup, and post-operative undraping after `37:41`) from physical sterile breaches, and excludes passive `"remains draped"` observations from `reset_ms` — preserving all `:Event` nodes for full provenance and Q2 hybrid search.

| Cartridge | Source Duration | Source `.mp4` | `.rl` Size | Compression | `seed.json` | Windows | Events | Contacts | P5 Fixes (`before -> after`) | Q0 Breaches | Protocol Breaches |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `038` (flagship) | 47m 13s | 264.7 MB | 11.49 MB | 23.04× | 827.1 KB | 63 | 520 | 392 | 25 (`25 -> 0`) | **2** *(02:05 reset-mitigated + 34:13 `BREACH_SUSPECT` contained)* | 0 |
| `007` (nominal #1) | 62m 29s | 334.6 MB | 10.03 MB | 33.35× | 717.7 KB | 83 | 454 | 339 | 4 (`4 -> 0`) | **0** | 0 |
| `008` (nominal #2) | 60m 49s | 329.2 MB | 10.34 MB | 31.84× | 741.3 KB | 81 | 468 | 382 | 0 (`0 -> 0`) | **0** | 0 |
| `038-4min` (clip) | 4m 00s | 28.8 MB | 1.13 MB | 25.53× | 111.3 KB | 5 | 49 | 31 | 1 (`1 -> 0`) | **2** | 2 |

---

## 5. Quantitative Benchmark (`038` — 47 min, 12 Questions)

Measured directly via `bench/` ([`bench/results/summary.md`](bench/results/summary.md)) across 12 clinically grounded questions ([`bench/questions.yaml`](bench/questions.yaml)) covering primary breaches (Q0), reset-blocked & contained vs. 4-hop counterfactual blast-radius propagation (Q1), hybrid WRRF retrieval (Q2), temporal negation (Q3), and counterfactual What-If (Q4). To prevent format bias, all runners are scored fairly using **Entity Set F1**, **±15 s temporal tolerance**, and **semantic negation credit** (prose negative answers receive full credit):

| Runner | Questions | Task Accuracy (±15s %) | Entity F1 (%) | Hallucination Rate (%) | p50 Latency (ms) | p95 Latency (ms) | Total Tokens | Query Cost (USD) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `video_llm` *(full 47-min video, `gemini-2.5-flash`)* | 12 | 16.7 | 31.8 | 50.0 | 7526.65 | 20064.61 | 2211768 | $0.6667 |
| `frame_rag` *(MiniLM retrieval + `gemini-2.5-flash` synthesis)* | 12 | 41.7 | 41.7 | 41.7 | 726.11 | 1463.92 | 5783 | $0.0039 |
| `relate_template` *(Cypher 25 on `cartridges/038/scene.rl`)* | 12 | **100.0** | **83.3** | **0.0** | **4.45** | **52.41** | **0** | **$0.0000** |

> *Note on methodology:* `relate_template` queries the pre-compiled `.rl` cartridge (amortized one-time compilation cost over 63 windows; `$0.0000` and `4.45 ms` p50 per query afterward). Its `83.3%` Entity F1 reflects the two Q2 hybrid-search questions where `q2_hybrid.cypher` returns event IDs & timestamps without joining `INVOLVES` entity lists.

---

## 6. Dataset Citation, Disclaimer & AI Tooling Disclosure

- **Dataset Citation:** Surgical videos used for compilation are from **MM-OR** (*Multimodal Operating Room*, Özsoy et al., CVPR 2025, TU Munich). Raw `.mp4` videos and MM-OR ground-truth scene graph JSON annotations are excluded from this repository and were never used to construct or evaluate any `.rl` cartridge.
- **Disclaimer:** Video2Relate is a research and hackathon prototype built for causal graph reasoning demonstrations. **It is not a medical device** and must not be used for clinical decision-making.
- **AI Tooling Disclosure:** Built by a 2-person team using **Claude Code** and **Antigravity** AI coding agents for implementation, verification, and test authoring, alongside `google/gemini-3.5-flash` / `google/gemini-3.5-flash-lite` (via OpenRouter) as the VLM perception backend in the compiler and benchmark baselines.
