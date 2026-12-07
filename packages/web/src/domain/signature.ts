import { z } from "zod";
import type { RelateEngine } from "../db/engine";
import { Q5, RESET_EVENT_TYPES } from "../queries/cypher";
import { runCausal } from "./analysis";
import { BASELINE } from "./oracle";
import type { SeedPayload } from "./schema";

const Q5Row = z.object({
  events: z.number(),
  phases: z.number(),
  resets: z.number(),
  contacts: z.number(),
  breaches: z.number(),
  first_breach_ms: z.number().nullable(),
  circulator_sterile_degree: z.number(),
  healing_fixes: z.number(),
  duration_ms: z.number(),
});

export interface Signature extends z.infer<typeof Q5Row> {
  contaminated: number;
  protocol: number;
  maxHops: number;
  ms: number;
}

/** Q5 structural profile + Q1/Q3 aggregates, all from Relate WASM. */
export function signatureOf(engine: RelateEngine, seed: SeedPayload): Signature {
  const r = engine.run(Q5, { cut: [], reset_types: [...RESET_EVENT_TYPES] });
  const row = Q5Row.parse(r.rows[0]);
  const a = runCausal(engine, seed, BASELINE);
  return {
    ...row,
    contaminated: a.contaminated.length,
    protocol: a.protocol.length,
    maxHops: Math.max(0, ...a.contaminated.map((c) => c.witness_chain.length - 1)),
    ms: r.wallMs + a.latencyMs.q0 + a.latencyMs.q1 + a.latencyMs.q3,
  };
}
