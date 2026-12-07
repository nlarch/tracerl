/**
 * Runs the causal queries on a hydrated engine and derives view models.
 * Every number shown in the UI comes from these WASM results + live timers.
 */
import { z } from "zod";
import type { RelateEngine } from "../db/engine";
import { CRITICAL_TARGETS, Q0, Q1, Q3, Q4 } from "../queries/cypher";
import type { SeedContact, SeedPayload } from "./schema";
import type { Scenario } from "./oracle";

const Q0Row = z.object({
  event_id: z.string(),
  t_ms: z.number(),
  source: z.string(),
  target: z.string(),
  camera: z.string(),
  confidence: z.number(),
});
const Q1Row = z.object({
  entity: z.string(),
  labels: z.array(z.string()),
  contaminated_at_ms: z.number(),
  witness_chain: z.array(z.string()),
  witness_path: z.array(z.string()),
  breach_source: z.string(),
});
const Q3Row = z.object({ contaminated: z.string(), critical_target: z.string(), t_ms: z.number(), event_id: z.string() });
const Q4Row = z.object({
  baseline: z.array(z.string()),
  scenario: z.array(z.string()),
  saved: z.array(z.string()),
  baseline_breaches: z.number(),
  scenario_breaches: z.number(),
});

export type BreachRow = z.infer<typeof Q0Row>;
export type ContaminationRow = z.infer<typeof Q1Row>;
export type ProtocolRow = z.infer<typeof Q3Row>;
export type WhatIfRow = z.infer<typeof Q4Row>;

export interface Analysis {
  breaches: BreachRow[];
  contaminated: ContaminationRow[];
  protocol: ProtocolRow[];
  latencyMs: { q0: number; q1: number; q3: number };
}

export function runCausal(engine: RelateEngine, sc: Scenario): Analysis {
  const q0 = engine.run(Q0, { cut: sc.cut });
  const q1 = engine.run(Q1, { cut: sc.cut, virtual_resets: sc.virtual_resets });
  const contaminated = z.array(Q1Row).parse(q1.rows);
  const q3 = engine.run(Q3, {
    cut: sc.cut,
    virtual_resets: sc.virtual_resets,
    critical: [...CRITICAL_TARGETS],
    contaminated: contaminated.map((c) => ({ entity: c.entity, t_ms: c.contaminated_at_ms })),
  });
  return {
    breaches: z.array(Q0Row).parse(q0.rows),
    contaminated,
    protocol: z.array(Q3Row).parse(q3.rows),
    latencyMs: { q0: q0.wallMs, q1: q1.wallMs, q3: q3.wallMs },
  };
}

export function runWhatIf(engine: RelateEngine, sc: Scenario): { row: WhatIfRow; ms: number } {
  const r = engine.run(Q4, { cut: sc.cut, virtual_resets: sc.virtual_resets });
  const row = Q4Row.parse(r.rows[0]);
  return { row, ms: r.wallMs };
}

export type EdgeState = "sterile" | "nonsterile" | "breach" | "propagation" | "saved" | "cut";

export const EDGE_STYLE: Record<EdgeState, { color: string; label: string }> = {
  sterile: { color: "#22c55e", label: "Sterile contact" },
  nonsterile: { color: "#3b82f6", label: "Non-sterile contact" },
  breach: { color: "#ef4444", label: "Breach origin" },
  propagation: { color: "#f59e0b", label: "Contamination propagation" },
  saved: { color: "#2dd4bf", label: "Saved (what-if)" },
  cut: { color: "#64748b", label: "Cut (what-if)" },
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
  const out = new Map<SeedContact, EdgeState>();
  for (const c of seed.contacts) {
    let s: EdgeState;
    if (sc?.cut.includes(c.event_id)) s = "cut";
    else if (breachIds.has(c.event_id)) s = scenBreach && !scenBreach.has(c.event_id) ? "saved" : "breach";
    else if (chainIds.has(c.event_id)) s = scenChain && !scenChain.has(c.event_id) ? "saved" : "propagation";
    else if (!sterileAt(c.from, c.t_ms) || !sterileAt(c.to, c.t_ms)) s = "nonsterile";
    else s = "sterile";
    out.set(c, s);
  }
  return out;
}
