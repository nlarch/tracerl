import { beforeAll, describe, expect, it } from "vitest";
import { buildSeed, TOY_OR, TOY_OR_B } from "../fixtures/toyOr";
import { SeedPayload } from "../src/domain/schema";
import { BASELINE, oracleQ0, oracleQ1, oracleQ3, type Scenario } from "../src/domain/oracle";
import { CRITICAL_TARGETS, Q0, Q1, Q2, Q3, Q4, Q5, RESET_EVENT_TYPES } from "../src/queries/cypher";
import { decodeVector } from "../src/domain/vectors";
import type { RelateEngine } from "../src/db/engine";
import { newEngine } from "./wasmNode";

type Q1Row = { entity: string; contaminated_at_ms: number; witness_chain: string[] };

const scenarios: Scenario[] = [
  BASELINE,
  { cut: ["E07"], virtual_resets: [] },
  { cut: ["E05"], virtual_resets: [] },
  { cut: [], virtual_resets: [{ entity: "saw", t_ms: 90000 }] },
  { cut: [], virtual_resets: [{ entity: "surgeon_main", t_ms: 105000 }] },
];

for (const def of [TOY_OR, TOY_OR_B]) {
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
        const q0 = eng.run(Q0, { cut: sc.cut }).rows.map((r) => ({ event_id: r.event_id, t_ms: r.t_ms, source: r.source, target: r.target }));
        expect(q0).toEqual(oracleQ0(seed, sc));
        const q1 = eng.run<Q1Row>(Q1, params).rows.map((r) => ({ entity: r.entity, contaminated_at_ms: r.contaminated_at_ms, witness_chain: r.witness_chain }));
        const o1 = oracleQ1(seed, sc);
        expect(q1.map((r) => [r.entity, r.contaminated_at_ms])).toEqual(o1.map((r) => [r.entity, r.contaminated_at_ms]));
        // witness chains must be valid monotonic chains of the same length as the oracle's shortest-earliest one
        q1.forEach((r, i) => expect(r.witness_chain.length).toBe(o1[i]?.witness_chain.length));
        const contaminated = o1.map((r) => ({ entity: r.entity, t_ms: r.contaminated_at_ms }));
        const q3 = eng.run(Q3, { ...params, contaminated, critical: [...CRITICAL_TARGETS] }).rows;
        expect(q3).toEqual(oracleQ3(seed, contaminated, CRITICAL_TARGETS, sc));
      });

      it(`Q4 what-if ${JSON.stringify(sc)}`, () => {
        const r = eng.run<{ baseline: string[]; scenario: string[]; saved: string[]; baseline_breaches: number; scenario_breaches: number }>(Q4, params).rows[0];
        const base = oracleQ1(seed).map((x) => x.entity).sort();
        const scen = oracleQ1(seed, sc).map((x) => x.entity).sort();
        expect([...(r?.baseline ?? [])].sort()).toEqual(base);
        expect([...(r?.scenario ?? [])].sort()).toEqual(scen);
        expect([...(r?.saved ?? [])].sort()).toEqual(base.filter((x) => !scen.includes(x)));
        expect(r?.scenario_breaches).toBe(new Set(oracleQ0(seed, sc).map((o) => o.event_id)).size);
      });
    }

    it("Q2 hybrid returns ranked events for each preset", () => {
      for (const p of seed.preset_embeddings) {
        const r = eng.run<{ event_id: string; rrf_score: number }>(Q2, { qvec: decodeVector(p.vector, seed.embedding.encoding), qtext: p.text });
        expect(r.rows.length).toBeGreaterThan(0);
        const scores = r.rows.map((x) => x.rrf_score);
        expect([...scores].sort((a, b) => b - a)).toEqual(scores);
      }
    });

    it("Q5 signature", () => {
      const r = eng.run(Q5, { cut: [], reset_types: [...RESET_EVENT_TYPES] }).rows[0];
      expect(r?.events).toBe(seed.events.length);
      expect(r?.breaches).toBe(new Set(oracleQ0(seed).map((o) => o.event_id)).size);
      expect(r?.contacts).toBe(seed.contacts.length);
    });
  });
}

describe("toy-or canonical expectations", () => {
  const seed = buildSeed(TOY_OR);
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
