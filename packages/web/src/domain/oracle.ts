/**
 * Independent EXHAUSTIVE (DFS over all monotonic trails) reference oracle,
 * used by the random-graph property tests to prove the frontier-pruned WASM
 * propagation exact. Contract parity with Track 0 is tested separately
 * against @v2r/core's oracle + fixtures/toy-or/expected.json. Never used at
 * runtime: the UI always shows WASM results.
 */
import type { SeedContact, SeedEntity, SeedPayload } from "./schema";

export interface VirtualReset {
  entity: string;
  t_ms: number;
}

export interface VirtualBreach {
  event_id: string;
  source: string;
  target: string;
  t_ms: number;
  label?: string;
}

export interface Scenario {
  cut: string[];
  virtual_resets: VirtualReset[];
  /** Optional hypothetical breach origins injected for counterfactual timing stress-tests (0 DB mutation). */
  virtual_breaches?: VirtualBreach[];
}

export const BASELINE: Scenario = { cut: [], virtual_resets: [] };

export interface BreachOrigin {
  event_id: string;
  t_ms: number;
  source: string;
  target: string;
}

export interface Contamination {
  entity: string;
  contaminated_at_ms: number;
  witness_chain: string[];
}

const isSterileAt = (e: SeedEntity | undefined, t: number): boolean =>
  e !== undefined && e.sterile_from_ms !== null && e.sterile_from_ms <= t;

export function oracleQ0(seed: SeedPayload, sc: Scenario = BASELINE): BreachOrigin[] {
  const ent = new Map(seed.entities.map((e) => [e.id, e]));
  const out: BreachOrigin[] = [];
  for (const c of seed.contacts) {
    if (sc.cut.includes(c.event_id)) continue;
    for (const [a, b] of [
      [c.from, c.to],
      [c.to, c.from],
    ] as const) {
      if (!isSterileAt(ent.get(a), c.t_ms) && isSterileAt(ent.get(b), c.t_ms)) {
        out.push({ event_id: c.event_id, t_ms: c.t_ms, source: a, target: b });
      }
    }
  }
  return out.sort((x, y) => x.t_ms - y.t_ms || x.event_id.localeCompare(y.event_id));
}

export function oracleQ1(seed: SeedPayload, sc: Scenario = BASELINE, maxDepth = 6): Contamination[] {
  const ent = new Map(seed.entities.map((e) => [e.id, e]));
  const resets = (id: string): number[] => [
    ...(ent.get(id)?.reset_ms ?? []),
    ...sc.virtual_resets.filter((v) => v.entity === id).map((v) => v.t_ms),
  ];
  const adj = new Map<string, { c: SeedContact; other: string }[]>();
  seed.contacts.forEach((c) => {
    adj.set(c.from, [...(adj.get(c.from) ?? []), { c, other: c.to }]);
    adj.set(c.to, [...(adj.get(c.to) ?? []), { c, other: c.from }]);
  });
  const best = new Map<string, { t: number; chain: string[] }>();
  const consider = (id: string, t: number, chain: string[]): void => {
    const cur = best.get(id);
    if (!cur || t < cur.t || (t === cur.t && chain.length < cur.chain.length)) best.set(id, { t, chain });
  };
  for (const o of oracleQ0(seed, sc)) {
    consider(o.target, o.t_ms, [o.event_id]);
    const originContact = o;
    const walk = (node: string, prevT: number, used: Set<SeedContact>, chain: string[]): void => {
      if (used.size >= maxDepth) return;
      for (const { c, other } of adj.get(node) ?? []) {
        if (used.has(c) || sc.cut.includes(c.event_id) || c.event_id === originContact.event_id) continue;
        if (c.t_ms < prevT || c.t_ms < originContact.t_ms) continue;
        if (!isSterileAt(ent.get(other), c.t_ms)) continue;
        if (resets(node).some((rt) => prevT < rt && rt < c.t_ms)) continue;
        const nextChain = [...chain, c.event_id];
        consider(other, c.t_ms, nextChain);
        walk(other, c.t_ms, new Set([...used, c]), nextChain);
      }
    };
    walk(o.target, o.t_ms, new Set(), [o.event_id]);
  }
  return [...best.entries()]
    .map(([entity, v]) => ({ entity, contaminated_at_ms: v.t, witness_chain: v.chain }))
    .sort((a, b) => a.contaminated_at_ms - b.contaminated_at_ms || a.entity.localeCompare(b.entity));
}

export interface ProtocolBreach {
  contaminated: string;
  critical_target: string;
  t_ms: number;
  event_id: string;
}

export function oracleQ3(
  seed: SeedPayload,
  contaminated: { entity: string; t_ms: number }[],
  critical: readonly string[],
  sc: Scenario = BASELINE,
): ProtocolBreach[] {
  const ent = new Map(seed.entities.map((e) => [e.id, e]));
  const out: ProtocolBreach[] = [];
  for (const ce of contaminated) {
    const rs = [
      ...(ent.get(ce.entity)?.reset_ms ?? []),
      ...sc.virtual_resets.filter((v) => v.entity === ce.entity).map((v) => v.t_ms),
    ];
    for (const c of seed.contacts) {
      const other = c.from === ce.entity ? c.to : c.to === ce.entity ? c.from : null;
      if (!other || other === ce.entity || !critical.includes(other) || c.t_ms <= ce.t_ms || sc.cut.includes(c.event_id)) continue;
      if (!isSterileAt(ent.get(other), c.t_ms)) continue;
      if (rs.some((rt) => ce.t_ms < rt && rt < c.t_ms)) continue;
      out.push({ contaminated: ce.entity, critical_target: other, t_ms: c.t_ms, event_id: c.event_id });
    }
  }
  return out.sort((a, b) => a.t_ms - b.t_ms || a.critical_target.localeCompare(b.critical_target) || a.event_id.localeCompare(b.event_id));
}
