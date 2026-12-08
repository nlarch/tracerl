/**
 * Frontier-pruned monotonic propagation driver (ADR-001), with the exact
 * semantics of the canonical queries/q1_propagation.cypher + q4_whatif.cypher:
 *
 *  - one propagation per Q0 breach origin (root = sterile side, t0 = breach t);
 *  - each hop (Q1, executed in Relate WASM) never returns to the root and never
 *    self-hops; contact time non-decreasing; blocked by any reset of the
 *    current holder strictly between arrival and next contact;
 *  - each level keeps the EARLIEST arrival per (root, entity, reset-epoch),
 *    epoch = number of resets strictly before the arrival;
 *  - depth <= 6 hops after the origin.
 * One statement per level for ALL roots keeps each hop O(|E|) on 1-hour graphs.
 */
import { z } from "zod";
import type { RelateEngine } from "../db/engine";
import { Q0, Q1 } from "../queries/cypher";
import type { Scenario } from "./oracle";
import type { SeedPayload } from "./schema";

export const MAX_HOPS = 6;

const Q0Row = z.object({
  event_id: z.string(),
  t_ms: z.number(),
  non_sterile_entity: z.string(),
  sterile_entity: z.string(),
  camera: z.string(),
  confidence: z.number(),
});
const HopRow = z.object({ via: z.string(), entity: z.string(), epoch: z.number(), t_ms: z.number(), event_id: z.string() });

export interface BreachRow {
  event_id: string;
  t_ms: number;
  /** Non-sterile side of the contact. */
  source: string;
  /** Sterile side (propagation root). */
  target: string;
  camera: string;
  confidence: number;
}

export interface Arrival {
  key: string;
  entity: string;
  t_ms: number;
  /** Resets of `entity` strictly before t_ms (canonical `epoch`). */
  epoch: number;
  /** Index of the Q0 breach this propagation started from. */
  breach: number;
  /** Event ids from the breach origin to this arrival. */
  chain: string[];
  /** Entity ids along the chain (origin sterile side first). */
  path: string[];
  breach_source: string;
}

export interface ContaminationRow {
  entity: string;
  contaminated_at_ms: number;
  witness_chain: string[];
  witness_path: string[];
  breach_source: string;
}

export interface PropagationResult {
  breaches: BreachRow[];
  /** Earliest arrival per entity (what the UI and Q1 parity report). */
  contaminated: ContaminationRow[];
  /** Every kept arrival, all levels (re-contamination after a reset included). */
  arrivals: Arrival[];
  /** Earliest arrival per (entity, epoch) across all breaches (the canonical Q4 → Q3 input), with the entity's next reset. */
  states: { entity: string; epoch: number; t_ms: number; until: number | null }[];
  hops: number;
  ms: { q0: number; q1: number };
}

