CYPHER 25
MATCH (x:Entity {id: $entity})-[u:CONTACT]-(target:Entity)
WHERE target.id IN $critical_targets
  AND target.id <> x.id
  AND u.t_ms > $t_contaminated
  AND NOT u.event_id IN $cut
  AND target.sterile_from_ms IS NOT NULL
  AND u.t_ms >= target.sterile_from_ms
  AND none(rt IN (x.reset_ms + [vr IN $virtual_resets WHERE vr.entity = x.id | vr.t_ms])
           WHERE $t_contaminated < rt AND rt < u.t_ms)
RETURN x.id AS entity,
       target.id AS critical_target,
       u.event_id AS event_id,
       u.t_ms AS t_ms
ORDER BY t_ms ASC, critical_target ASC, event_id ASC
