import { z } from "zod";
import type { RelateEngine } from "../db/engine";
import { Q5, Q5_EXTRAS } from "../queries/cypher";
import { runCausal } from "./analysis";
import { BASELINE } from "./oracle";
import type { SeedPayload } from "./schema";

/** Canonical queries/q5_signature.cypher row. */
const Q5Row = z.object({
  cartridge_id: z.string(),
  healing_fixes_count: z.number(),
  phases: z.array(z.object({ event_id: z.string(), t_ms: z.number(), description: z.string() })),
  total_resets: z.number(),
  circulator_sterile_boundary_degree: z.number(),
});
const ExtrasRow = z.object({ events: z.number(), contacts: z.number(), healed_events: z.number(), duration_ms: z.number() });

export interface Signature {
  events: number;
  contacts: number;
  phases: number;
  total_resets: number;
  breaches: number;
  first_breach_ms: number | null;
  circulator_sterile_degree: number;
  healing_fixes: number;
  healed_events: number;
  duration_ms: number;
  contaminated: number;
  protocol: number;
  maxHops: number;
  ms: number;
}

/** Canonical Q5 (verbatim) + web extras + Q0/Q1/Q3 aggregates, all from Relate WASM. */
export function signatureOf(engine: RelateEngine, seed: SeedPayload): Signature {
  const r = engine.run(Q5, {});
  const q5 = Q5Row.parse(r.rows[0]);
  const x = engine.run(Q5_EXTRAS, {});
  const extras = ExtrasRow.parse(x.rows[0]);
  const a = runCausal(engine, seed, BASELINE);
  return {
    events: extras.events,
    contacts: extras.contacts,
    phases: q5.phases.length,
    total_resets: q5.total_resets,
    breaches: new Set(a.breaches.map((b) => b.event_id)).size,
    first_breach_ms: a.breaches[0]?.t_ms ?? null,
    circulator_sterile_degree: q5.circulator_sterile_boundary_degree,
    healing_fixes: q5.healing_fixes_count,
    healed_events: extras.healed_events,
    duration_ms: extras.duration_ms,
    contaminated: a.contaminated.length,
    protocol: a.protocol.length,
    maxHops: Math.max(0, ...a.contaminated.map((c) => c.witness_chain.length - 1)),
    ms: r.wallMs + x.wallMs + a.latencyMs.q0 + a.latencyMs.q1 + a.latencyMs.q3,
  };
}
