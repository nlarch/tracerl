# Video2Relate — Unified Technical Specification (`SPEC.md`)

> **Authority:** Single source of truth for all coding agents (Claude Code & Antigravity). Read alongside `AGENTS.md`, `TASKS.md`, and `RELATE_GROUND_TRUTH.md`.
> **Rule:** Never invent Relate v1.5.0 APIs, CLI flags, or Cypher syntax outside `RELATE_GROUND_TRUTH.md`. Every published metric (size, latency, tokens, accuracy) must be measured by a repo script. Code, identifiers, UI, and README are in English.

---

## 1. Objective & 80/20 Scope

Compile long multi-camera operational videos (47–62 min robotic orthopedic surgeries from **MM-OR**, CVPR 2025) into standalone, offline **spatio-temporal causal graph cartridges (`.rl`)** queried via Cypher 25 across three runtimes (**Node CLI**, **In-Browser WASM**, **Read-Only MCP**), with every answer grounded in exact video timestamps.

| Priority | Deliverable | Measurable Acceptance Gate |
|---|---|---|
| **P0 (Mandatory)** | Monorepo + `packages/core` + `fixtures/toy-or` + `make check` | `make check` exits `0` offline (0 network calls, 0 API keys) |
| **P0 (Mandatory)** | Compiler P0–P4 (`ffmpeg` -> VLM -> cache -> canonical `graph.json` -> `.rl` + `.seed.json`) | `cartridges/038/scene.rl` (+ `007`, `008`) compiled from raw `.mp4` and pass `video2relate verify` |
| **P0 (Mandatory)** | Core Cypher 25 queries (Q0–Q5) strictly time-monotonic (`t1 <= t2`) | Parity test passes: `Node (.rl) === WASM (seed.json) === TS Oracle` |
| **P0 (Mandatory)** | Static Web App WASM (instant no-video mode, Swimlane view, Query Lab, Replay without video) | Opens on `038` in < 30s on clean browser, 0 API keys, 0 console errors |
| **P0 (Mandatory)** | Submission package (`README.md` 4 required sections, topic `relate`, AI disclosure, 90–110s video, clean-room `/tmp` clone) | `make demo` succeeds in `/tmp` with 0 API keys and `git ls-files '*.mp4'` is empty |
| **P1 (Podium)** | Graph-Guided Self-Healing (P5) with `healing_report.json` (anomalies before/after) | Measurable anomaly reduction logged in `cartridges/*/healing_report.json` |
| **P1 (Podium)** | Local `.mp4` drag-and-drop Causal Chain Replay + What-If (Q4) + Multi-Surgery Diff (Q5) | Playwright E2E green; What-If updates saved count without mutating DB |
| **P1 (Podium)** | Read-only MCP config (`.mcp.json`) + `docs/mcp.md` | `relate serve --mcp stdio --read-only` verified on `038/scene.rl` |
| **P1 (Podium)** | Quantitative Benchmark on `038` (47 min): Video-LLM vs Frame-RAG vs Relate | 18 frozen human-annotated questions, raw results + summary table committed |
| **P2 (Cut First)** | Non-OR videos (assembly/cafeteria), free-text browser embedding download, Cytoscape network view, MCP benchmark runner C2 | Only built if all P0 + P1 gates are green before J3 22:00 |

### Non-Negotiable Red Lines
1. **Zero `.mp4` or extracted MM-OR frames committed to Git** (size > 100 MB + TU Munich academic license).
2. **Zero usage of MM-OR ground-truth scene graph annotations** (neither for compilation nor for benchmark ground truth).
3. **Zero API keys required** to open the Web App, run `make check`, run `make demo`, query `.rl` files, rebuild via `build --from-cache`, or connect MCP.
4. **Zero backward-in-time causal paths** (`t1 <= t2` invariant enforced in Cypher and verified by TS oracle).
5. **Keep `STRATEGY_STORYTELLING.md` out of the public Git repo** (listed in `.gitignore`).

---

## 2. Verified Relate v1.5.0 Constraints

