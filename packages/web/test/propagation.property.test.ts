import { describe, expect, it } from "vitest";
import { oracleQ1, type Scenario } from "../src/domain/oracle";
import { propagate } from "../src/domain/propagate";
import { mulberry32, randomSeed } from "./support/randomSeed";
import { newEngine } from "./wasmNode";

describe("frontier-pruned WASM propagation === exhaustive DFS oracle (random graphs)", () => {
  for (let g = 0; g < 40; g++) {
    it(`graph #${g}`, () => {
      const rng = mulberry32(1000 + g);
      const seed = randomSeed(rng, 6 + (g % 3), 14 + (g % 10), 30000);
      const eng = newEngine();
      eng.hydrate(seed);
      const cutId = seed.contacts[Math.floor(rng() * seed.contacts.length)]?.event_id ?? "";
      const victim = seed.entities[Math.floor(rng() * seed.entities.length)]?.id ?? "";
      const scenarios: Scenario[] = [
        { cut: [], virtual_resets: [] },
        { cut: [cutId], virtual_resets: [] },
        { cut: [], virtual_resets: [{ entity: victim, t_ms: 15000 }] },
      ];
      for (const sc of scenarios) {
        const got = propagate(eng, seed, sc).contaminated.map((r) => [r.entity, r.contaminated_at_ms, r.witness_chain.length]);
        const want = oracleQ1(seed, sc).map((r) => [r.entity, r.contaminated_at_ms, r.witness_chain.length]);
        expect(got).toEqual(want);
      }
      eng.dispose();
    });
  }
});

describe("dense stress graph (ADR-001: 20 entities, 5,000 contacts, ~2.5k breach origins)", () => {
  // Far denser than a real 1-hour surgery (see coreAdapter.test.ts for the realistic
  // 1-hour budget): guards against a combinatorial blow-up, not a UX budget.
  it("stays bounded in WASM", () => {
    const rng = mulberry32(7);
    const seed = randomSeed(rng, 20, 5000, 3_000_000);
    const eng = newEngine();
    eng.hydrate(seed);
    const t0 = performance.now();
    const p = propagate(eng, seed, { cut: [], virtual_resets: [] });
    const ms = performance.now() - t0;
    expect(p.breaches.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(10_000);
    console.log(`[perf] dense propagation: ${p.breaches.length} origins, ${p.contaminated.length} entities, ${p.hops} hops, ${ms.toFixed(0)} ms`);
  }, 30_000);
});
