CYPHER 25
MATCH (ent:Entity)-[iz1:IN_ZONE]->(z1:Zone),
      (ent)-[iz2:IN_ZONE]->(z2:Zone)
WHERE z1.id < z2.id
  AND iz1.from_ms < iz2.to_ms
  AND iz2.from_ms < iz1.to_ms
RETURN 'ACTOR_UBIQUITY' AS anomaly_type,
       ent.id AS entity_id,
       z1.id AS zone1,
       iz1.from_ms AS from1,
       iz1.to_ms AS to1,
       z2.id AS zone2,
       iz2.from_ms AS from2,
       iz2.to_ms AS to2
ORDER BY ent.id ASC, iz1.from_ms ASC