* **CLI:** `Relate v1.5.0` (`darwin/arm64`, `/Users/nico/.local/bin/relate`).
* **Node SDK:** `@relate/relate@1.5.0` (Node >= 18) — opens `.rl` via `Database.open(path, { readOnly: true })`. Never keep concurrent write handles open on the same `.rl`.
* **WASM SDK:** `@relate/relate-wasm@1.5.0` — **cannot open `.rl` or Parquet**; supports `:memory:` (main thread) or `opfs://` (Dedicated Web Worker). Web App hydrates `new RelateDb()` (`:memory:`) from `scene.seed.json`.
* **Cypher 25 Only:** Never emit `CYPHER 5` headers.
* **Portable Hybrid Search:** **BANNED:** `COMBINE (... USING WRRF)`. **REQUIRED:** Two `CALL () { MATCH ... SEARCH ... }` subqueries merged via WRRF (`k = 60`).
* **Read-Only MCP:** Always launch with `relate serve --database <path.rl> --mcp stdio --read-only` (no write lock; exposes `read_cypher` + `get_schema`).
* **J0 Spikes Gate:** Unknowns U1–U8 (exact `SEARCH` syntax, WASM index support, path predicate perf on 5k edges, `DATETIME` in WASM, COOP/COEP headers, multi-MCP instances) are verified in Track 0 and locked into `RELATE_GROUND_TRUTH.md`.

---

## 3. Repository Layout & Tech Stack

**Stack:** Strict TypeScript monorepo (`Node >= 20`, `npm`/`pnpm` workspaces, `Zod` for all contracts, `Vitest`, `ESLint`, `Prettier`, `Vite + React 19 + Tailwind`, `@huggingface/transformers` with `Xenova/all-MiniLM-L6-v2` 384-dim local embeddings, `@google/genai` behind `PerceptionProvider`).

```text
video2relate/
├── AGENTS.md                     # Symlinked to CLAUDE.md
├── SPEC.md
├── TASKS.md
├── DISPATCH_DUO.md               # Gitignored or local ops guide
├── RELATE_GROUND_TRUTH.md        # Generated/verified by J0 spikes
├── README.md                     # English, 4 mandatory Relate sections
├── Makefile                      # make check | test | demo | bench
├── .mcp.json                     # Read-only MCP servers (038, 007, 008)
├── docs/
│   ├── decisions.md
│   └── mcp.md
├── registry/
│   └── mmor-or.yaml              # Closed canonical entity registry (shared across 038/007/008)
├── queries/                      # Shared parameterized Cypher 25 files (CLI = WASM = Bench)
│   ├── q0_breaches.cypher
│   ├── q1_propagation.cypher
│   ├── q2_hybrid.cypher
│   ├── q3_protocol_breach.cypher
│   ├── q4_whatif.cypher
│   ├── q5_signature.cypher
│   ├── anomalies/                # Self-healing Cypher audits
│   └── params.json
├── fixtures/
│   └── toy-or/                   # Hand-crafted deterministic fixture + expected answers
├── packages/
│   ├── core/                     # Zod schemas, registry loader, sterility rules, TS oracle, .rl & seed.json serializers, local MiniLM embedder
│   ├── compiler/                 # CLI `video2relate` (P0 ffmpeg -> P1 chunks -> P2 VLM + cache -> P3 merge -> P4 ingest -> P5 heal -> P6 export)
│   └── web/                      # Vite + React + @relate/relate-wasm (Swimlane P0, QueryLab, Replay, What-If, Diff)
├── bench/
│   ├── questions.yaml            # 18 frozen human-verified questions (committed before first run)
│   ├── runners/                  # video-llm, frame-rag, relate-template
│   └── results/                  # raw/ + summary.md
├── cache/{038,007,008}/vlm/      # Committed raw VLM JSON responses (enables keyless `build --from-cache`)
└── cartridges/{038,007,008}/     # Committed scene.rl, scene.seed.json, manifest.json, healing_report.json
```

---

## 4. Dual-Layer Graph Schema & Sterility Semantics

**Core Principle:** One canonical `graph.json` (Zod-validated) -> serialized deterministically into both `scene.rl` and `scene.seed.json` by the exact same ingestion module (`packages/core/src/db/`).

