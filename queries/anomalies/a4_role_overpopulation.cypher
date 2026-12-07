CYPHER 25
MATCH (e1:Event)-[:INVOLVES {role: 'actor'}]->(ent:Entity)<-[:INVOLVES {role: 'actor'}]-(e2:Event)
WHERE e1.id < e2.id
  AND e1.t_ms = e2.t_ms
  AND e1.type = e2.type
RETURN 'ROLE_OVERPOPULATION' AS anomaly_type,
       ent.id AS entity_id,
       e1.id AS event_id_1,
       e2.id AS event_id_2,
       e1.t_ms AS t_ms
ORDER BY e1.t_ms ASC, e1.id ASC