export function propagate(engine: RelateEngine, seed: SeedPayload, sc: Scenario, maxHops = MAX_HOPS): PropagationResult {
  const resets = new Map<string, number[]>();
  for (const e of seed.entities) resets.set(e.id, [...e.reset_ms]);
  for (const v of sc.virtual_resets) resets.set(v.entity, [...(resets.get(v.entity) ?? []), v.t_ms]);
  const epochOf = (id: string, t: number): number => (resets.get(id) ?? []).filter((rt) => rt < t).length;
  /** First reset strictly after t (null = none): a holder at t can pass contamination on up to and including it. */
  const nextReset = (id: string, t: number): number | null => {
    const later = (resets.get(id) ?? []).filter((rt) => rt > t);
    return later.length > 0 ? Math.min(...later) : null;
  };

  const q0 = engine.run(Q0, { cut: sc.cut });
  const breaches: BreachRow[] = [
    ...z
      .array(Q0Row)
      .parse(q0.rows)
      .map((r) => ({ event_id: r.event_id, t_ms: r.t_ms, source: r.non_sterile_entity, target: r.sterile_entity, camera: r.camera, confidence: r.confidence })),
    ...(sc.virtual_breaches ?? [])
      .filter((vb) => !sc.cut.includes(vb.event_id))
      .map((vb) => ({ event_id: vb.event_id, t_ms: vb.t_ms, source: vb.source, target: vb.target, camera: "AB", confidence: 1 })),
  ].sort((a, b) => a.t_ms - b.t_ms || a.event_id.localeCompare(b.event_id));

  const byKey = new Map<string, Arrival>();
  // Exact cross-level dominance inside one root (same excluded root): an arrival
  // (e, t) is redundant when an already kept arrival (e, t') of the same root has
  // t' <= t and no reset of e in (t', t] — it reaches a superset with more hops left.
  const kept = new Map<string, Arrival[]>();
  const resetIn = (id: string, lo: number, hi: number): boolean => (resets.get(id) ?? []).some((rt) => lo < rt && rt <= hi);
  const rootOf = (a: { breach: number }): string => breaches[a.breach]?.target ?? "";
  const tryAdd = (a: Omit<Arrival, "key">): Arrival | null => {
    const rk = `${rootOf(a)}|${a.entity}`;
    const list = kept.get(rk) ?? [];
    if (list.some((o) => o.t_ms <= a.t_ms && !resetIn(a.entity, o.t_ms, a.t_ms))) return null;
    const arr: Arrival = { ...a, key: `${a.breach}:${a.entity}@${a.t_ms}#${byKey.size}` };
    kept.set(rk, [...list, arr]);
    byKey.set(arr.key, arr);
    return arr;
  };

  let frontier: Arrival[] = [];
  breaches.forEach((b, i) => {
    const a = tryAdd({ entity: b.target, t_ms: b.t_ms, epoch: epochOf(b.target, b.t_ms), breach: i, chain: [b.event_id], path: [b.target], breach_source: b.source });
    if (a) frontier.push(a);
  });

  let q1Ms = 0;
  let hops = 0;
  while (frontier.length > 0 && hops < maxHops) {
    hops++;
    // Frontier states sharing (entity, t_ms) share one hop: the per-root
    // "never back to the root" rule only removes rows whose target IS the root.
    const groups = new Map<string, Arrival[]>();
    for (const f of frontier) {
      const gk = `${f.entity}@${f.t_ms}`;
      groups.set(gk, [...(groups.get(gk) ?? []), f]);
    }
    const r = engine.run(Q1, {
      frontier: [...groups.entries()].map(([gk, fs]) => {
        const entity = fs[0]?.entity ?? "";
        const t = fs[0]?.t_ms ?? 0;
        return { key: gk, entity, t_ms: t, until: nextReset(entity, t) };
      }),
      cut: sc.cut,
      virtual_resets: sc.virtual_resets,
    });
    q1Ms += r.wallMs;
    // Rows come ordered by (t_ms, event_id): first seen per (root, entity, epoch) wins, as in the canonical collect/dedupe.
    const seen = new Set<string>();
    const next: Arrival[] = [];
    for (const row of z.array(HopRow).parse(r.rows)) {
      for (const from of groups.get(row.via) ?? []) {
        if (row.entity === rootOf(from)) continue;
        const k = `${rootOf(from)}|${row.entity}|${row.epoch}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const a = tryAdd({
          entity: row.entity,
          t_ms: row.t_ms,
          epoch: row.epoch,
          breach: from.breach,
          chain: [...from.chain, row.event_id],
          path: [...from.path, row.entity],
          breach_source: from.breach_source,
        });
        if (a) next.push(a);
      }
    }
    frontier = next;
  }

  const arrivals = [...byKey.values()];
  const best = new Map<string, Arrival>();
  const stateMap = new Map<string, { entity: string; epoch: number; t_ms: number; until: number | null }>();
  for (const a of arrivals) {
    const cur = best.get(a.entity);
    if (!cur || a.t_ms < cur.t_ms || (a.t_ms === cur.t_ms && a.chain.length < cur.chain.length)) best.set(a.entity, a);
    const sk = `${a.entity}|${a.epoch}`;
    const st = stateMap.get(sk);
    if (!st || a.t_ms < st.t_ms) stateMap.set(sk, { entity: a.entity, epoch: a.epoch, t_ms: a.t_ms, until: nextReset(a.entity, a.t_ms) });
  }
  const contaminated = [...best.values()]
    .map((a) => ({
      entity: a.entity,
      contaminated_at_ms: a.t_ms,
      witness_chain: a.chain,
      witness_path: a.path,
      breach_source: a.breach_source,
    }))
    .sort((x, y) => x.contaminated_at_ms - y.contaminated_at_ms || x.entity.localeCompare(y.entity));
  const states = [...stateMap.values()].sort((x, y) => x.t_ms - y.t_ms || x.entity.localeCompare(y.entity));
  return { breaches, contaminated, arrivals, states, hops, ms: { q0: q0.wallMs, q1: q1Ms } };
}