### Nodes
* `:Cartridge` — `id`, `video_file` (basename only), `video_sha256`, `duration_ms`, `fps`, `compiler_version`, `vlm_model`, `prompt_hash`, `registry_version`, `compiled_at`, `healing_fixes_count`.
* `:Entity` (+ sub-label `:Actor` | `:Equipment` | `:Instrument`) — `id` (strictly from `registry/mmor-or.yaml`), `kind`, `role`, `visual_signature`, `sterile_field` (bool), `sterile_from_ms` (int | null), `reset_ms` (sorted `LIST<INTEGER>`).
* `:Zone` — `id`, `sterile` (bool).
* `:Event` — `id`, `type` (closed enum: `CONTACT | HANDOVER | PICKUP | PLACE | DRAPE | REPLACE | STERILIZE | REGLOVE | REGOWN | ENTER_ZONE | EXIT_ZONE | BREACH_SUSPECT | PHASE`), `t_ms` (int, source of truth), `at` (`DATETIME` anchored at `2000-01-01T00:00:00Z + t_ms`), `seq` (int tie-breaker), `camera` (`A | B | AB`), `description` (string), `confidence` (float 0..1), `embedding` (384-dim normalized float list), `source` (`vlm | healed | derived`).
* `:Window` — `id`, `t_start_ms`, `t_end_ms`, `caption`.
* `:Correction` — `id`, `anomaly_type`, `pass`, `before`, `after`, `rationale`.

### Relationships
* `(:Entity)-[:CONTACT {t_ms, event_id, camera, confidence}]->(:Entity)` — materialized for every pair `(actor, target)` and `(target_i, target_j)` on `HANDOVER`; traversed undirected for monotonic propagation.
* `(:Event)-[:INVOLVES {role: 'actor' | 'target'}]->(:Entity)`
* `(:Entity)-[:IN_ZONE {from_ms, to_ms, camera}]->(:Zone)`
* `(:Event)-[:NEXT]->(:Event)` (chronological timeline only — NEVER used for causal reasoning)
* `(:Event)-[:OBSERVED_IN]->(:Window)`
* `(:Correction)-[:FIXED]->(:Event)`

### Sterility Rules (`packages/core/src/sterility.ts`)
1. Entity is in sterile field for `t >= sterile_from_ms` (`0` if `sterile_field: true`, timestamp of its `DRAPE` event if `after_event:DRAPE`, `null` if never sterile).
2. **Breach origin (Q0):** `CONTACT` at `t` between an entity non-sterile at `t` and an entity sterile at `t`.
3. **Propagation (Q1):** Contaminated entity at `t1` contaminates any sterile entity it touches at `t2 >= t1` (non-strict monotonicity due to ±1–2s VLM precision; causal replay starts at `t_ms - 2000`).
4. **Reset:** `REPLACE | STERILIZE | REGLOVE | REGOWN | DRAPE` at `tr` clears contamination on that entity for `t > tr`. All reset timestamps per entity are denormalized into `Entity.reset_ms`.

---

## 5. The Core Cypher 25 Queries (`queries/`)

All queries live in `queries/*.cypher` and are executed identically by CLI, WASM, and Benchmark (validated against `RELATE_GROUND_TRUTH.md` and TS Oracle on `fixtures/toy-or`).

* **Q0 (`q0_breaches.cypher`):** Find `(:Entity)-[c:CONTACT]-(:Entity)` where `a` is non-sterile at `c.t_ms`, `b` is sterile at `c.t_ms`, and `NOT c.event_id IN $cut`.
* **Q1 (`q1_propagation.cypher`):** Multi-hop strictly non-decreasing propagation (`rs[0].t_ms >= $t0`, `rs[i].t_ms <= rs[i+1].t_ms`, depth `1..6`), excluding any intermediate node `nodes(p)[i]` having `rt IN nodes(p)[i].reset_ms` with `rs[i-1].t_ms < rt < rs[i].t_ms`, excluding `$cut` events. Returns `entity`, `min(contaminated_at_ms)`, and `witness_chain` (`[event_id, ...]`).
* **Q2 (`q2_hybrid.cypher`):** Portable WRRF (`k = 60`) via two `CALL () { MATCH (e:Event) SEARCH ... }` subqueries (fulltext + vector), followed by causal expansion. `scene.seed.json` embeds pre-computed 384-dim vectors (`preset_embeddings`) for UI preset queries so browser hybrid search works instantly with 0 model download delay.
* **Q3 (`q3_protocol_breach.cypher`):** Temporal negation — contaminated instrument/entity at `$t_contaminated` contacts `['patient_site', 'surgeon_main', 'surgeon_assist', 'mako_robot']` at `u.t_ms > $t_contaminated` with `none(rt IN x.reset_ms WHERE $t_contaminated < rt AND rt < u.t_ms)`.
* **Q4 (`q4_whatif.cypher`):** Counterfactual simulation with zero DB mutation via parameters `$cut` (removed `event_id`s) and `$virtual_resets` (`[{entity, t_ms}]` merged into `reset_ms` in-query). Returns diff: entities saved, risk events avoided, protocol breaches eliminated.
* **Q5 (`q5_signature.cypher`):** Per-cartridge structural profile (phases, breach count, time-to-first-breach, contaminated entities, protocol breaches, circulator sterile-boundary degree, resets, healing fixes). Application layer diffs `007` vs `008` vs `038`.

