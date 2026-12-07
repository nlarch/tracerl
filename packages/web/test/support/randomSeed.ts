import type { SeedPayload } from "../../src/domain/schema";
import { encodeVector } from "../../src/domain/vectors";

export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed(rng: () => number, nEnt: number, nContacts: number, tMax: number, ids: readonly string[] = []): SeedPayload {
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rng() * xs.length)] as T;
  const step = (): number => Math.floor(rng() * (tMax / 1000)) * 1000; // coarse grid => many equal timestamps
  const entities = Array.from({ length: nEnt }, (_, i) => {
    const r = rng();
    return {
      id: ids[i] ?? `n${i}`,
      kind: pick(["Actor", "Equipment", "Instrument"] as const),
      role: "x",
      label: ids[i] ?? `n${i}`,
      sterile_field: r > 0.2,
      sterile_from_ms: r < 0.2 ? null : r < 0.6 ? 0 : step(),
      reset_ms: Array.from({ length: Math.floor(rng() * 3) }, step).sort((a, b) => a - b),
    };
  });
  const contacts = Array.from({ length: nContacts }, (_, i) => {
    const a = Math.floor(rng() * nEnt);
    let b = Math.floor(rng() * nEnt);
    if (b === a) b = (a + 1) % nEnt;
    return { from: ids[a] ?? `n${a}`, to: ids[b] ?? `n${b}`, t_ms: step(), event_id: `c${String(i).padStart(4, "0")}`, camera: "A" as const, confidence: 0.9 };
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
    corrections: [],
  };
}
