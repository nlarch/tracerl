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
export const RESET_EVENT_TYPES = ["REPLACE", "STERILIZE", "REGLOVE", "REGOWN"] as const;

/** Breach predicate shared by Q0, Q1, Q4, Q5 (a = non-sterile side, b = sterile side). */
const BREACH_WHERE = `NOT c.event_id IN $cut
  AND (a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms)
  AND b.sterile_from_ms IS NOT NULL AND b.sterile_from_ms <= c.t_ms`;

/** Propagation body: expects `b`, `c` bound to a breach origin. Binds `y`, `rs`, `p`. */
const PROPAGATION = `MATCH p = (b)-[rs:CONTACT*0..6]-(y:Entity)
WHERE all(i IN range(0, size(rs) - 1) WHERE rs[i].t_ms >= c.t_ms)
  AND all(i IN range(0, size(rs) - 2) WHERE rs[i].t_ms <= rs[i + 1].t_ms)
  AND none(r IN rs WHERE r.event_id IN $cut OR r.event_id = c.event_id)
  AND all(i IN range(0, size(rs) - 1) WHERE
        nodes(p)[i + 1].sterile_from_ms IS NOT NULL AND nodes(p)[i + 1].sterile_from_ms <= rs[i].t_ms)
  AND all(i IN range(0, size(rs) - 1) WHERE
        none(rt IN (nodes(p)[i].reset_ms + [v IN $virtual_resets WHERE v.entity = nodes(p)[i].id | v.t_ms])
             WHERE (CASE WHEN i = 0 THEN c.t_ms ELSE rs[i - 1].t_ms END) < rt AND rt < rs[i].t_ms))`;

/** Q0 — breach origins. Params: $cut. */
export const Q0 = `CYPHER 25
MATCH (a:Entity)-[c:CONTACT]-(b:Entity)
WHERE ${BREACH_WHERE}
RETURN c.event_id AS event_id, c.t_ms AS t_ms, a.id AS source, b.id AS target,
       c.camera AS camera, c.confidence AS confidence
ORDER BY t_ms ASC, event_id ASC`;

/**
 * Q1 — monotonic multi-hop propagation from every breach origin.
 * Params: $cut, $virtual_resets. One row per contaminated entity with its
 * earliest contamination time and the witness chain of event ids.
 */
export const Q1 = `CYPHER 25
MATCH (a:Entity)-[c:CONTACT]-(b:Entity)
WHERE ${BREACH_WHERE}
WITH a, b, c
${PROPAGATION}
WITH y, coalesce(last(rs).t_ms, c.t_ms) AS t_hit, [c.event_id] + [r IN rs | r.event_id] AS chain,
     [n IN nodes(p) | n.id] AS path_ids, a.id AS breach_source
ORDER BY t_hit ASC, size(chain) ASC
WITH y, collect({t: t_hit, chain: chain, path: path_ids, source: breach_source})[0] AS best
RETURN y.id AS entity, labels(y) AS labels, best.t AS contaminated_at_ms, best.chain AS witness_chain,
       best.path AS witness_path, best.source AS breach_source
ORDER BY contaminated_at_ms ASC, entity ASC`;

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
 * Q4 — counterfactual What-If in ONE read-only statement: baseline vs
 * scenario propagation via two CALL () subqueries. Params: $cut, $virtual_resets.
 * Saved = baseline − scenario. Nothing is written.
 */
export const Q4 = `CYPHER 25
CALL () {
  MATCH (a:Entity)-[c:CONTACT]-(b:Entity)
  WHERE (a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms)
    AND b.sterile_from_ms IS NOT NULL AND b.sterile_from_ms <= c.t_ms
  WITH a, b, c
  MATCH p = (b)-[rs:CONTACT*0..6]-(y:Entity)
  WHERE all(i IN range(0, size(rs) - 1) WHERE rs[i].t_ms >= c.t_ms)
    AND all(i IN range(0, size(rs) - 2) WHERE rs[i].t_ms <= rs[i + 1].t_ms)
    AND none(r IN rs WHERE r.event_id = c.event_id)
    AND all(i IN range(0, size(rs) - 1) WHERE
          nodes(p)[i + 1].sterile_from_ms IS NOT NULL AND nodes(p)[i + 1].sterile_from_ms <= rs[i].t_ms)
    AND all(i IN range(0, size(rs) - 1) WHERE
          none(rt IN nodes(p)[i].reset_ms
               WHERE (CASE WHEN i = 0 THEN c.t_ms ELSE rs[i - 1].t_ms END) < rt AND rt < rs[i].t_ms))
  RETURN collect(DISTINCT y.id) AS baseline, count(DISTINCT c.event_id) AS baseline_breaches
}
CALL () {
  OPTIONAL MATCH (a:Entity)-[c:CONTACT]-(b:Entity)
  WHERE ${BREACH_WHERE}
  WITH a, b, c
  OPTIONAL ${PROPAGATION}
  RETURN collect(DISTINCT y.id) AS scenario, count(DISTINCT c.event_id) AS scenario_breaches
}
RETURN baseline, scenario,
       [x IN baseline WHERE NOT x IN scenario] AS saved,
       baseline_breaches, scenario_breaches`;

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
  OPTIONAL MATCH (n:Entity {role: 'circulating_nurse'})-[c:CONTACT]-(s:Entity)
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
  q1: { id: "q1", title: "Q1 · Propagation", subtitle: "Monotonic multi-hop contamination", cypher: Q1 },
  q2: { id: "q2", title: "Q2 · Hybrid search", subtitle: "Vector + full-text WRRF (k=60)", cypher: Q2 },
  q3: { id: "q3", title: "Q3 · Protocol breaches", subtitle: "Critical contact, no reset", cypher: Q3 },
  q4: { id: "q4", title: "Q4 · What-If", subtitle: "Counterfactual, zero mutation", cypher: Q4 },
  q5: { id: "q5", title: "Q5 · Signature", subtitle: "Per-cartridge structural profile", cypher: Q5 },
};
