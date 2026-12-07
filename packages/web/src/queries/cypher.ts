/**
 * Q0–Q5 Cypher 25 — LOCAL ADAPTER.
 *
 * The canonical files will live in `queries/*.cypher` (owned by
 * feat/backend-core, T1.2). Until they land on `main`, the web app runs these
 * equivalents, written ONLY with syntax verified in RELATE_GROUND_TRUTH.md
 * (CYPHER 25 preamble, SEARCH clause, portable WRRF via two CALL () subqueries)
 * and checked against the TS oracle in test/queries.test.ts.
 *
 * Semantics (SPEC.md §4):
 *  - Breach origin (Q0): CONTACT at t between an entity non-sterile at t and
 *    an entity sterile at t.
 *  - Propagation (Q1): from each origin's sterile side, along CONTACT edges
 *    with non-decreasing t_ms, through entities sterile at contact time,
 *    blocked by any reset strictly between the arrival and the next hop.
 *  - Counterfactuals: `$cut` removes contact events, `$virtual_resets`
 *    (`[{entity, t_ms}]`) is merged into reset_ms in-query. No DB mutation.
 */

export type QueryId = "q0" | "q1" | "q2" | "q3" | "q4" | "q5";

export const CRITICAL_TARGETS = ["patient_site", "surgeon_main", "surgeon_assist", "mako_robot"] as const;
/** SPEC §4 rule 4 reset events (DRAPE included, as in @v2r/core). Used by Q5 counts. */
export const RESET_EVENT_TYPES = ["REPLACE", "STERILIZE", "REGLOVE", "REGOWN", "DRAPE"] as const;

/** Breach predicate shared by Q0, Q1, Q4, Q5 (a = non-sterile side, b = sterile side). */
const BREACH_WHERE = `NOT c.event_id IN $cut
  AND (a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms)
  AND b.sterile_from_ms IS NOT NULL AND b.sterile_from_ms <= c.t_ms`;

/** Q0 — breach origins. Params: $cut. */
export const Q0 = `CYPHER 25
MATCH (a:Entity)-[c:CONTACT]-(b:Entity)
WHERE ${BREACH_WHERE}
RETURN c.event_id AS event_id, c.t_ms AS t_ms, a.id AS source, b.id AS target,
       c.camera AS camera, c.confidence AS confidence
ORDER BY t_ms ASC, event_id ASC`;

/**
 * Q1 — ONE frontier hop of monotonic propagation (ADR-001: frontier-pruned,
 * hop-by-hop; naive `[:CONTACT*1..N]` explodes on dense real graphs).
 * The driver (src/domain/propagate.ts) seeds `$frontier` with Q0 origins and
 * calls this ≤ 6 times, keeping only non-dominated arrivals.
 * For each frontier state (entity reached at t_ms) returns the EARLIEST
 * contact into each neighbour per neighbour reset-epoch — exact, because a
 * later arrival in the same epoch can never reach anything the earlier one
 * cannot. Params: $frontier [{entity, t_ms, key}], $cut, $virtual_resets.
 */
export const Q1 = `CYPHER 25
UNWIND $frontier AS f
MATCH (x:Entity {id: f.entity})-[r:CONTACT]-(y:Entity)
WHERE r.t_ms >= f.t_ms
  AND NOT r.event_id IN $cut
  AND y.sterile_from_ms IS NOT NULL AND y.sterile_from_ms <= r.t_ms
  AND none(rt IN (x.reset_ms + [v IN $virtual_resets WHERE v.entity = x.id | v.t_ms])
           WHERE f.t_ms < rt AND rt < r.t_ms)
WITH f, y, r,
     size([rt IN (y.reset_ms + [v IN $virtual_resets WHERE v.entity = y.id | v.t_ms]) WHERE rt < r.t_ms]) AS epoch
ORDER BY r.t_ms ASC, r.event_id ASC
WITH f, y, epoch, collect(r)[0] AS first
RETURN f.key AS via, y.id AS entity, first.t_ms AS t_ms, first.event_id AS event_id
ORDER BY t_ms ASC, entity ASC`;

/**
 * Q2 — portable hybrid WRRF (k = 60, 0.6 vector / 0.4 full-text) over Event
 * descriptions, then causal expansion to involved entities.
 * Params: $qvec (preset embedding), $qtext.
 */
