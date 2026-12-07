CYPHER 25
CALL () {
  MATCH (e:Event)
  SEARCH e IN (VECTOR INDEX event_vec FOR $qvec LIMIT 10)
  SCORE AS vscore
  RETURN collect(e) AS vnodes
}
CALL () {
  MATCH (e:Event)
  SEARCH e IN (FULLTEXT INDEX event_ft FOR $qtext LIMIT 10)
  SCORE AS fscore
  RETURN collect(e) AS fnodes
}
UNWIND (vnodes + fnodes) AS e
WITH DISTINCT e, vnodes, fnodes
WITH e,
     coalesce([i IN range(0, size(vnodes) - 1) WHERE vnodes[i] = e | 0.6 / (60.0 + i + 1)][0], 0.0) AS v_rrf,
     coalesce([i IN range(0, size(fnodes) - 1) WHERE fnodes[i] = e | 0.4 / (60.0 + i + 1)][0], 0.0) AS f_rrf
RETURN e.id AS event_id,
       e.t_ms AS t_ms,
       e.type AS type,
       e.camera AS camera,
       e.description AS description,
       e.confidence AS confidence,
       (v_rrf + f_rrf) AS rrf_score
ORDER BY rrf_score DESC, t_ms ASC, event_id ASC
LIMIT $limit
