import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CanonicalGraphSchema,
  EMBEDDING_DIM,
  cosineSimilarity,
  createMockEmbedder,
  isKnownEntity,
  loadRegistry,
  oracleAllContaminated,
  oracleBreaches,
  oraclePropagation,
  oracleProtocolBreaches,
  oracleSignature,
  oracleWhatIf,
} from "../src/index.js";
import { buildToyOrFixture } from "../../../fixtures/toy-or/generate.js";

const TOY_GRAPH_PATH = resolve(import.meta.dirname, "../../../fixtures/toy-or/graph.json");
const TOY_EXPECTED_PATH = resolve(import.meta.dirname, "../../../fixtures/toy-or/expected.json");
const REGISTRY_PATH = resolve(import.meta.dirname, "../../../registry/mmor-or.yaml");

describe("fixtures/toy-or deterministic validation (T0.5)", () => {
  it("validates graph.json against CanonicalGraphSchema and mmor-or.yaml registry", () => {
    const rawGraph: unknown = JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8"));
    const graph = CanonicalGraphSchema.parse(rawGraph);
    const registry = loadRegistry(REGISTRY_PATH);

    expect(graph.entities).toHaveLength(6);
    expect(graph.events).toHaveLength(16);
    for (const ent of graph.entities) {
      expect(isKnownEntity(registry, ent.id)).toBe(true);
    }
    for (const ev of graph.events) {
      expect(ev.embedding).toHaveLength(EMBEDDING_DIM);
    }
  });

  it("matches oracle outputs === expected.json across Q0-Q5", async () => {
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );
    const expected = JSON.parse(readFileSync(TOY_EXPECTED_PATH, "utf8")) as Record<string, unknown>;

    const q0 = oracleBreaches(graph);
    const q1 = oraclePropagation(graph, { sourceEntity: "mayo_stand", t0: 20_000 });
    const q1All = oracleAllContaminated(graph);

    const embedder = createMockEmbedder();
    const q2Preset = expected["q2_preset_top_match"] as {
      query_text: string;
      top_event_id: string;
    };
    const qVec = await embedder.embed(q2Preset.query_text);
    const topEvent = graph.events
      .map((ev) => ({ id: ev.id, score: cosineSimilarity(qVec, ev.embedding) }))
      .sort((a, b) => b.score - a.score)[0];

    const q3 = oracleProtocolBreaches(graph, { entity: "scalpel", t_contaminated: 40_000 });
    const q4Cut = oracleWhatIf(graph, { cut: ["ev06"] });
    const q4Reset = oracleWhatIf(graph, {
      virtualResets: [{ entity: "scalpel", t_ms: 45_000 }],
    });
    const q5 = oracleSignature(graph);

    expect(q0).toEqual(expected["q0_breaches"]);
    expect(q1).toEqual(expected["q1_propagation_from_mayo_stand"]);
    expect(q1All).toEqual(expected["q1_all_contaminated"]);
    expect(topEvent?.id).toBe(q2Preset.top_event_id);
    expect(q3).toEqual(expected["q3_protocol_breaches_scalpel"]);
    expect(q4Cut).toEqual(expected["q4_whatif_cut_ev06"]);
    expect(q4Reset).toEqual(expected["q4_whatif_virtual_reset_scalpel_45000"]);
    expect(q5).toEqual(expected["q5_signature"]);
  });
});

describe("fixtures/toy-or edge-case regressions (T0.5)", () => {
  it("never propagates backward through t2 < t1 trap (ev04 at 10s vs ev06 breach at 20s)", () => {
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );
    const allContaminated = oracleAllContaminated(graph);
    const contaminatedIds = allContaminated.map((h) => h.entity);
    // patient_site touched mayo_stand at t=10_000 (ev04) and regloved scrub_nurse at t=60_000 (ev13)
    expect(contaminatedIds).not.toContain("patient_site");

    // Cutting ev08 stops propagation at mayo_stand; ev04 (t=10_000 < 20_000) still cannot leak backward
    const cutHop1 = oracleWhatIf(graph, { cut: ["ev08"] });
    expect(cutHop1.counterfactual_contaminated).toEqual(["mayo_stand"]);
    expect(cutHop1.entities_saved).toEqual(["scalpel", "scrub_nurse", "surgeon_main"]);
  });

  it("distinguishes exact-contact virtual reset (t=40_000) from strictly interior reset (t=45_000)", () => {
    const graph = CanonicalGraphSchema.parse(
      JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
    );

    // Virtual reset at exact handover timestamp t=40_000 does NOT clear contamination at t=40_000
    const resetAtHandover = oracleWhatIf(graph, {
      virtualResets: [{ entity: "scalpel", t_ms: 40_000 }],
    });
    expect(resetAtHandover.entities_saved).toEqual([]);
    expect(resetAtHandover.protocol_breaches_prevented).toBe(0);

    // Virtual reset at t=45_000 (40_000 < 45_000 < 50_000) saves surgeon_main and prevents Q3
    const resetBetween = oracleWhatIf(graph, {
      virtualResets: [{ entity: "scalpel", t_ms: 45_000 }],
    });
    expect(resetBetween.entities_saved).toEqual(["surgeon_main"]);
    expect(resetBetween.protocol_breaches_prevented).toBe(1);
  });

  it("regenerates toy-or deterministically byte-for-byte", async () => {
    const diskGraph = readFileSync(TOY_GRAPH_PATH, "utf8");
    const diskExpected = readFileSync(TOY_EXPECTED_PATH, "utf8");
    const generated = await buildToyOrFixture();

    expect(`${JSON.stringify(generated.graph, null, 2)}\n`).toBe(diskGraph);
    expect(`${JSON.stringify(generated.expected, null, 2)}\n`).toBe(diskExpected);
  });
});
