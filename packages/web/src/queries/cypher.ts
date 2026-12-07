/**
 * Q0–Q5 Cypher 25 used by the web app.
 *
 * CANONICAL texts are the backend files `queries/q0..q5.cypher` (feat/backend-core),
 * imported verbatim at build time (`?raw`), so the browser can run and display
 * EXACTLY the shared queries. test/canonicalParity.test.ts asserts byte equality
 * and result parity (toy-or, demo fixtures, random graphs, real cartridges).
 *
 *  - Q0, Q2, Q5 run the canonical file verbatim.
 *  - Q1 runs the ADR-001 frontier-pruned hop statement below (perf on dense
 *    1-hour graphs) with the canonical semantics: per breach origin, never back
 *    to the origin, never a self hop, per-level dedupe on (entity, reset-epoch),
 *    depth 6. Parity with q1_propagation.cypher / q4_whatif.cypher is tested.
 *  - Q3 runs the canonical predicates batched over every contaminated state.
 *  - Q4 = Q0 + Q1 + Q3 re-run with `$cut` / `$virtual_resets` (zero mutation);
 *    the canonical q4_whatif.cypher is also shown and runnable in the Query Lab.
 */
import q0Raw from "../../../../queries/q0_breaches.cypher?raw";
import q1Raw from "../../../../queries/q1_propagation.cypher?raw";
import q2Raw from "../../../../queries/q2_hybrid.cypher?raw";
import q3Raw from "../../../../queries/q3_protocol_breach.cypher?raw";
import q4Raw from "../../../../queries/q4_whatif.cypher?raw";
import q5Raw from "../../../../queries/q5_signature.cypher?raw";

export type QueryId = "q0" | "q1" | "q2" | "q3" | "q4" | "q5";

export const CRITICAL_TARGETS = ["patient_site", "surgeon_main", "surgeon_assist", "mako_robot"] as const;
/** SPEC §4 rule 4 reset events (DRAPE included, as in @v2r/core). Used by Q5 counts. */
export const RESET_EVENT_TYPES = ["REPLACE", "STERILIZE", "REGLOVE", "REGOWN", "DRAPE"] as const;

/** The shared backend queries, byte-for-byte. */
export const CANONICAL: Record<QueryId, string> = { q0: q0Raw, q1: q1Raw, q2: q2Raw, q3: q3Raw, q4: q4Raw, q5: q5Raw };

/** Q0 — breach origins (canonical). Params: $cut. Columns: event_id, t_ms, non_sterile_entity, sterile_entity, camera, confidence. */
export const Q0 = CANONICAL.q0;

/**
 * Q1 — ONE frontier hop of monotonic propagation (ADR-001). The driver
 * (src/domain/propagate.ts) seeds `$frontier` with the Q0 origins (sterile side
 * at breach time) and calls this <= 6 times, deduping each level on
 * (origin, entity, reset-epoch) exactly like queries/q1_propagation.cypher.
 * Frontier states are grouped by (entity, t_ms); the canonical "never back to
 * the origin" rule (`e.id <> src.id`) is applied per origin by the driver.
 * `f.until` = the holder's first reset (real or virtual) strictly after f.t_ms:
 * `r.t_ms <= f.until` is exactly the canonical
 * `none(rt IN x.reset_ms + virtual WHERE f.t_ms < rt AND rt < r.t_ms)`.
 * Params: $frontier [{key, entity, t_ms, until}], $cut, $virtual_resets.
 */
