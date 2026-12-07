CYPHER 25
MATCH (a1:Actor)-[c1:CONTACT]-(inst:Instrument)-[c2:CONTACT]-(a2:Actor)
WHERE a1.id < a2.id
  AND abs(c1.t_ms - c2.t_ms) < 1000
  AND NOT EXISTS {
    MATCH (h:Event {type: 'HANDOVER'})-[:INVOLVES]->(inst)
    WHERE h.t_ms >= (CASE WHEN c1.t_ms < c2.t_ms THEN c1.t_ms ELSE c2.t_ms END) - 1000
      AND h.t_ms <= (CASE WHEN c1.t_ms > c2.t_ms THEN c1.t_ms ELSE c2.t_ms END) + 1000
  }
RETURN 'INSTRUMENT_TELEPORT' AS anomaly_type,
       inst.id AS entity_id,
       c1.event_id AS event_id_1,
       c2.event_id AS event_id_2,
       c1.confidence AS conf_1,
       c2.confidence AS conf_2
ORDER BY c1.t_ms ASC, inst.id ASC
