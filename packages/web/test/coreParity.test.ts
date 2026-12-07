/**
 * Web WASM pipeline === Track 0 contract: fixtures/toy-or/graph.json hydrated
 * in Relate WASM must reproduce fixtures/toy-or/expected.json and the
 * @v2r/core TS oracle.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CanonicalGraphSchema, oracleAllContaminated, oracleBreaches, oracleWhatIf } from "@v2r/core";
import { diffScenario, runCausal } from "../src/domain/analysis";
import { BASELINE } from "../src/domain/oracle";
import { decodeVector } from "../src/domain/vectors";
import { Q2, Q5, RESET_EVENT_TYPES } from "../src/queries/cypher";
import { graphToWebSeed, mockPresets } from "../scripts/coreAdapter";
import { newEngine } from "./wasmNode";

const root = resolve(import.meta.dirname, "../../..");
const graphRaw: unknown = JSON.parse(readFileSync(resolve(root, "fixtures/toy-or/graph.json"), "utf8"));
const graph = CanonicalGraphSchema.parse(graphRaw);
interface Expected {
  q0_breaches: { event_id: string; t_ms: number; non_sterile_entity: string; sterile_entity: string }[];
  q1_all_contaminated: { entity: string; contaminated_at_ms: number; witness_chain: string[] }[];
  q2_preset_top_match: { query_text: string; top_event_id: string };
  q4_whatif_cut_ev06: { entities_saved: string[]; protocol_breaches_prevented: number; baseline_protocol_breaches: { entity: string; critical_target: string; event_id: string }[] };
  q4_whatif_virtual_reset_scalpel_45000: { entities_saved: string[]; protocol_breaches_prevented: number };
  q5_signature: { total_resets: number; breach_count: number; time_to_first_breach_ms: number; phases: unknown[]; circulator_sterile_boundary_degree: number; contaminated_entities: string[]; protocol_breaches_count: number };
}
const expected = JSON.parse(readFileSync(resolve(root, "fixtures/toy-or/expected.json"), "utf8")) as Expected;

describe("fixtures/toy-or: WASM === expected.json === @v2r/core oracle", async () => {
  const presets = await mockPresets([{ id: "p", label: "p", query_text: expected.q2_preset_top_match.query_text }]);
  const seed = graphToWebSeed(graphRaw, presets, { synthetic: true });
  const eng = newEngine();
  eng.hydrate(seed);
  const base = runCausal(eng, seed, BASELINE);

  it("Q0 breaches", () => {
    expect(base.breaches.map((b) => [b.event_id, b.t_ms, b.source, b.target])).toEqual(
      expected.q0_breaches.map((b) => [b.event_id, b.t_ms, b.non_sterile_entity, b.sterile_entity]),
    );
    expect(base.breaches.map((b) => b.event_id)).toEqual(oracleBreaches(graph).map((b) => b.event_id));
  });

  it("Q1 all contaminated (entity, time, witness chain)", () => {
    const got = base.contaminated.map((c) => ({ entity: c.entity, contaminated_at_ms: c.contaminated_at_ms, witness_chain: c.witness_chain }));
    expect(got).toEqual(expected.q1_all_contaminated);
    expect(got).toEqual(oracleAllContaminated(graph));
  });

  it("Q2 hybrid preset top match", () => {
    const p = seed.preset_embeddings[0];
    if (!p) throw new Error("no preset");
    const r = eng.run<{ event_id: string }>(Q2, { qvec: decodeVector(p.vector, seed.embedding.encoding), qtext: p.text });
    expect(r.rows[0]?.event_id).toBe(expected.q2_preset_top_match.top_event_id);
  });

  it("Q3 protocol breaches", () => {
    expect(base.protocol.map((p) => [p.contaminated, p.critical_target, p.event_id])).toEqual(
      expected.q4_whatif_cut_ev06.baseline_protocol_breaches.map((p) => [p.entity, p.critical_target, p.event_id]),
    );
  });

  it("Q4 what-if: cut ev06", () => {
    const d = diffScenario(base, runCausal(eng, seed, { cut: ["ev06"], virtual_resets: [] }));
    expect([...d.saved].sort()).toEqual(expected.q4_whatif_cut_ev06.entities_saved);
    expect(d.protocolPrevented).toBe(expected.q4_whatif_cut_ev06.protocol_breaches_prevented);
    expect([...d.saved].sort()).toEqual(oracleWhatIf(graph, { cut: ["ev06"] }).entities_saved);
  });

  it("Q4 what-if: virtual reset scalpel @45s", () => {
    const vr = [{ entity: "scalpel", t_ms: 45000 }];
    const d = diffScenario(base, runCausal(eng, seed, { cut: [], virtual_resets: vr }));
    expect([...d.saved].sort()).toEqual(expected.q4_whatif_virtual_reset_scalpel_45000.entities_saved);
    expect(d.protocolPrevented).toBe(expected.q4_whatif_virtual_reset_scalpel_45000.protocol_breaches_prevented);
  });

  it("Q5 signature", () => {
    const r = eng.run<Record<string, number>>(Q5, { cut: [], reset_types: [...RESET_EVENT_TYPES] }).rows[0];
    const s = expected.q5_signature;
    expect(r?.breaches).toBe(s.breach_count);
    expect(r?.first_breach_ms).toBe(s.time_to_first_breach_ms);
    expect(r?.phases).toBe(s.phases.length);
    expect(r?.resets).toBe(s.total_resets);
    expect(r?.circulator_sterile_degree).toBe(s.circulator_sterile_boundary_degree);
    expect(base.contaminated.map((c) => c.entity).sort()).toEqual(s.contaminated_entities);
    expect(base.protocol.length).toBe(s.protocol_breaches_count);
  });
});
