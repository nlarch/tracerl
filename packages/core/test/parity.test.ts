import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Database } from "@relate/relate";
import { RelateDb } from "@relate/relate-wasm";
import { describe, expect, it } from "vitest";
import {
  CanonicalGraphSchema,
  createNodeQueryAdapter,
  createWasmQueryAdapter,
  exportSeed,
  hydrateWasm,
  initRelateWasmNode,
  oracleBreaches,
  oraclePropagation,
  oracleProtocolBreaches,
  oracleSignature,
  oracleWhatIf,
  runQ0Breaches,
  runQ1Propagation,
  runQ2Hybrid,
  runQ3ProtocolBreaches,
  runQ4WhatIf,
  runQ5Signature,
  verifyCartridge,
  writeCartridgeIsolated,
} from "../src/index.js";

const TOY_DIR = resolve(import.meta.dirname, "../../../fixtures/toy-or");
const TOY_GRAPH_PATH = resolve(TOY_DIR, "graph.json");
const TOY_EXPECTED_PATH = resolve(TOY_DIR, "expected.json");
const REGISTRY_PATH = resolve(import.meta.dirname, "../../../registry/mmor-or.yaml");
const QUERIES_DIR = resolve(import.meta.dirname, "../../../queries");

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx] ?? 0;
}

