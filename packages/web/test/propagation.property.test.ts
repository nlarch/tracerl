import { describe, expect, it } from "vitest";
import { oracleQ1, type Scenario } from "../src/domain/oracle";
import { propagate } from "../src/domain/propagate";
import type { SeedPayload } from "../src/domain/schema";
import { encodeVector } from "../src/domain/vectors";
import { newEngine } from "./wasmNode";

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed(rng: () => number, nEnt: number, nContacts: number, tMax: number): SeedPayload {
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rng() * xs.length)] as T;
  const step = (): number => Math.floor(rng() * (tMax / 1000)) * 1000; // coarse grid => many equal timestamps
  const entities = Array.from({ length: nEnt }, (_, i) => {
    const r = rng();
    return {
      id: `n${i}`,
      kind: pick(["Actor", "Equipment", "Instrument"] as const),
      role: "x",
      label: `n${i}`,
      sterile_field: r > 0.2,
      sterile_from_ms: r < 0.2 ? null : r < 0.6 ? 0 : step(),
      reset_ms: Array.from({ length: Math.floor(rng() * 3) }, step).sort((a, b) => a - b),
    };
  });
  const contacts = Array.from({ length: nContacts }, (_, i) => {
    const a = Math.floor(rng() * nEnt);
    let b = Math.floor(rng() * nEnt);
    if (b === a) b = (a + 1) % nEnt;
    return { from: `n${a}`, to: `n${b}`, t_ms: step(), event_id: `c${String(i).padStart(4, "0")}`, camera: "A" as const, confidence: 0.9 };
  });
  return {
    format: "v2r-seed",
    version: 1,
    cartridge: { id: "rand", title: "rand", duration_ms: tMax, synthetic: true, healing_fixes_count: 0 },
    embedding: { dim: 4, encoding: "f32-base64", model: "none" },
    entities,
    events: contacts.map((c, i) => ({
      id: c.event_id, type: "CONTACT" as const, t_ms: c.t_ms, seq: i, camera: "A" as const, description: "contact",
      confidence: 0.9, source: "fixture" as const, window_id: null, actor: c.from, targets: [c.to],
      embedding: encodeVector([1, 0, 0, 0], "f32-base64"), healed: false,
    })),
    contacts,
    windows: [],
    preset_embeddings: [],
  };
}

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

describe("dense graph performance (ADR-001 scale: 20 entities, 5,000 contacts)", () => {
  it("propagates in well under 2 s in WASM", () => {
    const rng = mulberry32(7);
    const seed = randomSeed(rng, 20, 5000, 3_000_000);
    const eng = newEngine();
    eng.hydrate(seed);
    const t0 = performance.now();
    const p = propagate(eng, seed, { cut: [], virtual_resets: [] });
    const ms = performance.now() - t0;
    expect(p.breaches.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(2000);
    console.log(`[perf] dense propagation: ${p.breaches.length} origins, ${p.contaminated.length} entities, ${p.hops} hops, ${ms.toFixed(0)} ms`);
  });
});
