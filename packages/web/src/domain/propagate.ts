/**
 * Frontier-pruned monotonic propagation driver (ADR-001).
 *
 * Q0 gives breach origins; Q1 (one hop, executed in Relate WASM) is applied
 * at most MAX_HOPS times. Between hops we keep only NON-DOMINATED arrivals:
 * arrival (y, t) is dominated by an accepted arrival (y, t') when t' <= t and
 * no reset of y lies in (t', t]. Anything reachable from t is then reachable
 * from t', so pruning is exact while keeping each hop O(|E|).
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
  source: z.string(),
  target: z.string(),
  camera: z.string(),
  confidence: z.number(),
});
const HopRow = z.object({ via: z.string(), entity: z.string(), t_ms: z.number(), event_id: z.string() });

export type BreachRow = z.infer<typeof Q0Row>;

export interface Arrival {
  key: string;
  entity: string;
  t_ms: number;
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
  /** Every non-dominated arrival (re-contamination after a reset included). */
  arrivals: Arrival[];
  hops: number;
  ms: { q0: number; q1: number };
}

export function propagate(engine: RelateEngine, seed: SeedPayload, sc: Scenario, maxHops = MAX_HOPS): PropagationResult {
  const resets = new Map<string, number[]>();
  for (const e of seed.entities) resets.set(e.id, [...e.reset_ms]);
  for (const v of sc.virtual_resets) resets.set(v.entity, [...(resets.get(v.entity) ?? []), v.t_ms]);
  const resetIn = (id: string, lo: number, hi: number): boolean => (resets.get(id) ?? []).some((rt) => lo < rt && rt <= hi);

  const q0 = engine.run(Q0, { cut: sc.cut });
  const breaches = z.array(Q0Row).parse(q0.rows);

  const accepted = new Map<string, Arrival[]>();
  const byKey = new Map<string, Arrival>();
  const tryAccept = (a: Omit<Arrival, "key">): Arrival | null => {
    const list = accepted.get(a.entity) ?? [];
    if (list.some((o) => o.t_ms <= a.t_ms && !resetIn(a.entity, o.t_ms, a.t_ms))) return null;
    const arr: Arrival = { ...a, key: `${a.entity}@${a.t_ms}#${byKey.size}` };
    accepted.set(a.entity, [...list, arr]);
    byKey.set(arr.key, arr);
    return arr;
  };

  let frontier: Arrival[] = [];
  for (const b of breaches) {
    const a = tryAccept({ entity: b.target, t_ms: b.t_ms, chain: [b.event_id], path: [b.target], breach_source: b.source });
    if (a) frontier.push(a);
  }

  let q1Ms = 0;
  let hops = 0;
  while (frontier.length > 0 && hops < maxHops) {
    hops++;
    const r = engine.run(Q1, {
      frontier: frontier.map((f) => ({ entity: f.entity, t_ms: f.t_ms, key: f.key })),
      cut: sc.cut,
      virtual_resets: sc.virtual_resets,
    });
    q1Ms += r.wallMs;
    const rows = z.array(HopRow).parse(r.rows);
    const next: Arrival[] = [];
    for (const row of rows) {
      const from = byKey.get(row.via);
      if (!from) continue;
      const a = tryAccept({
        entity: row.entity,
        t_ms: row.t_ms,
        chain: [...from.chain, row.event_id],
        path: [...from.path, row.entity],
        breach_source: from.breach_source,
      });
      if (a) next.push(a);
    }
    frontier = next;
  }

  const arrivals = [...byKey.values()];
  const best = new Map<string, Arrival>();
  for (const a of arrivals) {
    const cur = best.get(a.entity);
    if (!cur || a.t_ms < cur.t_ms || (a.t_ms === cur.t_ms && a.chain.length < cur.chain.length)) best.set(a.entity, a);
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
  return { breaches, contaminated, arrivals, hops, ms: { q0: q0.wallMs, q1: q1Ms } };
}