describe("Cypher 25 Node (.rl) === WASM (:memory:) === TS Oracle parity (T1.2)", () => {
  it("matches Q0-Q5 identically across Node, WASM, TS Oracle, and expected.json + profiles p50/p95", async () => {
    await initRelateWasmNode();
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );
    const expected = JSON.parse(readFileSync(TOY_EXPECTED_PATH, "utf8")) as Record<string, unknown>;

    const tmpDir = mkdtempSync(join(tmpdir(), "v2r-parity-"));
    const rlPath = join(tmpDir, "scene.rl");
    const seedPath = join(tmpDir, "scene.seed.json");
    const manifestPath = join(tmpDir, "manifest.json");

    try {
      copyFileSync(TOY_GRAPH_PATH, join(tmpDir, "graph.json"));
      writeCartridgeIsolated(graph, rlPath);
      const rlBytes = statSync(rlPath).size;
      const { seed } = await exportSeed(graph, {
        rlSizeBytes: rlBytes,
        videoSizeBytes: 8_000_000,
        outSeedPath: seedPath,
        outManifestPath: manifestPath,
      });

      const nodeDb = Database.open(rlPath, { readOnly: true });
      const nodeAdapter = createNodeQueryAdapter(nodeDb.connect());

      const wasmDb = new RelateDb();
      hydrateWasm(wasmDb, seed);
      const wasmAdapter = createWasmQueryAdapter(wasmDb);

      // Q0
      expect(runQ0Breaches(nodeAdapter, { queriesDir: QUERIES_DIR }).data).toEqual(
        expected["q0_breaches"],
      );
      expect(runQ0Breaches(wasmAdapter, { queriesDir: QUERIES_DIR }).data).toEqual(
        expected["q0_breaches"],
      );
      expect(oracleBreaches(graph)).toEqual(expected["q0_breaches"]);

      // Q1
      expect(
        runQ1Propagation(nodeAdapter, { src: "mayo_stand", t0: 20_000, queriesDir: QUERIES_DIR })
          .data,
      ).toEqual(expected["q1_propagation_from_mayo_stand"]);
      expect(
        runQ1Propagation(wasmAdapter, { src: "mayo_stand", t0: 20_000, queriesDir: QUERIES_DIR })
          .data,
      ).toEqual(expected["q1_propagation_from_mayo_stand"]);
      expect(oraclePropagation(graph, { sourceEntity: "mayo_stand", t0: 20_000 })).toEqual(
        expected["q1_propagation_from_mayo_stand"],
      );

      // Q2 Portable WRRF Hybrid Search using preset_embeddings[0]
      const preset0 = seed.preset_embeddings[0];
      if (!preset0) throw new Error("missing preset 0");
      const nodeQ2 = runQ2Hybrid(nodeAdapter, {
        qvec: preset0.embedding,
        qtext: preset0.query_text,
        limit: 3,
        queriesDir: QUERIES_DIR,
      }).data;
      const wasmQ2 = runQ2Hybrid(wasmAdapter, {
        qvec: preset0.embedding,
        qtext: preset0.query_text,
        limit: 3,
        queriesDir: QUERIES_DIR,
      }).data;
      const q2Expected = expected["q2_preset_top_match"] as { top_event_id: string };
      expect(nodeQ2[0]?.event_id).toBe(q2Expected.top_event_id);
      expect(wasmQ2[0]?.event_id).toBe(q2Expected.top_event_id);
      expect(nodeQ2.map((r) => r.event_id)).toEqual(wasmQ2.map((r) => r.event_id));

      // Q3
      expect(
        runQ3ProtocolBreaches(nodeAdapter, {
          entity: "scalpel",
          t_contaminated: 40_000,
          queriesDir: QUERIES_DIR,
        }).data,
      ).toEqual(expected["q3_protocol_breaches_scalpel"]);
      expect(
        runQ3ProtocolBreaches(wasmAdapter, {
          entity: "scalpel",
          t_contaminated: 40_000,
          queriesDir: QUERIES_DIR,
        }).data,
      ).toEqual(expected["q3_protocol_breaches_scalpel"]);
      expect(
        oracleProtocolBreaches(graph, { entity: "scalpel", t_contaminated: 40_000 }),
      ).toEqual(expected["q3_protocol_breaches_scalpel"]);

      // Q4 (cut ev06)
      expect(runQ4WhatIf(nodeAdapter, { cut: ["ev06"], queriesDir: QUERIES_DIR }).data).toEqual(
        expected["q4_whatif_cut_ev06"],
      );
      expect(runQ4WhatIf(wasmAdapter, { cut: ["ev06"], queriesDir: QUERIES_DIR }).data).toEqual(
        expected["q4_whatif_cut_ev06"],
      );
      expect(oracleWhatIf(graph, { cut: ["ev06"] })).toEqual(expected["q4_whatif_cut_ev06"]);

      // Q4 (virtual reset on scalpel at 45_000)
      expect(
        runQ4WhatIf(nodeAdapter, {
          virtual_resets: [{ entity: "scalpel", t_ms: 45_000 }],
          queriesDir: QUERIES_DIR,
        }).data,
      ).toEqual(expected["q4_whatif_virtual_reset_scalpel_45000"]);
      expect(
        runQ4WhatIf(wasmAdapter, {
          virtual_resets: [{ entity: "scalpel", t_ms: 45_000 }],
          queriesDir: QUERIES_DIR,
        }).data,
      ).toEqual(expected["q4_whatif_virtual_reset_scalpel_45000"]);

      // Q5
      expect(runQ5Signature(nodeAdapter, { queriesDir: QUERIES_DIR }).data).toEqual(
        expected["q5_signature"],
      );
      expect(runQ5Signature(wasmAdapter, { queriesDir: QUERIES_DIR }).data).toEqual(
        expected["q5_signature"],
      );
      expect(oracleSignature(graph)).toEqual(expected["q5_signature"]);

      // Edge-case regression 1: exact boundary reset at t=40_000 does NOT block in Cypher Q3/Q4
      const exactResetNode = runQ4WhatIf(nodeAdapter, {
        virtual_resets: [{ entity: "scalpel", t_ms: 40_000 }],
        queriesDir: QUERIES_DIR,
      }).data;
      const exactResetWasm = runQ4WhatIf(wasmAdapter, {
        virtual_resets: [{ entity: "scalpel", t_ms: 40_000 }],
        queriesDir: QUERIES_DIR,
      }).data;
      expect(exactResetNode.entities_saved).toEqual([]);
      expect(exactResetWasm.entities_saved).toEqual([]);

      // Edge-case regression 2: non-monotonic trap (ev04 at t=10_000) & REGLOVE (ev10 at 45_000)
      // never leak to patient_site in Cypher Q1 when cutting ev08
      const q1CutNode = runQ1Propagation(nodeAdapter, {
        src: "mayo_stand",
        t0: 20_000,
        cut: ["ev08"],
        queriesDir: QUERIES_DIR,
      }).data;
      const q1CutWasm = runQ1Propagation(wasmAdapter, {
        src: "mayo_stand",
        t0: 20_000,
        cut: ["ev08"],
        queriesDir: QUERIES_DIR,
      }).data;
      expect(q1CutNode).toEqual([]);
      expect(q1CutWasm).toEqual([]);

      // Profile p50 / p95 across 10 iterations for Q0-Q5 on Node & WASM
      const iterations = 10;
      const timings: Record<string, { node: number[]; wasm: number[] }> = {
        Q0: { node: [], wasm: [] },
        Q1: { node: [], wasm: [] },
        Q2: { node: [], wasm: [] },
        Q3: { node: [], wasm: [] },
        Q4: { node: [], wasm: [] },
        Q5: { node: [], wasm: [] },
      };
      for (let i = 0; i < iterations; i++) {
        timings["Q0"]?.node.push(runQ0Breaches(nodeAdapter, { queriesDir: QUERIES_DIR }).elapsedMs);
        timings["Q0"]?.wasm.push(runQ0Breaches(wasmAdapter, { queriesDir: QUERIES_DIR }).elapsedMs);

        timings["Q1"]?.node.push(
          runQ1Propagation(nodeAdapter, { src: "mayo_stand", t0: 20_000, queriesDir: QUERIES_DIR })
            .elapsedMs,
        );
        timings["Q1"]?.wasm.push(
          runQ1Propagation(wasmAdapter, { src: "mayo_stand", t0: 20_000, queriesDir: QUERIES_DIR })
            .elapsedMs,
        );

        timings["Q2"]?.node.push(
          runQ2Hybrid(nodeAdapter, {
            qvec: preset0.embedding,
            qtext: preset0.query_text,
            limit: 3,
            queriesDir: QUERIES_DIR,
          }).elapsedMs,
        );
        timings["Q2"]?.wasm.push(
          runQ2Hybrid(wasmAdapter, {
            qvec: preset0.embedding,
            qtext: preset0.query_text,
            limit: 3,
            queriesDir: QUERIES_DIR,
          }).elapsedMs,
        );

        timings["Q3"]?.node.push(
          runQ3ProtocolBreaches(nodeAdapter, {
            entity: "scalpel",
            t_contaminated: 40_000,
            queriesDir: QUERIES_DIR,
          }).elapsedMs,
        );
        timings["Q3"]?.wasm.push(
          runQ3ProtocolBreaches(wasmAdapter, {
            entity: "scalpel",
            t_contaminated: 40_000,
            queriesDir: QUERIES_DIR,
          }).elapsedMs,
        );

        timings["Q4"]?.node.push(
          runQ4WhatIf(nodeAdapter, { cut: ["ev06"], queriesDir: QUERIES_DIR }).elapsedMs,
        );
        timings["Q4"]?.wasm.push(
          runQ4WhatIf(wasmAdapter, { cut: ["ev06"], queriesDir: QUERIES_DIR }).elapsedMs,
        );

        timings["Q5"]?.node.push(runQ5Signature(nodeAdapter, { queriesDir: QUERIES_DIR }).elapsedMs);
        timings["Q5"]?.wasm.push(runQ5Signature(wasmAdapter, { queriesDir: QUERIES_DIR }).elapsedMs);
      }

      for (const [q, data] of Object.entries(timings)) {
        const nSorted = [...data.node].sort((a, b) => a - b);
        const wSorted = [...data.wasm].sort((a, b) => a - b);
        const nP50 = percentile(nSorted, 50);
        const nP95 = percentile(nSorted, 95);
        const wP50 = percentile(wSorted, 50);
        const wP95 = percentile(wSorted, 95);
        console.log(
          `[perf ${q}] Node p50=${nP50.toFixed(2)}ms p95=${nP95.toFixed(2)}ms | WASM p50=${wP50.toFixed(2)}ms p95=${wP95.toFixed(2)}ms`,
        );
        expect(nP95).toBeLessThan(1_000);
        expect(wP95).toBeLessThan(2_000);
      }

      wasmDb.free();

      // Verify all 6 invariants pass
      const report = await verifyCartridge({
        cartridgeDir: tmpDir,
        registryPath: REGISTRY_PATH,
        queriesDir: QUERIES_DIR,
      });
      expect(report.passed).toBe(true);
      expect(report.invariants).toHaveLength(6);
      for (const inv of report.invariants) {
        expect(inv.passed).toBe(true);
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("detects corrupted entity registry & chronological inversion in verifyCartridge", async () => {
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );
    const corrupted = CanonicalGraphSchema.parse({
      ...graph,
      entities: [
        ...graph.entities,
        {
          id: "rogue_unregistered_robot",
          kind: "Equipment",
          role: "Rogue",
          visual_signature: "Unknown",
          sterile_field: false,
          sterile_from_ms: null,
          reset_ms: [],
        },
      ],
      events: graph.events.map((ev, idx) =>
        idx === 1 ? { ...ev, t_ms: 999_999 } : ev,
      ),
    });

    const tmpDir = mkdtempSync(join(tmpdir(), "v2r-corrupt-"));
    const rlPath = join(tmpDir, "scene.rl");
    const seedPath = join(tmpDir, "scene.seed.json");
    const manifestPath = join(tmpDir, "manifest.json");
    const graphPath = join(tmpDir, "graph.json");

    try {
      writeFileSync(graphPath, JSON.stringify(corrupted), "utf8");
      writeCartridgeIsolated(corrupted, rlPath);
      const rlBytes = statSync(rlPath).size;
      await exportSeed(corrupted, {
        rlSizeBytes: rlBytes,
        outSeedPath: seedPath,
        outManifestPath: manifestPath,
      });

      const report = await verifyCartridge({
        cartridgeDir: tmpDir,
        registryPath: REGISTRY_PATH,
        queriesDir: QUERIES_DIR,
      });
      expect(report.passed).toBe(false);
      expect(report.invariants.find((i) => i.id === 2)?.passed).toBe(false);
      expect(report.invariants.find((i) => i.id === 3)?.passed).toBe(false);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
