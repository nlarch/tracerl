/**
 * Runs the causal queries on a hydrated engine and derives view models.
 * Every number shown in the UI comes from these WASM results + live timers.
 */
import { z } from "zod";
import type { RelateEngine } from "../db/engine";
import { CRITICAL_TARGETS, Q3 } from "../queries/cypher";
import type { SeedContact, SeedPayload } from "./schema";
import type { Scenario } from "./oracle";
import { propagate, type Arrival, type BreachRow, type ContaminationRow } from "./propagate";

export type { Arrival, BreachRow, ContaminationRow };

const Q3Row = z.object({
  contaminated: z.string(),
  critical_target: z.string(),
  t_ms: z.number(),
  event_id: z.string(),
});
export type ProtocolRow = z.infer<typeof Q3Row>;

export interface Analysis {
  breaches: BreachRow[];
  contaminated: ContaminationRow[];
  /** Every kept arrival (re-contamination after a reset included), for time-scrubbing views. */
  arrivals: Arrival[];
  protocol: ProtocolRow[];
  hops: number;
  latencyMs: { q0: number; q1: number; q3: number };
}

export function runCausal(engine: RelateEngine, seed: SeedPayload, sc: Scenario): Analysis {
  const p = propagate(engine, seed, sc);
  const q3 = engine.run(Q3, {
    cut: sc.cut,
    critical_targets: [...CRITICAL_TARGETS],
    contaminated: p.states.map((s) => ({ entity: s.entity, t_ms: s.t_ms, until: s.until })),
  });
  const seen = new Set<string>();
  const protocol = z
    .array(Q3Row)
    .parse(q3.rows)
    .filter((r) => {
      const k = `${r.event_id}|${r.contaminated}|${r.critical_target}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  return {
    breaches: p.breaches,
    contaminated: p.contaminated,
    arrivals: p.arrivals,
    protocol,
    hops: p.hops,
    latencyMs: { q0: p.ms.q0, q1: p.ms.q1, q3: q3.wallMs },
  };
}

export interface WhatIfDiff {
  saved: string[];
  breachesPrevented: number;
  protocolPrevented: number;
  ms: number;
}

/** Q4: scenario vs baseline, zero mutation. */
export function diffScenario(baseline: Analysis, scenario: Analysis): WhatIfDiff {
  const scen = new Set(scenario.contaminated.map((c) => c.entity));
  const pk = (r: ProtocolRow): string => `${r.event_id}|${r.critical_target}`;
  const scenP = new Set(scenario.protocol.map(pk));
  const scenB = new Set(scenario.breaches.map((b) => b.event_id));
  return {
    saved: baseline.contaminated.map((c) => c.entity).filter((e) => !scen.has(e)),
    breachesPrevented: new Set(
      baseline.breaches.map((b) => b.event_id).filter((e) => !scenB.has(e)),
    ).size,
    protocolPrevented: new Set(baseline.protocol.map(pk).filter((k) => !scenP.has(k))).size,
    ms: scenario.latencyMs.q0 + scenario.latencyMs.q1 + scenario.latencyMs.q3,
  };
}

export type EdgeState =
  "sterile" | "nonsterile" | "breach" | "propagation" | "protocol" | "saved" | "cut";

export const EDGE_STYLE: Record<EdgeState, { color: string; label: string }> = {
  sterile: { color: "#059669", label: "Sterile" },
  nonsterile: { color: "#94a3b8", label: "Non-sterile" },
  breach: { color: "#dc2626", label: "Breach" },
  propagation: { color: "#d97706", label: "Propagation" },
  protocol: { color: "#b91c1c", label: "Critical (Q3)" },
  saved: { color: "#059669", label: "Saved (What-If)" },
  cut: { color: "#94a3b8", label: "Cut" },
};

export function chainEventIds(a: Analysis): Set<string> {
  return new Set(a.contaminated.flatMap((c) => c.witness_chain));
}

export function classifyContacts(
  seed: SeedPayload,
  baseline: Analysis,
  scenario: Analysis | null,
  sc: Scenario | null,
): Map<SeedContact, EdgeState> {
  const ent = new Map(seed.entities.map((e) => [e.id, e]));
  const sterileAt = (id: string, t: number): boolean => {
    const e = ent.get(id);
    return e !== undefined && e.sterile_from_ms !== null && e.sterile_from_ms <= t;
  };
  const breachIds = new Set(baseline.breaches.map((b) => b.event_id));
  const chainIds = chainEventIds(baseline);
  const scenChain = scenario ? chainEventIds(scenario) : null;
  const scenBreach = scenario ? new Set(scenario.breaches.map((b) => b.event_id)) : null;
  const protocolIds = new Set(baseline.protocol.map((p) => p.event_id));
  const scenProtocol = scenario ? new Set(scenario.protocol.map((p) => p.event_id)) : null;
  const hasVirtualBreach = (sc?.virtual_breaches?.length ?? 0) > 0;
  const out = new Map<SeedContact, EdgeState>();
  for (const c of seed.contacts) {
    let s: EdgeState;
    if (sc?.cut.includes(c.event_id)) s = "cut";
    else if (breachIds.has(c.event_id))
      s = scenBreach && !scenBreach.has(c.event_id) ? "saved" : "breach";
    else if (chainIds.has(c.event_id))
      s = scenChain && !scenChain.has(c.event_id) ? "saved" : "propagation";
    else if (hasVirtualBreach && scenChain?.has(c.event_id)) s = "propagation";
    else if (protocolIds.has(c.event_id))
      s = scenProtocol && !scenProtocol.has(c.event_id) ? "saved" : "protocol";
    else if (hasVirtualBreach && scenProtocol?.has(c.event_id)) s = "protocol";
    else if (!sterileAt(c.from, c.t_ms) || !sterileAt(c.to, c.t_ms)) s = "nonsterile";
    else s = "sterile";
    out.set(c, s);
  }
  return out;
}