export const Q1 = `CYPHER 25
UNWIND $frontier AS f
MATCH (x:Entity {id: f.entity})-[r:CONTACT]-(y:Entity)
WHERE r.t_ms >= f.t_ms
  AND (f.until IS NULL OR r.t_ms <= f.until)
  AND y.id <> x.id
  AND y.sterile_from_ms IS NOT NULL AND r.t_ms >= y.sterile_from_ms
  AND NOT r.event_id IN $cut
WITH f, y, r,
     size([rt IN (y.reset_ms + [vr IN $virtual_resets WHERE vr.entity = y.id | vr.t_ms]) WHERE rt < r.t_ms]) AS epoch
ORDER BY r.t_ms ASC, r.event_id ASC
WITH f, y, epoch, collect(r)[0] AS first
RETURN f.key AS via, y.id AS entity, epoch, first.t_ms AS t_ms, first.event_id AS event_id
ORDER BY t_ms ASC, event_id ASC, via ASC`;

/** Q2 — portable hybrid WRRF (canonical). Params: $qvec (preset embedding), $qtext, $limit. */
export const Q2 = CANONICAL.q2;
export const Q2_LIMIT = 5;

/**
 * Q3 — protocol breach by temporal negation, canonical predicates
 * (queries/q3_protocol_breach.cypher) batched over every contaminated
 * (entity, epoch) state. `ce.until` = first reset (real or virtual) of the
 * entity strictly after ce.t_ms, so `u.t_ms <= ce.until` is exactly the canonical
 * `none(rt IN x.reset_ms + virtual WHERE $t_contaminated < rt AND rt < u.t_ms)`.
 * Params: $contaminated [{entity, t_ms, until}], $critical_targets, $cut.
 */
export const Q3 = `CYPHER 25
UNWIND $contaminated AS ce
MATCH (x:Entity {id: ce.entity})-[u:CONTACT]-(target:Entity)
WHERE target.id IN $critical_targets
  AND target.id <> x.id
  AND u.t_ms > ce.t_ms
  AND (ce.until IS NULL OR u.t_ms <= ce.until)
  AND NOT u.event_id IN $cut
  AND target.sterile_from_ms IS NOT NULL
  AND u.t_ms >= target.sterile_from_ms
RETURN x.id AS contaminated, target.id AS critical_target, u.t_ms AS t_ms, u.event_id AS event_id
ORDER BY t_ms ASC, critical_target ASC, event_id ASC`;

/** Q4 — canonical what-if (verbatim). Params: $cut, $virtual_resets, $critical_targets. */
export const Q4 = CANONICAL.q4;

/** Q5 — canonical signature (verbatim). No params. */
export const Q5 = CANONICAL.q5;

/** Q5 web extras: counts the canonical signature does not return (shown in the Diff tab). */
export const Q5_EXTRAS = `CYPHER 25
CALL () { MATCH (e:Event) RETURN count(e) AS events }
CALL () { MATCH (:Entity)-[c:CONTACT]->(:Entity) RETURN count(c) AS contacts }
CALL () { MATCH (e:Event) WHERE e.healed = true RETURN count(e) AS healed_events }
CALL () { MATCH (k:Cartridge) RETURN k.duration_ms AS duration_ms }
RETURN events, contacts, healed_events, duration_ms`;

export interface QueryMeta {
  id: QueryId;
  title: string;
  subtitle: string;
  cypher: string;
}

export const QUERY_META: Record<QueryId, QueryMeta> = {
  q0: { id: "q0", title: "Q0 · Breach origins", subtitle: "Non-sterile → sterile contacts", cypher: Q0 },
  q1: { id: "q1", title: "Q1 · Propagation", subtitle: "Monotonic hop-by-hop contamination", cypher: Q1 },
  q2: { id: "q2", title: "Q2 · Hybrid search", subtitle: "Vector + full-text WRRF (k=60)", cypher: Q2 },
  q3: { id: "q3", title: "Q3 · Protocol breaches", subtitle: "Critical contact, no reset", cypher: Q3 },
  q4: { id: "q4", title: "Q4 · What-If", subtitle: "Counterfactual, zero mutation", cypher: Q4 },
  q5: { id: "q5", title: "Q5 · Signature", subtitle: "Per-cartridge structural profile", cypher: Q5 },
};