---

## 6. Compiler Pipeline (`packages/compiler`)

### CLI Commands
```bash
video2relate compile <video.mp4> --id 038 --registry registry/mmor-or.yaml --out cartridges/038 \
  [--window 60 --overlap 15 --concurrency 6 --max-heal-passes 2]
video2relate build   --from-cache cache/038 --out cartridges/038   # Offline, 0 API keys, deterministic
video2relate verify  cartridges/038                                # All invariants + Node/WASM parity
video2relate query   cartridges/038 <q0|q1|q2|q3|q4|q5> [--param k=v]
video2relate diff    cartridges/007 cartridges/008 cartridges/038
```

### Passes
* **P0 (`ffmpeg` Conditioning):** Input `1920x720` side-by-side -> downscale to `1280x480` at `1 fps`, draw opaque vertical separator (>= 16 px) at center, burn top labels `CAM A: OVERHEAD TABLE & MAKO` (left) and `CAM B: INSTRUMENT TABLE & ROOM` (right) + live global timecode `HH:MM:SS` (`work/` gitignored).
* **P1 (Windowing):** Slice into `60 s` chunks with `15 s` overlap (`stride = 45 s`). ID `<id>-w<NNN>`.
* **P2 (VLM Perception):** Gemini via `PerceptionProvider` (temperature `0`, strict JSON schema validated by Zod, exponential backoff max 3 retries). Prompt passes closed `registry/mmor-or.yaml`, visual uniform cues, rule *"two angles of one room, never duplicate actors"*, and previous window `caption`. Write raw API response to `cache/<id>/vlm/<window_id>.json` **before** parsing (idempotent cache key = hash of segment + prompt + model + registry).
* **P3 (Canonical Resolution & Merge):** Reject unknown IDs (logged in `healing_report.json`); deduplicate overlap events matching `(type, actor, targets)` with `|dt| <= 3000 ms` (keep max confidence, average `t_ms`); materialize `CONTACT`, `IN_ZONE`, `NEXT`; compute `sterile_from_ms` and `reset_ms`; compute local 384-dim MiniLM embeddings. Output canonical `graph.json`.
* **P4 (Staging Ingestion):** Write `graph.json` to staging `.rl` via `@relate/relate`.
* **P5 (Graph-Guided Self-Healing — max 2 passes):** Run Cypher audits on staging `.rl`: (1) Temporal bounds/inversion, (2) Actor ubiquity, (3) Impossible instrument teleportation, (4) Role overpopulation, (5) Low-confidence isolated breach (`confidence < 0.6` without `BREACH_SUSPECT`). Deterministic fixes applied in code; semantic contradictions trigger targeted cached VLM micro-re-perception. Create `:Correction` nodes + `FIXED` edges and export `healing_report.json`.
* **P6 (Final Dual Export):** Output `scene.rl`, `scene.seed.json` (compact float16/base64 embeddings + `preset_embeddings`), `manifest.json`, `healing_report.json`.

---

## 7. Web App WASM (`packages/web`), MCP & Benchmark

* **Deployment:** Static build on Vercel (configurable COOP/COEP headers if required by spike U5).
* **Zero-Friction Boot (< 30s):** Auto-loads `cartridges/038/scene.seed.json`, hydrates `new RelateDb()` (`:memory:`), runs Q0+Q1, highlights primary breach chain immediately with zero setup or API keys.
* **Views:** P0 Causal Swimlane (primary), P0 Query Lab (Q0–Q4 + live Cypher + WASM ms), P0/P1 Causal Chain Replay (standalone cards + local `.mp4` drop), P1 What-If Panel (Q4 without mutation), P1 Cartridge Switcher & Diff (`038` / `007` / `008`), P0 MM-OR citation + non-medical-device banner.
* **MCP (`.mcp.json`):** 3 read-only entries (`or-038`, `or-007`, `or-008`) running `relate serve --database cartridges/<id>/scene.rl --mcp stdio --read-only`.
* **Benchmark (`bench/`):** 18 frozen human-annotated questions on `038` (47m), comparing (A) Raw Video-LLM, (B) Frame-RAG (our own P2 captions), (C1) Relate Templates. Metrics: exact accuracy (%), hallucination rate (%), p50/p95 latency (ms), tokens, USD cost.