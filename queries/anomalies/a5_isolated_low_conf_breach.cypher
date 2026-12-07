CYPHER 25
MATCH (a:Entity)-[c:CONTACT]->(b:Entity)
WHERE c.confidence < 0.6
  AND (
    ((a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms)
      AND b.sterile_from_ms IS NOT NULL AND c.t_ms >= b.sterile_from_ms)
    OR
    ((b.sterile_from_ms IS NULL OR c.t_ms < b.sterile_from_ms)
      AND a.sterile_from_ms IS NOT NULL AND c.t_ms >= a.sterile_from_ms)
  )
  AND NOT EXISTS {
    MATCH (bs:Event {type: 'BREACH_SUSPECT'})
    WHERE abs(bs.t_ms - c.t_ms) <= 5000
  }
RETURN 'ISOLATED_LOW_CONF_BREACH' AS anomaly_type,
       c.event_id AS event_id,
       c.t_ms AS t_ms,
       c.confidence AS confidence
ORDER BY c.t_ms ASC, c.event_id ASC