export const Q2 = `CYPHER 25
CALL () {
  MATCH (e:Event)
  SEARCH e IN (VECTOR INDEX event_vec FOR $qvec LIMIT 8)
  SCORE AS vscore
  RETURN collect(e) AS vnodes
}
CALL () {
  MATCH (e:Event)
  SEARCH e IN (FULLTEXT INDEX event_ft FOR $qtext LIMIT 8)
  SCORE AS fscore
  RETURN collect(e) AS fnodes
}
UNWIND (vnodes + fnodes) AS e
WITH DISTINCT e, vnodes, fnodes
WITH e,
     coalesce([i IN range(0, size(vnodes) - 1) WHERE vnodes[i] = e | 0.6 / (60.0 + i + 1)][0], 0.0) AS v_rrf,
     coalesce([i IN range(0, size(fnodes) - 1) WHERE fnodes[i] = e | 0.4 / (60.0 + i + 1)][0], 0.0) AS f_rrf
WITH e, (v_rrf + f_rrf) AS rrf_score
ORDER BY rrf_score DESC
LIMIT 5
OPTIONAL MATCH (e)-[:INVOLVES]->(x:Entity)
WITH e, rrf_score, collect(x.id) AS entities
RETURN e.id AS event_id, e.t_ms AS t_ms, e.type AS type, e.camera AS camera,
       e.description AS description, rrf_score, entities
ORDER BY rrf_score DESC`;

/**
 * Q3 — protocol breach by temporal negation: a contaminated entity touches a
 * critical target after contamination with NO reset in between.
 * Params: $contaminated ([{entity, t_ms}] from Q1), $critical, $cut, $virtual_resets.
 */
export const Q3 = `CYPHER 25
UNWIND $contaminated AS ce
MATCH (x:Entity {id: ce.entity})-[u:CONTACT]-(y:Entity)
WHERE y.id IN $critical AND u.t_ms > ce.t_ms AND NOT u.event_id IN $cut
  AND none(rt IN (x.reset_ms + [v IN $virtual_resets WHERE v.entity = x.id | v.t_ms])
           WHERE ce.t_ms < rt AND rt < u.t_ms)
RETURN x.id AS contaminated, y.id AS critical_target, u.t_ms AS t_ms, u.event_id AS event_id
ORDER BY t_ms ASC, event_id ASC`;

/**
 * Q4 — counterfactual What-If. Same Cypher as Q0 + Q1 + Q3, re-run with
 * `$cut` (removed contact event ids) and `$virtual_resets` ([{entity, t_ms}],
 * merged into reset_ms IN-QUERY). Zero DB mutation; the app diffs the
 * scenario against the cached baseline (src/domain/analysis.ts).
 */
export const Q4 = Q1;

/** Q5 — structural signature of one cartridge (diffed across cartridges in the app). */
export const Q5 = `CYPHER 25
CALL () { MATCH (e:Event) RETURN count(e) AS events }
CALL () { MATCH (e:Event) WHERE e.type = 'PHASE' RETURN count(e) AS phases }
CALL () { MATCH (e:Event) WHERE e.type IN $reset_types RETURN count(e) AS resets }
CALL () { MATCH (:Entity)-[c:CONTACT]->(:Entity) RETURN count(c) AS contacts }
CALL () {
  OPTIONAL MATCH (a:Entity)-[c:CONTACT]-(b:Entity)
  WHERE ${BREACH_WHERE}
  RETURN count(DISTINCT c.event_id) AS breaches, min(c.t_ms) AS first_breach_ms
}
CALL () {
  OPTIONAL MATCH (n:Entity {id: 'circulator'})-[c:CONTACT]-(s:Entity)
  WHERE s.sterile_from_ms IS NOT NULL AND s.sterile_from_ms <= c.t_ms
  RETURN count(c) AS circulator_sterile_degree
}
CALL () { MATCH (k:Cartridge) RETURN k.healing_fixes_count AS healing_fixes, k.duration_ms AS duration_ms }
RETURN events, phases, resets, contacts, breaches, first_breach_ms, circulator_sterile_degree,
       healing_fixes, duration_ms`;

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
