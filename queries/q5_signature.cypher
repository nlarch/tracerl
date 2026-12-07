CYPHER 25
MATCH (c:Cartridge)
OPTIONAL MATCH (p:Event {type: 'PHASE'})
WITH c, p
ORDER BY p.t_ms ASC, p.seq ASC
WITH c,
     [x IN collect(CASE WHEN p IS NULL THEN null ELSE {event_id: p.id, t_ms: p.t_ms, description: p.description} END) WHERE x IS NOT NULL] AS phases
CALL () {
  MATCH (e:Entity)
  RETURN count(e) AS entity_count,
         reduce(acc = 0, r IN collect(size(e.reset_ms)) | acc + r) AS total_resets
}
CALL () {
  MATCH (a:Entity)-[r:CONTACT]-(b:Entity)
  WHERE a.id = 'circulator'
    AND b.sterile_from_ms IS NOT NULL
    AND r.t_ms >= b.sterile_from_ms
  RETURN count(r) AS circulator_sterile_boundary_degree
}
RETURN c.id AS cartridge_id,
       c.healing_fixes_count AS healing_fixes_count,
       phases,
       total_resets,
       circulator_sterile_boundary_degree
