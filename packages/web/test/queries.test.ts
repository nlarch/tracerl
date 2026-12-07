import { beforeAll, describe, expect, it } from "vitest";
import { buildSeed, TOY_CHAIN, TOY_CONTAINED } from "../fixtures/synthetic";
import { SeedPayload } from "../src/domain/schema";
import { BASELINE, oracleQ0, oracleQ1, oracleQ3, type Scenario } from "../src/domain/oracle";
import { CRITICAL_TARGETS, Q0, Q2, Q2_LIMIT, Q3 } from "../src/queries/cypher";
import { signatureOf } from "../src/domain/signature";
import { propagate } from "../src/domain/propagate";
import { diffScenario, runCausal } from "../src/domain/analysis";
import { decodeVector } from "../src/domain/vectors";
import type { RelateEngine } from "../src/db/engine";
import { newEngine } from "./wasmNode";

const scenarios: Scenario[] = [
  BASELINE,
  { cut: ["E07"], virtual_resets: [] },
  { cut: ["E05"], virtual_resets: [] },
  { cut: [], virtual_resets: [{ entity: "saw", t_ms: 90000 }] },
  { cut: [], virtual_resets: [{ entity: "surgeon_main", t_ms: 105000 }] },
];

for (const def of [TOY_CHAIN, TOY_CONTAINED]) {
  describe(`WASM === oracle on ${def.id}`, () => {
    const seed = SeedPayload.parse(buildSeed(def));
    let eng: RelateEngine;
    beforeAll(() => {
      eng = newEngine();
      const rep = eng.hydrate(seed);
      expect(rep.nodes).toBe(1 + seed.entities.length + seed.events.length + seed.windows.length);
    });

    for (const sc of scenarios) {
      const params = { cut: sc.cut, virtual_resets: sc.virtual_resets };
      it(`Q0/Q1/Q3 ${JSON.stringify(sc)}`, () => {
        const q0 = eng.run(Q0, { cut: sc.cut }).rows.map((r) => ({ event_id: r.event_id, t_ms: r.t_ms, source: r.non_sterile_entity, target: r.sterile_entity }));
        expect(q0).toEqual(oracleQ0(seed, sc));
        const p = propagate(eng, seed, sc);
        const o1 = oracleQ1(seed, sc);
        expect(p.contaminated.map((r) => [r.entity, r.contaminated_at_ms])).toEqual(o1.map((r) => [r.entity, r.contaminated_at_ms]));
        p.contaminated.forEach((r, i) => expect(r.witness_chain.length).toBe(o1[i]?.witness_chain.length));
        const contaminated = p.states.map((a) => ({ entity: a.entity, t_ms: a.t_ms, until: a.until }));
        const q3 = eng.run(Q3, { cut: params.cut, contaminated, critical_targets: [...CRITICAL_TARGETS] }).rows;
        expect(q3).toEqual(oracleQ3(seed, contaminated, CRITICAL_TARGETS, sc));
      });

      it(`Q4 what-if ${JSON.stringify(sc)}`, () => {
        const d = diffScenario(runCausal(eng, seed, BASELINE), runCausal(eng, seed, sc));
        const base = oracleQ1(seed).map((x) => x.entity);
        const scen = oracleQ1(seed, sc).map((x) => x.entity);
        expect([...d.saved].sort()).toEqual(base.filter((x) => !scen.includes(x)).sort());
      });
    }

    it("Q2 hybrid returns ranked events for each preset", () => {
      for (const p of seed.preset_embeddings) {
        const r = eng.run<{ event_id: string; rrf_score: number }>(Q2, { qvec: decodeVector(p.vector, seed.embedding.encoding), qtext: p.text, limit: Q2_LIMIT });
        expect(r.rows.length).toBeGreaterThan(0);
        const scores = r.rows.map((x) => x.rrf_score);
        expect([...scores].sort((a, b) => b - a)).toEqual(scores);
      }
    });

    it("Q5 signature", () => {
      const r = signatureOf(eng, seed);
      expect(r.events).toBe(seed.events.length);
      expect(r.breaches).toBe(new Set(oracleQ0(seed).map((o) => o.event_id)).size);
      expect(r.contacts).toBe(seed.contacts.length);
    });
  });
}

describe("toy-chain canonical expectations", () => {
  const seed = buildSeed(TOY_CHAIN);
  it("has exactly one breach, a 3-hop chain, and blocked branches", () => {
    expect(oracleQ0(seed).map((o) => o.event_id)).toEqual(["E05"]);
    const q1 = oracleQ1(seed);
    expect(q1.map((r) => r.entity)).toEqual(["instrument_table", "saw", "surgeon_main", "patient_site"]);
    expect(q1.find((r) => r.entity === "patient_site")?.witness_chain).toEqual(["E05", "E07", "E08", "E09"]);
    expect(q1.some((r) => r.entity === "scrub_nurse")).toBe(false); // backward trap + REGLOVE + STERILIZE
  });
  it("cutting the saw placement saves 3 entities and both protocol breaches", () => {
    const after = oracleQ1(seed, { cut: ["E07"], virtual_resets: [] });
    expect(after.map((r) => r.entity)).toEqual(["instrument_table"]);
  });
});
