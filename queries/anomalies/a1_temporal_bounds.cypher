CYPHER 25
MATCH (c:Cartridge), (e:Event)
WHERE e.t_ms < 0 OR e.t_ms > c.duration_ms
RETURN 'TEMPORAL_BOUNDS' AS anomaly_type,
       e.id AS event_id,
       e.t_ms AS t_ms,
       c.duration_ms AS duration_ms
ORDER BY e.t_ms ASC, e.id ASC
