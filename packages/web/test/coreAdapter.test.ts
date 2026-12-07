/**
 * Contract test: the web build consumes the BACKEND seed format natively.
 * `exportSeed` (packages/core/src/db/seedExport.ts) packs event vectors into
 * `embeddings_f16_b64` and drops `event.embedding` from `seed.graph.events`;
 * coreCartridgeToWeb must load it (via core's unpackSeedGraph) without error.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CanonicalGraphSchema, exportSeed } from "@v2r/core";
import { runCausal } from "../src/domain/analysis";
import { BASELINE } from "../src/domain/oracle";
import { decodeVector } from "../src/domain/vectors";
import { coreCartridgeToWeb, graphToWebSeed, mockPresets } from "../scripts/coreAdapter";
import { buildStressCartridge } from "../fixtures/stressOr";
import { newEngine } from "./wasmNode";

const root = resolve(import.meta.dirname, "../../..");
const read = (p: string): unknown => JSON.parse(readFileSync(resolve(root, p), "utf8"));

describe("coreCartridgeToWeb loads exportSeed output (embeddings_f16_b64)", () => {
  it("committed fixtures/toy-or/scene.seed.json + manifest.json", () => {
    const seedRaw = read("fixtures/toy-or/scene.seed.json") as { graph: { events: Record<string, unknown>[] }; embeddings_f16_b64?: string };
    expect(typeof seedRaw.embeddings_f16_b64).toBe("string");
    expect(seedRaw.graph.events.every((e) => !("embedding" in e))).toBe(true);
    // The old adapter parsed seed.graph as a full CanonicalGraph: that is exactly what must NOT be required.
    expect(() => CanonicalGraphSchema.parse(seedRaw.graph)).toThrow();

    const { seed, manifest } = coreCartridgeToWeb(seedRaw, read("fixtures/toy-or/manifest.json"));
    expect(seed.events).toHaveLength(seedRaw.graph.events.length);
    for (const e of seed.events) {
      const v = decodeVector(e.embedding, seed.embedding.encoding);
      expect(v).toHaveLength(384);
      expect(Math.hypot(...v)).toBeGreaterThan(0.9);
    }
    const m = manifest({ seed_bytes: 1, nodes: 1, edges: 1 });
    expect(m.compression_ratio).toBeGreaterThan(0);
    expect(m.artifacts.rl_bytes).toBeGreaterThan(0);
  });

  it("gives the same WASM answers as the raw canonical graph.json", async () => {
    const presets = await mockPresets([{ id: "p", label: "p", query_text: "circulator brushes unsterile sleeve against sterile mayo stand" }]);
    const fromGraph = graphToWebSeed(read("fixtures/toy-or/graph.json"), presets, { synthetic: true });
    const { seed: fromSeed } = coreCartridgeToWeb(read("fixtures/toy-or/scene.seed.json"), read("fixtures/toy-or/manifest.json"));
    const a = newEngine();
    a.hydrate(fromGraph);
    const b = newEngine();
    b.hydrate(fromSeed);
    const ra = runCausal(a, fromGraph, BASELINE);
    const rb = runCausal(b, fromSeed, BASELINE);
    expect(rb.breaches).toEqual(ra.breaches);
    expect(rb.contaminated).toEqual(ra.contaminated);
    expect(rb.protocol).toEqual(ra.protocol);
  });

  it("a fresh exportSeed of graph.json, with a healing_report.json", async () => {
    const graph = CanonicalGraphSchema.parse(read("fixtures/toy-or/graph.json"));
    const target = graph.events[3]?.id ?? "";
    const { seed, manifest } = await exportSeed(graph, { rlSizeBytes: 4096, videoSizeBytes: 4096 * 50 });
    const report = {
      cartridge_id: graph.cartridge.id,
      passes: 1,
      anomalies_before: 3,
      anomalies_after: 1,
      rejected_unknown_ids: [],
      anomalies: [],
      corrections: [{ id: "fix0", anomaly_type: "temporal_inversion", pass: 1, before: { t_ms: 1 }, after: { t_ms: 2 }, rationale: "test", target_event_id: target }],
    };
    const out = coreCartridgeToWeb(JSON.parse(JSON.stringify(seed)), manifest, report);
    expect(out.seed.corrections.map((c) => c.target_event_id)).toEqual([target]);
    expect(out.seed.events.find((e) => e.id === target)?.healed).toBe(true);
    const m = out.manifest({ seed_bytes: 1, nodes: 1, edges: 1 });
    expect(m.compression_ratio).toBe(50);
    expect(m.healing).toEqual({ passes: 1, anomalies_before: 3, anomalies_after: 1, corrections: 1 });
  });
});

describe("1-hour scale (synthetic sim-1h through exportSeed)", () => {
  it("loads, hydrates and runs Q0+Q1+Q3 within the boot budget", async () => {
    const { seed: core, manifest: man, report } = await buildStressCartridge(resolve(root, "registry/mmor-or.yaml"));
    expect(core.embeddings_f16_b64).toBeTypeOf("string");
    const { seed } = coreCartridgeToWeb(JSON.parse(JSON.stringify(core)), man, report);
    expect(seed.events.length).toBeGreaterThan(300);
    expect(seed.cartridge.duration_ms).toBeGreaterThan(47 * 60_000);
    expect(seed.corrections.length).toBeGreaterThan(0);
    const eng = newEngine();
    const t0 = performance.now();
    eng.hydrate(seed);
    const hydrateMs = performance.now() - t0;
    const t1 = performance.now();
    const a = runCausal(eng, seed, BASELINE);
    const analysisMs = performance.now() - t1;
    console.log(`[perf] sim-1h: ${seed.events.length} events, ${seed.contacts.length} contacts, hydrate ${hydrateMs.toFixed(0)} ms, Q0+Q1+Q3 ${analysisMs.toFixed(0)} ms, ${a.breaches.length} breaches, ${a.contaminated.length} contaminated`);
    expect(a.breaches.length).toBeGreaterThan(0);
    expect(a.contaminated.length).toBeGreaterThan(1);
    expect(hydrateMs + analysisMs).toBeLessThan(3000);
  }, 60_000);
});
