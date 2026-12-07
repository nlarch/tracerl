CYPHER 25
MATCH (a:Entity)-[c:CONTACT]->(b:Entity)
WHERE NOT c.event_id IN $cut
  AND (
    ((a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms)
      AND b.sterile_from_ms IS NOT NULL AND c.t_ms >= b.sterile_from_ms)
    OR
    ((b.sterile_from_ms IS NULL OR c.t_ms < b.sterile_from_ms)
      AND a.sterile_from_ms IS NOT NULL AND c.t_ms >= a.sterile_from_ms)
  )
RETURN c.event_id AS event_id,
       c.t_ms AS t_ms,
       CASE WHEN (a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms) THEN a.id ELSE b.id END AS non_sterile_entity,
       CASE WHEN (a.sterile_from_ms IS NULL OR c.t_ms < a.sterile_from_ms) THEN b.id ELSE a.id END AS sterile_entity,
       c.camera AS camera,
       c.confidence AS confidence
ORDER BY t_ms ASC, event_id ASC
